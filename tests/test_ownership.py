import concurrent.futures,io,json,threading,time,unittest
from unittest.mock import patch
import ownership

class OwnershipTests(unittest.TestCase):
 def test_fixed_service_and_bounded_parameters(self):
  for layer,box,lod in [(999,[-120,43,-119,44],6),(7,[-180,-85,180,85],6),(7,[float('nan'),43,-119,44],6),(7,[-120,43,-119,44],100)]:
   with self.assertRaises(ValueError):ownership.validate(layer,box,lod)
 def test_concurrent_requests_share_one_source_read(self):
  count=[];body=json.dumps({'type':'FeatureCollection','features':[]}).encode()
  def fetch(request,timeout):count.append(request.full_url);time.sleep(.01);return io.BytesIO(body)
  ownership._cache.clear()
  with patch.object(ownership.urllib.request,'urlopen',side_effect=fetch):
   with concurrent.futures.ThreadPoolExecutor(max_workers=4)as pool:results=list(pool.map(lambda _:ownership.lookup(7,[-120,43,-119.9,43.1],6),range(4)))
   ownership.lookup(7,[-120,43,-119.9,43.1],6)
  self.assertEqual(len(count),1)
  self.assertTrue(count[0].startswith(ownership.BASE+'/7/query?'))
  self.assertTrue(all(r['features']==[]for r in results))
 def test_upstream_error_is_not_cached_as_empty_land(self):
  ownership._cache.clear()
  with patch.object(ownership.urllib.request,'urlopen',return_value=io.BytesIO(b'{"error":{"code":500}}')):
   with self.assertRaises(RuntimeError):ownership.lookup(7,[-120,43,-119.9,43.1],6)
  self.assertEqual(len(ownership._cache),0)
