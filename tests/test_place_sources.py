import unittest
from unittest.mock import patch
import place_sources

class PlaceEvidenceTests(unittest.TestCase):
 def test_generated_claim_needs_literal_quote_from_a_supplied_source(self):
  docs=[{'id':1,'url':'https://example.gov','title':'Source','domain':'example.gov','text':'Skiing and snowboarding are offered here.'}]
  value={'overview':{'text':'Skiing and snowboarding.','source_id':1,'quote':'Skiing and snowboarding'},'facts':[{'text':'Free parking','source_id':1,'quote':'Free parking'},{'text':'Open now','source_id':99,'quote':'Open now'}]}
  result=place_sources.build({'name':'A'},docs,value)
  self.assertEqual(result['sections'][0]['findings'][0]['text'],'Skiing and snowboarding.')
  self.assertEqual(result['sections'][1]['findings'],[])
 def test_public_source_lookup_does_not_substitute_nearby_other_place(self):
  place={'name':'Mount Hood','coord':[-121.7,45.3],'region':'oregon','kind':'peak'}
  data={'query':{'pages':{'1':{'title':'Mount Jefferson','extract':'A different peak','coordinates':[{'lon':-121.7,'lat':45.3}]}}}}
  with patch.object(place_sources,'request',return_value=data):docs=place_sources.documents(place,{})
  self.assertEqual(len(docs),1);self.assertNotIn('Jefferson',str(docs))
 def test_map_fallback_never_infers_live_status(self):
  result=place_sources.baseline({'name':'A','region':'oregon','kind':'trail'},{'source_url':'https://example.gov','evidence':{'access':'permissive'}})
  self.assertIn('Mapped access',str(result));self.assertNotIn('open now',str(result));self.assertTrue(result['enrichment_pending'])
