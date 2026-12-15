"""Vercel entrypoint for the existing same-origin Python API."""
from hosted_runtime import configure

configure('main')

from server import Handler


class handler(Handler):
    pass
