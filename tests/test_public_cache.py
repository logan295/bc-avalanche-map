import builtins,concurrent.futures,json,os,pathlib,tempfile,time,unittest
from unittest.mock import patch
import public_layers as layers
import server

class PublicCacheTests(unittest.TestCase):
 def test_deleted_or_corrupt_cache_is_a_miss(self):
  with tempfile.TemporaryDirectory()as folder:
   path=os.path.join(folder,'missing.json')
   self.assertEqual(layers.read_cache(path),(None,None))
   pathlib.Path(path).write_text('{broken')
   self.assertEqual(layers.read_cache(path),(None,None))
   real_open=builtins.open
   def race_open(p,*a,**kw):
    if str(p)==path:raise FileNotFoundError('/private/local/cache.json')
    return real_open(p,*a,**kw)
   with patch('builtins.open',side_effect=race_open):self.assertEqual(layers.read_cache(path),(None,None))
 def test_atomic_writers_do_not_share_a_temp_filename(self):
  with tempfile.TemporaryDirectory()as folder,patch.object(layers,'CACHE',folder):
   path=os.path.join(folder,'shared.json')
   def write(i):return layers.write_cache(path,{'features':[],'writer':i})
   with concurrent.futures.ThreadPoolExecutor(max_workers=8)as pool:results=list(pool.map(write,range(24)))
   self.assertTrue(all(results));value,_=layers.read_cache(path);self.assertIn(value['writer'],range(24));self.assertFalse(list(pathlib.Path(folder).glob('*.tmp')))
 def test_live_data_survives_cache_write_failure(self):
  with tempfile.TemporaryDirectory()as folder,patch.object(layers,'CACHE',folder),patch.object(layers,'query_layer',return_value=([],False)),patch.object(layers,'write_cache',return_value=False):
   value=layers.get_layer('trails',[-106.12,39.44,-106.04,39.51]);self.assertEqual(value['features'],[]);self.assertEqual(value['cache_status'],'unavailable');self.assertEqual(value['warnings'],[])
 def test_parallel_views_share_one_fetch_and_safe_cache(self):
  calls=[]
  def query(*a,**kw):calls.append(1);time.sleep(.01);return [],False
  with tempfile.TemporaryDirectory()as folder,patch.object(layers,'CACHE',folder),patch.object(layers,'query_layer',side_effect=query):
   with concurrent.futures.ThreadPoolExecutor(max_workers=8)as pool:values=list(pool.map(lambda _:layers.get_layer('trails',[-106.12,39.44,-106.04,39.51]),range(16)))
   self.assertEqual(len(calls),1);self.assertTrue(all(v['features']==[]for v in values))
 def test_pruning_tolerates_another_process_removing_files(self):
  class Gone:
   name='gone.json';path='/private/local/gone.json'
   def stat(self):raise FileNotFoundError(self.path)
  class Entries:
   def __enter__(self):return iter([Gone()])
   def __exit__(self,*a):pass
  with patch.object(layers.os,'scandir',return_value=Entries()):layers.prune_cache()
 def test_api_never_exposes_a_local_cache_path(self):
  handler=object.__new__(server.Handler);handler.path='/api/public-layer?source=trails&bbox=-106.12,39.44,-106.04,39.51';handler._json=lambda body,status=200:(status,body)
  with patch.object(layers,'get_layer',side_effect=FileNotFoundError('/Users/private/cache.json')):
   status,body=handler.do_GET()
  self.assertEqual(status,503);self.assertNotIn('/Users/',json.dumps(body));self.assertNotIn('No such file',json.dumps(body))
