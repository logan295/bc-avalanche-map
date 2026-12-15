import gzip
import hashlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import hosted_runtime
import server


class HostedRuntimeTests(unittest.TestCase):
    def test_post_routes_ignore_query_parameters_added_by_host_rewrites(self):
        handler = object.__new__(server.Handler)
        handler.path = '/api/route-intent?path=route-intent'
        body = json.dumps({'stage': 'understand', 'prompt': 'Find a hike'}).encode()
        handler.headers = {'Content-Length': str(len(body)), 'Host': 'example.com', 'Origin': 'https://example.com'}
        handler.rfile = io.BytesIO(body)
        handler._json = lambda value, status=200: (status, value)
        with patch.object(server, 'load_secrets', return_value={}), patch.object(server.planner, 'understand', return_value={'mode': 'discover'}) as understand:
            self.assertEqual(handler.do_POST(), (200, {'mode': 'discover'}))
            understand.assert_called_once()

    def fixture(self, root, digest=None, group='main'):
        source = root / 'deployment-data' / group
        source.mkdir(parents=True)
        content = b'a consistent database snapshot'
        parts = []
        for i, block in enumerate([content[:10], content[10:]]):
            part = f'database.part-{i}.gz'
            (source / part).write_bytes(gzip.compress(block))
            parts.append(part)
        entry = {'name': 'database.sqlite3', 'size': len(content),
                 'sha256': digest or hashlib.sha256(content).hexdigest(), 'parts': parts}
        (source / 'manifest.json').write_text(json.dumps({'files': [entry]}))
        return content

    def test_extract_reassembles_parts_and_preserves_later_writes(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            expected = self.fixture(root)
            target = root / 'scratch'
            with patch.object(hosted_runtime, 'ROOT', root):
                hosted_runtime.extract('main', target)
                database = target / 'database.sqlite3'
                self.assertEqual(database.read_bytes(), expected)
                database.write_bytes(b'new report written at runtime')
                hosted_runtime.extract('main', target)
                self.assertEqual(database.read_bytes(), b'new report written at runtime')

    def test_corrupt_snapshot_does_not_replace_a_database(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            self.fixture(root, digest='incorrect')
            target = root / 'scratch'
            target.mkdir()
            database = target / 'database.sqlite3'
            database.write_bytes(b'existing snapshot')
            with patch.object(hosted_runtime, 'ROOT', root), self.assertRaises(RuntimeError):
                hosted_runtime.extract('main', target)
            self.assertEqual(database.read_bytes(), b'existing snapshot')
            self.assertFalse(list(target.glob('*.extracting')))

    def test_county_streams_cdn_parts_without_saving_compressed_copies(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            expected = self.fixture(root, group='county')
            archives = {part.name: part.read_bytes() for part in (root / 'deployment-data/county').glob('*.gz')}
            for part in (root / 'deployment-data/county').glob('*.gz'):
                part.unlink()
            def fetch(url, timeout):
                self.assertTrue(url.startswith('https://test-deployment.vercel.app/datasets/county/'))
                return io.BytesIO(archives[url.rsplit('/', 1)[-1]])
            target = root / 'scratch'
            with patch.object(hosted_runtime, 'ROOT', root), patch.dict(hosted_runtime.os.environ, {'VERCEL_URL': 'test-deployment.vercel.app'}), patch.object(hosted_runtime.urllib.request, 'urlopen', side_effect=fetch):
                hosted_runtime.extract('county', target)
            self.assertEqual((target / 'database.sqlite3').read_bytes(), expected)
            self.assertFalse(list(target.glob('*.gz')))
