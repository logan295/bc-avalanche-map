import unittest,tempfile
from unittest.mock import patch
import public_layers as layers

class PublicLayerTests(unittest.TestCase):
 def test_view_bounds(self):
  for box in [[-109,39,-100,39.1],[-106,40,-106.1,39],[float('nan'),39,-106,39.1]]:
   with self.assertRaises(ValueError):layers.validate_bounds(box)
 def test_clipping_keeps_disconnected_sections_separate(self):
  paths=layers.clip_paths([[[-2,0],[0,0],[2,0],[2,2],[0,.5]]],[-1,-1,1,1])
  self.assertEqual(len(paths),2)
  self.assertEqual(paths[0],[[-1.0,0.0],[0.0,0.0],[1.0,0.0]])
  self.assertNotEqual(paths[0][-1],paths[1][0])
 def test_source_attributes_and_unknown_elevation_units(self):
  a={'OBJECTID':7,'CONTOURELEVATION':1200,'CONTOURUNITS':99}
  result=layers.convert([{'attributes':a,'geometry':{'paths':[[[-106.01,39],[-106,39]]]}}],'contours',layers.USGS+'25',[-106.02,38.99,-105.99,39.01])[0]
  self.assertEqual(result['properties']['attributes'],a)
  self.assertEqual(result['properties']['elevation_unit'],'unknown units')
  self.assertIn('unknown units',result['properties']['name'])
  self.assertTrue(result['properties']['geometry_clipped_to_view'])
 def test_geometry_does_not_join_original_paths(self):
  item={'attributes':{'objectid':1,'trail_name':'Public trail'},'geometry':{'paths':[[[-106,39],[-105.99,39]],[[-106,39.01],[-105.99,39.01]]]}}
  f=layers.convert([item],'trails',layers.SOURCES['trails'][0][0],[-106.02,38.99,-105.98,39.02])[0]
  self.assertEqual(f['geometry']['type'],'MultiLineString')
  self.assertEqual(len(f['geometry']['coordinates']),2)

 def test_contour_sources_have_bounded_records_and_coarse_uses_index_only(self):
  calls=[]
  def query(url,where,bounds,limit=0):calls.append((int(url.rsplit('/',1)[-1]),limit));return [],False
  with tempfile.TemporaryDirectory()as directory,patch.object(layers,'CACHE',directory),patch.object(layers,'query_layer',side_effect=query):
   layers.get_layer('contours',[-106.12,39.44,-106.04,39.51],'fine')
   self.assertEqual(sorted(x[0]for x in calls),[25,26,33,34]);self.assertTrue(all(n<=240 for _,n in calls))
   calls.clear();layers.get_layer('contours',[-106.12,39.44,-106.04,39.51],'coarse')
   self.assertEqual(calls,[(11,240)])

if __name__=='__main__':unittest.main()
