import unittest
import recreation,planner
class RecreationTests(unittest.TestCase):
 def test_source_and_connectivity_preserved(self):
  raw={'elements':[{'type':'way','id':123,'tags':{'name':'Test trail','highway':'path','access':'private'},'nodes':[1,2],'geometry':[{'lon':-106,'lat':39},{'lon':-105.999,'lat':39}]}]}
  f=recreation.convert(raw)['features'][0]
  self.assertEqual(f['properties']['node_ids'],[1,2]);self.assertEqual(f['properties']['access'],'private')
  self.assertEqual(f['properties']['source_url'],'https://www.openstreetmap.org/way/123')
  self.assertTrue(85<f['properties']['length_m']<88)
 def test_parking_is_not_a_route(self):
  raw={'elements':[{'type':'way','id':9,'tags':{'amenity':'parking'},'nodes':[1,2,1],'geometry':[{'lon':-106,'lat':39},{'lon':-105.999,'lat':39},{'lon':-106,'lat':39}]}]}
  f=recreation.convert(raw)['features'][0];self.assertEqual(f['geometry']['type'],'Point');self.assertEqual(f['properties']['category'],'parking')
 def test_view_bounds(self):
  for bbox in [[-120,39,-110,40],[-106,39,-104,40],[float('nan'),39,-105,40]]:
   with self.assertRaises(ValueError):recreation.get_recreation(bbox)
 def test_ai_key_not_returned_or_required_for_local_matching(self):
  with self.assertRaises(LookupError):planner.interpret({'prompt':'from A to B'}, {})
if __name__=='__main__':unittest.main()
