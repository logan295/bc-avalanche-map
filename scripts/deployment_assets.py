"""Package consistent local SQLite snapshots in GitHub-sized compressed parts.

Run `python3 scripts/deployment_assets.py pack` after updating imported source data.
Vercel runs `verify` to check the committed parts before every deployment.
"""
import gzip
import hashlib
import json
from pathlib import Path
import sqlite3
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
GROUPS = {
    'main': ['colorado-trails.sqlite3', 'place-reports.sqlite3'],
    'county': ['washington-county.sqlite3'],
}
PART_SIZE = 80 * 1024 * 1024


def pack():
    for group, names in GROUPS.items():
        folder = ROOT / 'deployment-data' / group
        folder.mkdir(parents=True, exist_ok=True)
        archives = ROOT / 'static' / 'datasets' / group
        archives.mkdir(parents=True, exist_ok=True)
        entries = []
        for name in names:
            source = ROOT / 'data' / name
            with tempfile.TemporaryDirectory() as temporary:
                snapshot = Path(temporary) / name
                with sqlite3.connect('file:' + str(source) + '?mode=ro', uri=True) as original, sqlite3.connect(snapshot) as copy:
                    original.backup(copy)
                    copy.execute('PRAGMA journal_mode=DELETE')
                digest = hashlib.sha256()
                parts = []
                part_sizes = []
                with snapshot.open('rb') as stream:
                    index = 0
                    while True:
                        block = stream.read(PART_SIZE)
                        if not block:
                            break
                        digest.update(block)
                        part = name + '.part-' + str(index).zfill(3) + '.gz'
                        (archives / part).write_bytes(gzip.compress(block, compresslevel=6, mtime=0))
                        parts.append(part)
                        part_sizes.append(len(block))
                        index += 1
                entries.append({'name': name, 'size': snapshot.stat().st_size, 'sha256': digest.hexdigest(), 'parts': parts, 'part_sizes': part_sizes})
                print('Packaged', name, flush=True)
        (folder / 'manifest.json').write_text(json.dumps({'files': entries}, indent=2) + '\n')
        if group == 'county':
            sys.path.insert(0,str(ROOT))
            import county_layers
            (folder / 'status.json').write_text(json.dumps(county_layers.status(),separators=(',',':'))+'\n')
        keep = {part for entry in entries for part in entry['parts']}
        for old in archives.glob('*.gz'):
            if old.name not in keep:
                old.unlink()


def verify():
    for group in GROUPS:
        folder = ROOT / 'deployment-data' / group
        archives = ROOT / 'static' / 'datasets' / group
        manifest = json.loads((folder / 'manifest.json').read_text())
        for entry in manifest['files']:
            digest = hashlib.sha256()
            size = 0
            for part in entry['parts']:
                path = archives / part
                if path.stat().st_size >= 100 * 1024 * 1024:
                    raise RuntimeError('Dataset part exceeds GitHub file size limit.')
                with gzip.open(path, 'rb') as stream:
                    while True:
                        block = stream.read(1024 * 1024)
                        if not block:
                            break
                        digest.update(block)
                        size += len(block)
            if size != entry['size'] or digest.hexdigest() != entry['sha256']:
                raise RuntimeError('Dataset integrity check failed: ' + entry['name'])
            print('Verified', entry['name'], flush=True)


if __name__ == '__main__':
    {'pack': pack, 'verify': verify}[sys.argv[1]]()
