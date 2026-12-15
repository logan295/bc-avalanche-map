"""Vercel entrypoint for the existing same-origin Python API."""
from hosted_runtime import configure, prepare_request

configure('main')

from server import Handler


class handler(Handler):
    def do_GET(self):
        prepare_request('main', self.path)
        return super().do_GET()

    def do_POST(self):
        prepare_request('main', self.path)
        return super().do_POST()
