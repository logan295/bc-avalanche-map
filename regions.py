"""Shared server-side coverage for supported map regions."""
import math

REGIONS = {
    'colorado': {'name': 'Colorado', 'state': 'CO', 'bounds': [-109.2, 36.8, -101.8, 41.2]},
    'oregon': {'name': 'Oregon', 'state': 'OR', 'bounds': [-124.7, 41.9, -116.4, 46.3]},
}


def get_region(region='colorado'):
    if region not in REGIONS:
        raise ValueError('Choose Colorado or Oregon.')
    return REGIONS[region]


def region_for_bounds(bounds):
    if len(bounds) != 4 or not all(isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) for v in bounds):
        raise ValueError('Provide west,south,east,north coordinates.')
    w, s, e, n = bounds
    for key, region in REGIONS.items():
        rw, rs, re, rn = region['bounds']
        if rw <= w < e <= re and rs <= s < n <= rn:
            return key
    raise ValueError('Choose a map area within Colorado or Oregon.')
