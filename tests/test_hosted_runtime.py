import gzip
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import hosted_runtime


class HostedRuntimeTests(unittest.TestCase):
    def fixture(self, root, digest=None):
        source = root / 'deployment-data' / 'main'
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
