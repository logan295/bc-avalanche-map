"""Location-matched Commons photos, with explicit source/author/license metadata."""
import json
import re
import threading
import time
import urllib.parse
import urllib.request
from html.parser import HTMLParser
from place_research import validate, safe_url
from recreation import distance

_CACHE = {}
_LOCK = threading.Lock()
_SLOTS = threading.BoundedSemaphore(2)


class _Text(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts = []

    def handle_data(self, data):
        self.parts.append(data)


def text(value):
    parser = _Text()
    parser.feed(str(value or '')[:10000])
    return ' '.join(' '.join(parser.parts).split())[:500]


def words(value):
    value = re.sub(r'\bmt\.?\s', 'mount ', value.lower())
    return set(re.findall(r'[a-z0-9]+', value)) - {'the', 'at', 'of', 'and'}


def request(host, params):
    req = urllib.request.Request('https://' + host + '/w/api.php?' + urllib.parse.urlencode(
        dict(params, action='query', format='json')), headers={'User-Agent': 'BCMapping/1.0 (local outdoor planning app)'})
    with urllib.request.urlopen(req, timeout=12) as response:
        return json.load(response).get('query', {}).get('pages', {})


def match_pages(place, pages):
    wanted = words(place['name'])
    limit = 3000 if place['kind'] in ('resort', 'area', 'destination') else 800
    found = []
    for page in pages.values():
        coords = page.get('coordinates', [])
        if not wanted or not wanted <= words(page.get('title', '')) or not coords or not page.get('pageimage'):
            continue
        c = coords[0]
        if (c.get('globe', 'earth') != 'earth' or not isinstance(c.get('lon'), (float, int)) or
                not isinstance(c.get('lat'), (float, int))):
            continue
        gap = distance(place['coord'], [c['lon'], c['lat']])
        if gap <= limit:
            found.append((gap, page))
    return [page for _, page in sorted(found, key=lambda pair: pair[0])[:2]]


def licensed_photo(page, info):
    meta = info.get('extmetadata', {})
    artist = text(meta.get('Artist', {}).get('value'))
    license_name = text(meta.get('LicenseShortName', {}).get('value'))
    license_url = meta.get('LicenseUrl', {}).get('value', '')
    if license_url.startswith('//'):
        license_url = 'https:' + license_url
    if license_url.startswith('http://creativecommons.org/'):
        license_url = 'https://' + license_url[7:]
    license_url = safe_url(license_url)
    public_domain = meta.get('License', {}).get('value') in ('pd', 'cc-zero')
    if (not license_name or not license_url or
            not (license_name.startswith(('CC BY ', 'CC BY-SA ', 'CC0')) or public_domain) or
            (not artist and not public_domain)):
        return None
    source = safe_url(info.get('descriptionurl'))
    image = safe_url(info.get('thumburl'))
    if (not source or urllib.parse.urlparse(source).hostname != 'commons.wikimedia.org' or
            not image or urllib.parse.urlparse(image).hostname not in ('upload.wikimedia.org', 'thumb.wikimedia.org') or
            '/wikipedia/commons/' not in urllib.parse.urlparse(image).path or
            info.get('mime') not in ('image/jpeg', 'image/png', 'image/webp')):
        return None
    return {'url': image, 'title': page['title'], 'source_url': source, 'license': license_name,
            'license_url': license_url, 'authors': [{'displayName': artist or 'Public domain', 'uri': source}]}


def photos(payload):
    place = validate(payload)
    key = (place['name'].casefold(), tuple(place['coord']), place['region'], place['kind'])
    with _LOCK:
        cached = _CACHE.get(key)
        if cached and time.time() - cached[0] < 86400:
            return cached[1]
    if not _SLOTS.acquire(blocking=False):
        return {'photos': [], 'provider': 'Wikimedia Commons'}
    try:
        pages = request('en.wikipedia.org', {'generator': 'geosearch',
            'ggscoord': f"{place['coord'][1]}|{place['coord'][0]}", 'ggsradius': 5000, 'ggslimit': 10,
            'prop': 'pageimages|coordinates', 'piprop': 'name', 'colimit': 'max'})
        matches = match_pages(place, pages)
        titles = ['File:' + p['pageimage'].replace('_', ' ') for p in matches]
        files = request('commons.wikimedia.org', {'titles': '|'.join(titles), 'prop': 'imageinfo',
            'iiprop': 'url|extmetadata|mime', 'iiurlwidth': 1200}) if titles else {}
        by_title = {f.get('title'): f for f in files.values()}
        found = []
        for page, title in zip(matches, titles):
            for info in by_title.get(title, {}).get('imageinfo', []):
                photo = licensed_photo(page, info)
                if photo:
                    found.append(photo)
        result = {'name': matches[0]['title'] if matches else place['name'],
                  'provider': 'Wikimedia Commons', 'photos': found}
        with _LOCK:
            if len(_CACHE) >= 128:
                _CACHE.pop(next(iter(_CACHE)))
            _CACHE[key] = (time.time(), result)
        return result
    except Exception:
        return {'photos': [], 'provider': 'Wikimedia Commons'}
    finally:
        _SLOTS.release()
