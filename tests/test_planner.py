import io
import json
import unittest
import urllib.error
from unittest.mock import patch
import planner


class PlannerTests(unittest.TestCase):
    def setUp(self):
        planner._CALLS.clear()
        self.payload = {'prompt': 'Ski from Parking to Summit via Hut', 'candidates': [
            {'id': 'a', 'name': 'Parking'}, {'id': 'b', 'name': 'Summit'}, {'id': 'via', 'name': 'Hut'}]}
        self.result = {'start_id': 'a', 'end_id': 'b', 'waypoint_ids': ['via'], 'activity': 'ski', 'clarification': ''}

    def response(self, value):
        return io.StringIO(json.dumps(value))

    def test_gemini_preferred_and_key_server_only(self):
        secrets = {'GEMINI_API_KEY': 'gemini-test-secret', 'OPENAI_API_KEY': 'openai-test-secret'}
        config = planner.configuration(secrets)
        self.assertEqual(config['ai_provider'], 'gemini')
        self.assertNotIn('secret', json.dumps(config))
        reply = {'steps': [{'type': 'model_output', 'content': [{'type': 'text', 'text': json.dumps(self.result)}]}]}
        with patch('urllib.request.urlopen', return_value=self.response(reply)) as call:
            self.assertEqual(planner.interpret(self.payload, secrets), self.result)
        req = call.call_args.args[0]
        self.assertEqual(req.full_url, 'https://generativelanguage.googleapis.com/v1beta/interactions')
        self.assertEqual(req.get_header('X-goog-api-key'), secrets['GEMINI_API_KEY'])
        body = json.loads(req.data)
        self.assertFalse(body['store'])
        self.assertNotIn('secret', req.data.decode())
        self.assertEqual(body['response_format']['schema'], planner._SCHEMA)

    def test_gateway_gemini_validates_ids_without_forwarding_secrets(self):
        config = {'GEMINI_API_KEY':'direct-secret','AI_GATEWAY_TOKEN':'test-secret'}
        self.assertNotIn('secret',json.dumps(planner.configuration(config)))
        reply = {'choices':[{'message':{'content':json.dumps(self.result)}}]}
        with patch('urllib.request.urlopen',return_value=self.response(reply)) as call:
            self.assertEqual(planner.interpret(self.payload,config),self.result)
        req=call.call_args.args[0]
        self.assertEqual(req.get_header('Authorization'),'Bearer test-secret')
        self.assertNotIn('secret',req.data.decode())
        self.assertEqual(json.loads(req.data)['model'],planner.GATEWAY_MODEL)
        self.assertEqual(json.loads(req.data)['response_format']['json_schema']['schema'],planner._SCHEMA)
        reply['choices'][0]['message']['content']=json.dumps(dict(self.result,end_id='invented'))
        with patch('urllib.request.urlopen',return_value=self.response(reply)),self.assertRaises(RuntimeError):
            planner.interpret(self.payload,config)

    def test_openai_still_supported_without_gemini(self):
        reply = {'output': [{'content': [{'type': 'output_text', 'text': json.dumps(self.result)}]}]}
        with patch('urllib.request.urlopen', return_value=self.response(reply)) as call:
            self.assertEqual(planner.interpret(self.payload, {'OPENAI_API_KEY': 'test'}), self.result)
        self.assertEqual(call.call_args.args[0].full_url, 'https://api.openai.com/v1/responses')

    def test_hallucinated_or_malformed_ids_rejected(self):
        for changes in [{'start_id': 'invented'}, {'waypoint_ids': ['invented']}, {'start_id': {}}, {'activity': 'fly'}]:
            with self.subTest(changes=changes), self.assertRaises(RuntimeError):
                planner._validate(dict(self.result, **changes), self.payload['candidates'])

    def test_gemini_quota_does_not_retry_or_expose_provider_text(self):
        error = urllib.error.HTTPError('https://generativelanguage.googleapis.com', 429, 'Quota', {},
            self.response({'error': {'status': 'RESOURCE_EXHAUSTED', 'message': 'private-secret'}}))
        with patch('urllib.request.urlopen', side_effect=error) as call:
            with self.assertRaises(planner.ProviderError) as ctx:
                planner.interpret(self.payload, {'GEMINI_API_KEY': 'test', 'OPENAI_API_KEY': 'test'})
        self.assertEqual(call.call_count, 1)
        self.assertEqual(ctx.exception.status, 429)
        self.assertIn('Gemini', str(ctx.exception))
        self.assertNotIn('private-secret', str(ctx.exception))

    def test_empty_or_non_json_output_rejected(self):
        for response in [{'steps': []}, {'steps': [{'type': 'model_output', 'content': [{'type': 'text', 'text': 'bad'}]}]}]:
            planner._CALLS.clear()
            with patch('urllib.request.urlopen', return_value=self.response(response)), self.assertRaises(RuntimeError):
                planner.interpret(self.payload, {'GEMINI_API_KEY': 'test'})

    def test_gemini_depleted_prepaid_credit_has_a_specific_actionable_error(self):
        error = urllib.error.HTTPError('https://generativelanguage.googleapis.com', 402, 'Payment Required', {},
            self.response({'error': {'code': 'payment_required', 'message': 'private request details'}}))
        with patch('urllib.request.urlopen', side_effect=error) as call:
            with self.assertRaises(planner.ProviderError) as ctx:
                planner.interpret(self.payload, {'GEMINI_API_KEY': 'test', 'OPENAI_API_KEY': 'test'})
        self.assertEqual(call.call_count, 1)
        self.assertEqual(ctx.exception.status, 402)
        self.assertEqual(ctx.exception.code, 'gemini_credit_balance_exhausted')
        self.assertIn('Add credits', str(ctx.exception))
        self.assertNotIn('private request', str(ctx.exception))

    def test_discovery_does_not_require_preloaded_location_ids(self):
        expected={'mode':'discover','area_query':'Minturn','start_query':None,'end_query':None,'waypoint_queries':[],'activity':'hike','distance_miles':4,'clarification':''}
        with patch('planner._generate',return_value=expected) as call:
            result=planner.understand({'prompt':'Find a 4-mile hike near Minturn'},{'GEMINI_API_KEY':'test'})
        self.assertEqual(result,expected)
        self.assertIn('Do not require explicit endpoints',call.call_args.args[2])

if __name__ == '__main__':
    unittest.main()
