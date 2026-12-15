import importlib.util,json,sqlite3,tempfile,unittest,zlib
from pathlib import Path
import colorado_trails,county_layers
spec=importlib.util.spec_from_file_location('county_import',Path(__file__).resolve().parents[1]/'scripts/import_county_layers.py');county_import=importlib.util.module_from_spec(spec);spec.loader.exec_module(county_import)
class LocalLayers(unittest.TestCase):
 def test_display_geometry_is_small_and_never_changes_original_source(self):
  import copy
  line=[[-106+i*.00001,39+(i%2)*.000001,1000+i]for i in range(1000)]
  feature={'type':'Feature','geometry':{'type':'MultiLineString','coordinates':[line,[[-105.8,39],[-105.7,39]]]},'properties':{'id':'test','source_id':'cpw-15-1','name':'Test','attributes':{'access':'yes'},'node_ids':[1,2]}}
  source={'type':'FeatureCollection','features':[feature],'total':1};original=copy.deepcopy(source)
  result=colorado_trails.display_collection(source,[-107,38,-105,40],'coarse');shown=result['features'][0]
  self.assertEqual(source,original);self.assertTrue(shown['properties']['display_only']);self.assertNotIn('attributes',shown['properties'])
  self.assertEqual(len(shown['geometry']['coordinates']),2);self.assertEqual(shown['geometry']['coordinates'][0][0],line[0][:2]);self.assertEqual(shown['geometry']['coordinates'][0][-1],line[-1][:2])
  self.assertLess(len(json.dumps(result)),len(json.dumps(source))//5)
 def test_exact_source_endpoint_topology(self):
  def f(i,line):return {'type':'Feature','geometry':{'type':'MultiLineString','coordinates':[line]},'properties':{'id':'cpw-15-'+str(i),'source_layer':15,'category':'trail','access':'yes'}}
  a=f(1,[[-106,39],[-105.9,39],[-105.8,39]]);b=f(2,[[-105.8,39],[-105.7,39]]);cross=f(3,[[-105.9,38.9],[-105.9,39],[-105.9,39.1]])
  out=colorado_trails.routing_features({'features':[a,b,cross]});self.assertEqual(out[0]['properties']['node_ids'][-1],out[1]['properties']['node_ids'][0]);self.assertNotEqual(out[0]['properties']['node_ids'][1],out[2]['properties']['node_ids'][1]);self.assertEqual(out[0]['geometry']['coordinates'],a['geometry']['coordinates'][0]);self.assertNotIn('node_ids',a['properties'])
  high=f(4,[[-105.8,39,80],[-105.7,39,80]]);low=f(5,[[-105.8,39,0],[-105.7,39,0]]);h,l=colorado_trails.routing_features({'features':[high,low]});self.assertNotEqual(h['properties']['node_ids'][0],l['properties']['node_ids'][0])
 def test_stream_preserves_holes_and_every_feature(self):
  feature={'type':'Feature','properties':{'LUD':'R-6','note':'data only'},'geometry':{'type':'Polygon','coordinates':[[[-123,45],[-122,45],[-122,46],[-123,45]],[[-122.9,45.1],[-122.8,45.1],[-122.9,45.2],[-122.9,45.1]]]}}
  with tempfile.TemporaryDirectory()as d:
   p=Path(d)/'input.geojson';p.write_text(json.dumps({'type':'FeatureCollection','features':[feature,feature]}));result=list(county_import.features(p,chunk_size=17));self.assertEqual(result,[feature,feature]);self.assertEqual(county_import.bounds(feature['geometry']),[-123,45,-122,46])
 def test_invalid_county_coordinates(self):
  with self.assertRaises(ValueError):county_import.bounds({'coordinates':[[[900,45],[901,45]]]})
 def test_regional_county_query_distributes_records_and_preserves_geometry(self):
  with tempfile.TemporaryDirectory()as d:
   root=Path(d);features=[]
   for x in range(8):
    for i in range(8):
     w=-123+x*.07;s=45.3+i*.0001
     features.append({'type':'Feature','properties':{'OBJECTID':x*8+i+1,'LUD':str(x)},'geometry':{'type':'Polygon','coordinates':[[[w,s],[w+.001,s],[w+.001,s+.001],[w,s]]]}})
   source=root/'source.geojson';source.write_text(json.dumps({'type':'FeatureCollection','features':features}));empty=root/'empty.geojson';empty.write_text('{"type":"FeatureCollection","features":[]}');database=root/'county.sqlite3';county_import.run(source,empty,database)
   result=county_layers.query('zoning',[-123.1,45.2,-122.3,45.8],limit=12,path=database)
   self.assertEqual(result['total'],64);self.assertTrue(result['truncated']);self.assertGreaterEqual(len({f['properties']['district']for f in result['features']}),6)
   originals={f['properties']['OBJECTID']:f['geometry']for f in features}
   for f in result['features']:self.assertEqual(f['geometry'],originals[f['properties']['attributes']['OBJECTID']])
 def test_missing_import_is_explicit(self):
  with tempfile.TemporaryDirectory()as d:
   self.assertFalse(county_layers.status(Path(d)/'absent.sqlite3')['ready']);self.assertFalse(colorado_trails.status(Path(d)/'absent.sqlite3')['ready'])
 def test_region_validation(self):
  self.assertEqual(colorado_trails.query([-123,44,-122.9,44.1])['features'],[])
  with self.assertRaises(ValueError):colorado_trails.query([float('nan'),39,-105,40])
  with self.assertRaises(ValueError):county_layers.query('taxlots',[-123,45,-121,46])
if __name__=='__main__':unittest.main()
