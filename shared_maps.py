"""Small, invite-only map boards. The edit capability is never stored in plaintext."""
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import closing

DB = Path(__file__).parent / 'data' / 'shared-maps.sqlite3'


def field(data, name, size, optional=False):
    value = data.get(name, '')
    if not isinstance(value, str) or len(value) > size or (not optional and not value.strip()):
        raise ValueError(f'Check {name} (up to {size} characters).')
    return value.strip()


def update(data, board):
    op = data.get('action')
    if op == 'create':
        if board is not None:
            raise RuntimeError('Try creating the map again.')
        return dict(name=field(data, 'name', 80), revision=1, pins=[])
    if board is None:
        raise ValueError('Map unavailable. Check the invite link.')
    if op == 'read':
        return board
    if op == 'add':
        if len(board['pins']) >= 100:
            raise ValueError('Remove a pin before adding more. Maps hold 100 pins.')
        coord = data.get('coord')
        if (not isinstance(coord, list) or len(coord) != 2 or
                any(type(n) not in (float, int) or not -limit <= n <= limit
                    for n, limit in zip(coord, (180, 90)))):
            raise ValueError('Select a valid location.')
        board['pins'].append(dict(id=secrets.token_hex(12), coord=coord,
                                  name=field(data, 'name', 100), author=field(data, 'author', 40),
                                  note=field(data, 'note', 300, True)))
    elif op == 'remove':
        pin_id = field(data, 'id', 24)
        board['pins'] = [p for p in board['pins'] if p['id'] != pin_id]
    else:
        raise ValueError('Unknown map action.')
    board['revision'] += 1
    return board


def local(key, data):
    DB.parent.mkdir(exist_ok=True, parents=True)
    with closing(sqlite3.connect(DB, timeout=5)) as db, db:
        db.execute('CREATE TABLE IF NOT EXISTS boards (key TEXT PRIMARY KEY, body TEXT NOT NULL)')
        if data['action'] != 'read':
            db.execute('BEGIN IMMEDIATE')
        row = db.execute('SELECT body FROM boards WHERE key=?', (key,)).fetchone()
        board = update(data, json.loads(row[0]) if row else None)
        if data['action'] != 'read':
            db.execute('INSERT OR REPLACE INTO boards VALUES (?,?)', (key, json.dumps(board)))
        return board


def remote(key, data, url, token):
    # Compare and swap to retain concurrent contributions from different instances.
    def command(*args):
        request = urllib.request.Request(url, data=json.dumps(args).encode(),
                    headers={'Authorization': 'Bearer '+token, 'Content-Type': 'application/json'})
        try:
            with urllib.request.urlopen(request, timeout=6) as res:
                return json.load(res)['result']
        except (ValueError, KeyError, OSError) as error:
            raise LookupError('Shared map storage unavailable.') from error

    for _ in range(4):
        old = command('GET', key)
        board = update(data, json.loads(old) if old else None)
        if data['action'] == 'read':
            return board
        script = """if (redis.call('GET',KEYS[1]) or '') ~= ARGV[1] then return 0 end
                    redis.call('SET',KEYS[1],ARGV[2]); return 1"""
        if command('EVAL', script, 1, key, old or '', json.dumps(board)) == 1:
            return board
    raise RuntimeError('The map is busy. Retry your edit.')


def blob(key, data, token):
    """Private Blob REST v13. Read from origin and require a matching ETag on every edit."""
    parts = token.split('_')
    if len(parts) < 5 or not re.fullmatch('[a-zA-Z0-9]+', parts[3]):
        raise LookupError('Shared map storage unavailable.')
    path = 'boards/' + key.split(':')[-1] + '.json'
    origin = f'https://{parts[3].lower()}.private.blob.vercel-storage.com/{path}?cache=0'
    auth = {'Authorization': 'Bearer ' + token}
    create = data['action'] == 'create'
    for attempt in range(5):
        try:
            headers = {**auth, 'x-api-version': '13', 'x-vercel-blob-access': 'private',
                       'x-content-type': 'application/json', 'x-add-random-suffix': '0',
                       'x-allow-overwrite': '0' if create else '1'}
            prior = None
            if not create:
                with urllib.request.urlopen(urllib.request.Request(origin, headers=auth), timeout=5) as res:
                    prior = json.load(res)
                    headers['x-if-match'] = res.headers['ETag']
                if not headers['x-if-match']:
                    raise LookupError('Missing shared map version.')
            board = update(data, prior)
            if data['action'] == 'read':
                return board
            url = 'https://vercel.com/api/blob/?' + urllib.parse.urlencode({'pathname':path})
            req = urllib.request.Request(url, headers=headers, method='PUT', data=json.dumps(board).encode())
            with urllib.request.urlopen(req, timeout=5) as res:
                if json.load(res).get('pathname') == path:
                    return board
                raise LookupError('Could not verify map update.')
        except urllib.error.HTTPError as error:
            if error.code == 404 and error.geturl() == origin:
                raise ValueError('Map unavailable. Check the invite link.') from error
            if error.code == 412 and not create:
                time.sleep(.05 * (attempt+1))
                continue
            raise LookupError('Shared map storage unavailable.') from error
        except (OSError, json.JSONDecodeError) as error:
            raise LookupError('Shared map storage unavailable.') from error
    raise RuntimeError('The map is busy. Retry your edit.')


def enabled():
    url = os.environ.get('UPSTASH_REDIS_REST_URL', '')
    secret = os.environ.get('UPSTASH_REDIS_REST_TOKEN')
    if url or secret:
        return bool(url.startswith('https://') and secret)
    return bool(os.environ.get('BLOB_READ_WRITE_TOKEN')) or not os.environ.get('VERCEL')


_creates = []
_create_lock = threading.Lock()


def handle(data):
    create = data.get('action') == 'create'
    if create and os.environ.get('VERCEL'):
        field(data, 'name', 80)
        with _create_lock:
            now = time.monotonic()
            _creates[:] = [t for t in _creates if now-t < 60]
            if len(_creates) >= 12:
                raise RuntimeError('Shared map creation is busy. Try again in a minute.')
            _creates.append(now)
    token = secrets.token_urlsafe(32) if create else data.get('token')
    if not isinstance(token, str) or not re.fullmatch(r'[A-Za-z0-9_-]{43}', token) or 'action' not in data:
        raise ValueError('Invalid invite.')
    key = 'bc:map:' + hashlib.sha256(token.encode()).hexdigest()
    url = os.environ.get('UPSTASH_REDIS_REST_URL', '')
    secret = os.environ.get('UPSTASH_REDIS_REST_TOKEN')
    if url.startswith('https://') and secret:
        board = remote(key, data, url, secret)
    elif not (url or secret) and os.environ.get('BLOB_READ_WRITE_TOKEN'):
        board = blob(key, data, os.environ['BLOB_READ_WRITE_TOKEN'])
    elif os.environ.get('VERCEL') or url or secret:
        raise LookupError('Configure shared storage before hosting collaborative maps.')
    else:
        try:
            board = local(key, data)
        except (sqlite3.Error, OSError) as error:
            raise LookupError('Shared map storage unavailable.') from error
    if data['action']=='read' and data.get('since')==board['revision']:
        return {'revision':board['revision']}
    return dict(board, token=token) if create else board
