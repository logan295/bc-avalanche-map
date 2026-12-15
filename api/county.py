"""Keep the large county dataset in its own function and scratch filesystem."""
from hosted_runtime import configure

configure('county')

from server import Handler


class handler(Handler):
    pass
