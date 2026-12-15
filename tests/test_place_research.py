import concurrent.futures
import json
import threading
import unittest
import tempfile
import os
import report_store
from unittest.mock import patch

import place_research as research
import planner


class PlaceResearchTests(unittest.TestCase):
    def setUp(self):
        directory=tempfile.TemporaryDirectory();self.addCleanup(directory.cleanup)
        config=patch.object(report_store,'DB_PATH',os.path.join(directory.name,'reports.sqlite3'));config.start();self.addCleanup(config.stop)
        research._CACHE.clear()
        research._PENDING.clear()
        research._CALLS.clear()
        self.place = {'name': 'Mt. Bachelor', 'coord': [-121.688, 43.979], 'region': 'oregon', 'kind': 'resort'}
        self.secrets = {'GEMINI_API_KEY': 'private-test-key'}
        self.generated={'overview':{'text':'A sourced fact.','source_id':1,'quote':'A sourced fact.'},'facts':[]}
        self.docs=[{'id':1,'url':'https://example.gov/place','title':'Land manager','domain':'example.gov','text':'A sourced fact.'}]
        docs=patch('place_sources.documents',return_value=self.docs);docs.start();self.addCleanup(docs.stop)

    def response(self, text=None, citations=None):
        text = text or '## Overview\nA sourced fact. Unsupported claim.\n\n## Before you go\nCheck official updates.'
        if citations is None:
            citations = [{'type': 'url_citation', 'start_index': 12, 'end_index': 27,
                          'url': 'https://example.gov/place', 'title': 'Land manager'}]
        return {'status': 'completed', 'steps': [{'type': 'model_output', 'content': [
            {'type': 'text', 'text': text, 'annotations': citations}]}]}

    def test_only_exact_cited_spans_become_findings(self):
        result = research.parse_response(self.response())
        self.assertEqual(result['sections'][0]['findings'], [{'text': 'A sourced fact.', 'source_ids': [1]}])
        self.assertNotIn('Unsupported claim', json.dumps(result))
        self.assertEqual(result['sources'][0]['domain'], 'example.gov')

    def test_overlapping_citations_merge_without_swallowing_uncited_gaps(self):
        text = 'A sourced fact. Unsupported claim. Another fact.'
        citations = [{'type': 'url_citation', 'start_index': a, 'end_index': b, 'url': url}
                     for a, b, url in [(0, 15, 'https://one.gov/a'), (2, 15, 'https://two.gov/b'),
                                       (35, len(text), 'https://one.gov/a')]]
        result = research.parse_response(self.response(text, citations))
        findings = result['sections'][0]['findings']
        self.assertEqual(findings[0]['source_ids'], [1, 2])
        self.assertEqual(len(findings), 2)
        self.assertNotIn('Unsupported', json.dumps(result))

    def test_headings_unicode_and_offsets_are_preserved(self):
        text = '## Overview\n🌲 Alpine setting.\n\n## Getting there\nUse the east entrance.'
        start = text.index('Use')
        citations = [{'type': 'url_citation', 'start_index': start, 'end_index': len(text), 'url': 'https://example.gov/access'}]
        result = research.parse_response(self.response(text, citations))
        self.assertEqual(result['sections'][0]['title'], 'Getting there')
        self.assertEqual(result['sections'][0]['findings'][0]['text'], 'Use the east entrance.')

    def test_bad_urls_offsets_and_empty_grounding_are_rejected(self):
        for change in [{'url': 'javascript:alert(1)'}, {'url': 'https://user:password@example.com/'},
                       {'url': 'https://example.com/\nattack'}, {'start_index': -1}, {'end_index': 10000},
                       {'start_index': True}, {'start_index': '0'}]:
            citation = dict(self.response()['steps'][0]['content'][0]['annotations'][0], **change)
            with self.subTest(change=change), self.assertRaises(planner.ProviderError):
                research.parse_response(self.response(citations=[citation]))
        with self.assertRaises(planner.ProviderError):
            research.parse_response(self.response(citations=[]))
        with self.assertRaises(planner.ProviderError):
            research.parse_response(dict(self.response(), status='incomplete'))

    def test_validation_prevents_cross_region_nonfinite_and_bad_names(self):
        for change in [{'region': 'colorado'}, {'coord': [float('nan'), 44]}, {'coord': [True, 44]},
                       {'coord': [-121]}, {'name': ''}, {'kind': {}}, {'region': 'elsewhere'}]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                research.validate(dict(self.place, **change))

    def test_saved_research_summarizes_only_supplied_source_documents(self):
        with patch('place_sources.generate', return_value=self.generated) as request:
            first=research.research(self.place,self.secrets)
            second=research.research(self.place,self.secrets)
        self.assertEqual(request.call_count,1)
        self.assertIn('A sourced fact.',request.call_args.args[0])
        self.assertNotIn('google_search',request.call_args.args[0])
        self.assertFalse(first['cached']);self.assertTrue(second['cached'])
        self.assertNotIn('private-test-key',json.dumps(first))
        self.assertNotIn('private-test-key',json.dumps(research.configuration(self.secrets)))

    def test_distinct_places_do_not_share_cached_identity(self):
        with patch('place_sources.generate', return_value=self.generated) as request:
            research.research(self.place, self.secrets)
            research.research(dict(self.place, coord=[-121.6, 43.9]), self.secrets)
            research.research(dict(self.place, name='Another place'), self.secrets)
            research.research(self.place, dict(self.secrets, PLACE_RESEARCH_MODEL='another-model'))
        self.assertEqual(request.call_count, 3)

    def test_unconfigured_and_provider_failure_do_not_cache_or_fallback(self):
        with self.assertRaises(LookupError):
            research.research(self.place, {})
        with patch('place_sources.generate', side_effect=planner.ProviderError('Unavailable', 429)) as request:
            with self.assertRaises(planner.ProviderError):
                research.research(self.place, self.secrets)
        self.assertEqual(request.call_count, 1)
        self.assertFalse(research._CACHE)
        self.assertFalse(research._PENDING)

    def test_summary_does_not_wait_for_link_verification(self):
        with patch('place_sources.generate', return_value=self.generated), patch('place_links.checked_links') as verify:
            result = research.research(self.place, self.secrets)
        verify.assert_not_called()
        self.assertEqual(result['quick_links'], [])

    def test_simultaneous_same_place_requests_share_a_single_search(self):
        started, release = threading.Event(), threading.Event()
        def slow_request(*args):
            started.set()
            self.assertTrue(release.wait(3))
            return self.generated
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool, patch('place_sources.generate', side_effect=slow_request) as request:
            first = pool.submit(research.research, self.place, self.secrets)
            self.assertTrue(started.wait(3))
            second = pool.submit(research.research, self.place, self.secrets)
            release.set()
            self.assertEqual(first.result()['place'], second.result()['place'])
        self.assertEqual(request.call_count, 1)


if __name__ == '__main__':
    unittest.main()
