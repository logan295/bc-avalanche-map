"""Keep the large county dataset in its own function and scratch filesystem."""
import json
from urllib.parse import urlparse
from hosted_runtime import configure, prepare_request, ROOT

configure('county')

from server import Handler


class handler(Handler):
    def do_GET(self):
        if urlparse(self.path).path == '/api/county-layers/status':
            return self._json(json.loads((ROOT / 'deployment-data/county/status.json').read_text()))
        prepare_request('county', self.path)
        return super().do_GET()
