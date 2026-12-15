import unittest
from unittest.mock import patch
import place_links


class VisitorLinkTests(unittest.TestCase):
    def test_links_require_native_sources_and_fetched_operator_host(self):
        sources=[{'id': 1, 'url': 'https://search.example/resort'}, {'id': 2, 'url': 'https://search.example/cams'}, {'id': 3, 'url': 'https://search.example/map'}]
        candidates=[{'kind': k, 'source_ids': [i]} for k,i in [('resort',1),('cams',2),('trail map',3)]]
        def page(url):
            return {'https://search.example/resort': ('https://skibowl.example/', 'Mt. Hood Skibowl official operator'),
                    'https://search.example/cams': ('https://skibowl.example/webcams', 'Live webcams'),
                    'https://search.example/map': ('https://unrelated.example/trail-map', 'Trail map')}[url]
        with patch.object(place_links, 'fetch_page', side_effect=page):
            result=place_links.checked_links(candidates,sources,{'name':'Mt. Hood Skibowl'})
        self.assertEqual([x['label'] for x in result],['Resort','Cams'])
        self.assertEqual(result[1]['url'],'https://skibowl.example/webcams')

    def test_no_homepage_or_unresolved_pages_produce_no_guessed_links(self):
        self.assertEqual(place_links.checked_links([{'kind':'cams','source_ids':[1]}],[{'id':1,'url':'https://example.com'}],{'name':'Skibowl'}),[])
        with patch.object(place_links,'fetch_page',side_effect=TimeoutError):
            self.assertEqual(place_links.checked_links([{'kind':'resort','source_ids':[1]}],[{'id':1,'url':'https://example.com'}],{'name':'Skibowl'}),[])

    def test_private_redirect_targets_are_rejected(self):
        for host in ['https://127.0.0.1/', 'https://[::1]/', 'http://example.com', 'https://user:password@example.com']:
            with self.subTest(url=host),self.assertRaises(ValueError):place_links.public_url(host)
