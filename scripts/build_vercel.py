"""Verify map snapshots and optionally audit cloud-injected AI credentials."""
import os
import deployment_assets

deployment_assets.verify()
if os.environ.get('CHECK_AI_CONNECTIONS') == '1':
    from check_ai import check
    import json
    for provider in ('gemini','openai'):
        print('AI_CONNECTION_CHECK '+json.dumps(check(provider)),flush=True)
