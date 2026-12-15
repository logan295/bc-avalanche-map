"""Check actual generation with injected Vercel environment variables.

Run during a production build with CHECK_AI_CONNECTIONS=1. Vercel intentionally
does not allow sensitive production keys to be pulled through `env run`.
Keys are read only from the process environment and never printed. Each check
makes one short provider request; there is no retry or provider fallback.
"""
import json
import os
from pathlib import Path
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import planner


def check(provider):
    prefix = provider.upper()
    key = os.environ.get(prefix + '_API_KEY')
    model = os.environ.get(prefix + '_MODEL') or ('gemini-4-hydrogen' if provider == 'gemini' else 'gpt-4.1-mini')
    result = {'provider': provider, 'configured': bool(key), 'model': model}
    if not key:
        return dict(result, status='missing_key')
    if provider == 'gemini':
        body = {'model': model, 'store': False, 'input': 'Reply OK.', 'generation_config': {'max_output_tokens': 32}}
    else:
        body = {'model': model, 'store': False, 'input': 'Reply OK.', 'max_output_tokens': 32}
    start = time.perf_counter()
    try:
        planner._request(provider, key, body)
        result.update(status='ready', generation_verified=True)
    except planner.ProviderError as error:
        result.update(status='blocked', generation_verified=False, http_status=error.status, code=error.code, action=str(error))
    result['duration_ms'] = round((time.perf_counter() - start) * 1000)
    return result


if __name__ == '__main__':
    for provider in ('gemini', 'openai'):
        print(json.dumps(check(provider)), flush=True)
