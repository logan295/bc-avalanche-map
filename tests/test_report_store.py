import json,os,tempfile,unittest
from unittest.mock import patch
import report_store

class ReportStoreTests(unittest.TestCase):
 def setUp(self):
  directory=tempfile.TemporaryDirectory();self.addCleanup(directory.cleanup);config=patch.object(report_store,'DB_PATH',os.path.join(directory.name,'reports.sqlite3'));config.start();self.addCleanup(config.stop)
  self.place={'name':'Short Sands','coord':[-123.97,45.76],'region':'oregon','kind':'surf'}
 def test_report_and_verified_links_survive_memory_cache_reset(self):
  report={'place':self.place,'sections':[{'title':'Overview','findings':[{'text':'A beach','source_ids':[1]}]}],'sources':[{'id':1,'url':'https://example.gov'}]}
  report_store.save(self.place,report);report_store.save_links(self.place,[{'label':'Resort','url':'https://example.gov'}]);report_store._READY.clear()
  self.assertTrue(report_store.get(self.place)['saved']);self.assertEqual(report_store.get_links(self.place)[0]['url'],'https://example.gov')
  self.assertTrue(report_store.search('Short','oregon')[0]['ready'])
 def test_identity_region_coordinates_and_kind_do_not_mix(self):
  report_store.enqueue([self.place]);self.assertEqual(len(report_store.search('Short','oregon')),1);self.assertEqual(report_store.search('Short','colorado'),[])
  self.assertIsNone(report_store.get(dict(self.place,coord=[-123.98,45.76])))
  self.assertIsNone(report_store.get(dict(self.place,kind='parking')))
 def test_claim_is_single_owner_and_priority_is_resumable(self):
  report_store.enqueue([self.place,dict(self.place,name='Peak',kind='peak')]);first=report_store.claim('one');self.assertEqual(first['kind'],'surf');self.assertIsNone(report_store.claim('two'))
  report_store.failure(first,RuntimeError('No evidence'));self.assertEqual(report_store.status()['counts']['failed'],1)
  self.assertEqual(report_store.claim('one')['kind'],'peak');report_store.enabled(False);self.assertIsNone(report_store.claim('one'))
 def test_bad_generic_names_and_wildcard_queries_do_not_enrich_fake_places(self):
  report_store.enqueue([dict(self.place,name='Unnamed trail'),self.place]);self.assertEqual(report_store.status()['total'],1);self.assertEqual(report_store.search('%','oregon'),[])
 def test_source_registration_rejects_nonfinite_and_out_of_region(self):
  features=[{'type':'Feature','geometry':{'type':'Point','coordinates':[0,0]},'properties':{'name':'Wrong coast'}},{'type':'Feature','geometry':{'type':'Point','coordinates':[-123.97,45.76]},'properties':{'name':'Short Sands','category':'surf'}}]
  self.assertEqual(report_store.register_features(features,'oregon'),1);self.assertEqual(report_store.status()['total'],1)

 def test_registering_one_place_does_not_generate_unrelated_pending_reports(self):
  report_store.enqueue([self.place])
  other={'type':'Feature','geometry':{'type':'Point','coordinates':[-123.96,45.75]},'properties':{'name':'Other Beach','category':'surf'}}
  report_store.register_features([other],'oregon')
  self.assertIsNone(report_store.get(self.place))
  self.assertIsNotNone(report_store.get({'name':'Other Beach','coord':[-123.96,45.75],'region':'oregon','kind':'surf'}))

 def test_cpw_path_pieces_share_one_logical_report_without_parcel_research(self):
  def feature(fid,coord):return {'type':'Feature','geometry':{'type':'Point','coordinates':coord},'properties':{'id':'cpw-path-'+str(fid),'source_id':'cpw-15-'+str(fid),'name':'Named Trail','category':'trail','source_url':'https://example.gov','attributes':{'place_id':123,'manager':'USFS'}}}
  report_store.register_features([feature(1,[-106,39]),feature(2,[-106.01,39.01])],'colorado')
  self.assertEqual(report_store.status()['total'],1)
  first={'name':'Named Trail','coord':[-106,39],'region':'colorado','kind':'trail'}
  second=dict(first,coord=[-106.01,39.01]);report_store.save(first,{'place':first,'sources':[]})
  self.assertEqual(report_store.get(second)['place'],first)
  parcel=feature(3,[-106,39]);parcel['properties']['category']='county_taxlot';report_store.register_features([parcel],'colorado')
  self.assertEqual(report_store.status()['total'],1)

 def test_long_source_attributes_keep_complete_json_and_drop_raw_geometry(self):
  feature={'type':'Feature','geometry':{'type':'Point','coordinates':[-106,39]},'properties':{'name':'Long Named Trail','category':'trail','source_id':'cpw-15-1','surface':'dirt','node_ids':list(range(20000)),'attributes':{'node_ids':'x'*40000,'description':'é'*40000,**{str(i):'x'*1000 for i in range(100)}}}}
  self.assertEqual(report_store.register_features([feature],'colorado'),1)
  place={'name':'Long Named Trail','coord':[-106,39],'region':'colorado','kind':'trail'}
  evidence=report_store.metadata(place)['evidence']
  self.assertEqual(evidence['surface'],'dirt');self.assertNotIn('node_ids',evidence)
  self.assertLessEqual(len(report_store.evidence_json(evidence).encode()),16000)
  self.assertIsNotNone(report_store.get(place))

 def test_reopening_repairs_old_truncated_evidence_without_losing_report(self):
  report_store.save(self.place,{'sources':[]})
  with report_store.connect() as con:con.execute('UPDATE places SET evidence=?',('{"long":"unterminated',))
  self.assertEqual(report_store.metadata(self.place)['evidence'],{})
  report_store._READY.clear()
  with report_store.connect() as con:self.assertEqual(con.execute('SELECT evidence FROM places').fetchone()['evidence'],'{}')
  self.assertIsNotNone(report_store.get(self.place))

 def test_complete_local_catalog_seed_is_named_only_and_runs_once_per_snapshot(self):
  import sqlite3,zlib
  from pathlib import Path
  import colorado_trails
  source=Path(report_store.DB_PATH).parent/'cpw.sqlite3'
  with sqlite3.connect(source) as con:
   con.execute('CREATE TABLE features(name TEXT,feature BLOB)')
   for named in (True,False):
    feature={'type':'Feature','geometry':{'type':'Point','coordinates':[-106,39]},'properties':{'name':'Real Trail' if named else 'Mapped trail','source_named':named,'source_id':'cpw-15-'+str(named),'category':'trail'}}
    con.execute('INSERT INTO features VALUES(?,?)',(feature['properties']['name'],zlib.compress(json.dumps(feature).encode())))
  with patch.object(colorado_trails,'DATABASE',source):
   self.assertEqual(report_store.seed_cpw(),1);self.assertEqual(report_store.seed_cpw(),0)
  self.assertEqual(report_store.status()['total'],1);self.assertEqual(report_store.search('Real','colorado')[0]['name'],'Real Trail')
