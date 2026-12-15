"""Resolve native citation URLs into checked official visitor destinations."""
import concurrent.futures
import ipaddress
import re
import socket
import urllib.parse
import urllib.request
from html.parser import HTMLParser

LABELS = {'resort': 'Resort', 'cams': 'Cams', 'conditions': 'Conditions', 'trail map': 'Trail map'}
CUES = {'cams': r'webcam|web.cam|live.cam|mountain.cam', 'conditions': r'condition|snow.report|mountain.report|mountain.update', 'trail map': r'trail.map|mountain.map|piste.map'}


def public_url(url):
    p = urllib.parse.urlparse(url)
    if p.scheme != 'https' or not p.hostname or p.username or p.password or p.port not in (None, 443):
        raise ValueError('Not a public HTTPS page')
    addresses = socket.getaddrinfo(p.hostname, 443, type=socket.SOCK_STREAM)
    if not addresses or any(not ipaddress.ip_address(a[4][0]).is_global for a in addresses):
        raise ValueError('Not a public host')
    return url


class _Redirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return super().redirect_request(req, fp, code, msg, headers, public_url(newurl))


def fetch_page(url):
    req = urllib.request.Request(public_url(url), headers={'User-Agent': 'BCMapping/1.0 (visitor link check)'})
    with urllib.request.build_opener(_Redirect()).open(req, timeout=7) as response:
        final = public_url(response.geturl())
        content_type = response.headers.get('Content-Type', '').lower()
        body = response.read(350000).decode('utf-8', errors='replace') if 'html' in content_type else ''
        if 'html' not in content_type and 'application/pdf' not in content_type:
            raise ValueError('Not a visitor page or map PDF')
        return final, body



class _Anchors(HTMLParser):
    def __init__(self):super().__init__();self.href=None;self.text=[];self.links=[]
    def handle_starttag(self,tag,attrs):
        if tag=='a':self.href=dict(attrs).get('href');self.text=[]
    def handle_data(self,data):
        if self.href:self.text.append(data)
    def handle_endtag(self,tag):
        if tag=='a' and self.href:self.links.append((self.href,' '.join(self.text)));self.href=None

def checked_links(candidates, sources, place):
    by_id = {s['id']: s for s in sources}
    chosen = {}
    for item in candidates:
        kind = item['kind']
        for sid in item['source_ids']:
            if kind in LABELS and kind not in chosen and sid in by_id:
                chosen[kind] = by_id[sid]
    if 'resort' not in chosen:
        return []
    try:
        home, body = fetch_page(chosen['resort']['url'])
        wanted = set(re.findall(r'[a-z0-9]+', re.sub(r'\bmt\.?\s', 'mount ', place['name'].lower()))) - {'the', 'at', 'of', 'and'}
        searchable = re.sub(r'\bmt\.?\s', 'mount ', body.lower())
        if not wanted or not all(re.search(r'\b' + re.escape(w) + r'\b', searchable) for w in wanted):
            return []
        host = urllib.parse.urlparse(home).hostname.removeprefix('www.')
        # Search/tourism aggregators cannot establish an official operator domain.
        if host.endswith(('google.com', 'wikipedia.org', 'tripadvisor.com')) or 'grounding-api-redirect' in home:
            return []
    except Exception:
        return []
    anchors=_Anchors();anchors.feed(body)
    for kind,cue in CUES.items():
        if kind in chosen:continue
        for href,label in anchors.links:
            absolute=urllib.parse.urljoin(home,href)
            dest=urllib.parse.urlparse(absolute).hostname or ''
            if (dest==host or dest=='www.'+host or dest.endswith('.'+host)) and re.search(cue,label+' '+href,re.I):
                chosen[kind]={'id':chosen['resort']['id'],'url':absolute};break
    result = [{'label': 'Resort', 'url': home, 'source_ids': [chosen['resort']['id']]}]
    def check(pair):
        kind, source = pair
        try:
            url, html = fetch_page(source['url'])
            dest = urllib.parse.urlparse(url).hostname.removeprefix('www.')
            if (dest != host and not dest.endswith('.' + host)) or not re.search(CUES[kind], url + ' ' + html, re.I):
                return None
            return {'label': LABELS[kind], 'url': url, 'source_ids': [source['id']]}
        except Exception:
            return None
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        result.extend(x for x in pool.map(check, [(k, s) for k, s in chosen.items() if k != 'resort']) if x)
    return result
