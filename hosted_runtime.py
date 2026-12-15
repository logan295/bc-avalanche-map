"""Prepare bundled, versioned SQLite snapshots in Vercel's writable scratch space.

The two functions have separate filesystems. The county dataset fits on its own;
the main function holds trails and a writable copy of the saved report snapshot.
No local secrets, generated caches, or background workers are deployed.
"""
import gzip
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import tempfile
import threading
import urllib.request
from urllib.parse import urlparse, parse_qs

ROOT = Path(__file__).resolve().parent
_LOCK = threading.Lock()
_READY = set()
_DATASETS = set()


def extract(group, target, names=None):
    source = ROOT / 'deployment-data' / group
    manifest = json.loads((source / 'manifest.json').read_text())
    target.mkdir(parents=True, exist_ok=True)
    for entry in manifest['files']:
        if names is not None and entry['name'] not in names:
            continue
        destination = target / entry['name']
        marker = target / (entry['name'] + '.sha256')
        if destination.exists() and marker.exists() and marker.read_text() == entry['sha256']:
            continue
        digest = hashlib.sha256()
        stage = destination.with_suffix('.extracting')
        try:
            def open_archive(part):
                local = ROOT / 'static' / 'datasets' / group / part
                if not local.exists():
                    local = source / part
                if local.exists():
                    return local.open('rb')
                # A unique deployment URL keeps manifests and CDN files in sync.
                host = os.environ['VERCEL_URL']
                return urllib.request.urlopen('https://' + host + '/datasets/' + group + '/' + part, timeout=45)

            sizes = entry.get('part_sizes')
            if sizes and len(sizes) == len(entry['parts']) and sum(sizes) == entry['size']:
                with stage.open('wb') as output:
                    output.truncate(entry['size'])
                def copy_part(job):
                    part, offset, expected = job
                    archive = open_archive(part)
                    with archive, gzip.GzipFile(fileobj=archive, mode='rb') as stream, stage.open('r+b') as output:
                        output.seek(offset)
                        count = 0
                        while True:
                            block = stream.read(1024 * 1024)
                            if not block:
                                break
                            count += len(block)
                            if count > expected:
                                raise RuntimeError('Dataset part exceeds its declared size.')
                            output.write(block)
                        if count != expected:
                            raise RuntimeError('Dataset part is incomplete.')
                jobs = []
                offset = 0
                for part, size in zip(entry['parts'], sizes):
                    jobs.append((part, offset, size))
                    offset += size
                with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
                    list(pool.map(copy_part, jobs))
            else:
                with stage.open('wb') as output:
                    for part in entry['parts']:
                        archive = open_archive(part)
                        with archive, gzip.GzipFile(fileobj=archive, mode='rb') as stream:
                            while True:
                                block = stream.read(1024 * 1024)
                                if not block:
                                    break
                                output.write(block)
            with stage.open('rb') as stream:
                while True:
                    block = stream.read(1024 * 1024)
                    if not block:
                        break
                    digest.update(block)
            if stage.stat().st_size != entry['size'] or digest.hexdigest() != entry['sha256']:
                raise RuntimeError('Bundled map dataset failed its integrity check.')
            stage.replace(destination)
            marker.write_text(entry['sha256'])
        finally:
            stage.unlink(missing_ok=True)


def configure(group):
    with _LOCK:
        if group in _READY:
            return
        scratch = Path(tempfile.gettempdir()) / ('bc-mapping-' + group)
        scratch.mkdir(parents=True, exist_ok=True)
        import server
        server.DB_PATH = str(scratch / 'history.db')
        server.report_store.DB_PATH = str(scratch / 'place-reports.sqlite3')
        server.fetch_caic.DATA_DIR = str(scratch / 'caic')
        server.recreation.CACHE = str(scratch / 'recreation')
        server.public_layers.CACHE = str(scratch / 'public-layers')
        server.oregon_forecast.CACHE = str(scratch / 'oregon-forecasts')
        if group == 'county':
            server.county_layers.DATABASE = scratch / 'washington-county.sqlite3'
        else:
            server.colorado_trails.DATABASE = scratch / 'colorado-trails.sqlite3'
        _READY.add(group)


def prepare_request(group, path):
    """Config, forecasts and AI intent requests never unpack geographic databases."""
    parsed = urlparse(path)
    query = parse_qs(parsed.query)
    names = []
    if group == 'county':
        names = ['washington-county.sqlite3']
    elif parsed.path.startswith('/api/colorado-trails'):
        names = ['colorado-trails.sqlite3']
        if parsed.path == '/api/colorado-trails' and query.get('display') != ['1'] and 'q' not in query:
            names.append('place-reports.sqlite3')
    elif parsed.path == '/api/recreation':
        names = ['colorado-trails.sqlite3', 'place-reports.sqlite3']
    elif parsed.path.startswith('/api/reports') or parsed.path in ('/api/place-report', '/api/place-links', '/api/public-layer'):
        names = ['place-reports.sqlite3']
    if not names:
        return
    with _LOCK:
        missing = [name for name in names if (group, name) not in _DATASETS]
        if missing:
            scratch = Path(tempfile.gettempdir()) / ('bc-mapping-' + group)
            extract(group, scratch, missing)
            _DATASETS.update((group, name) for name in missing)
