import json
import pathlib
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import oregon_forecast
import recreation
import regions
import public_layers

ROOT=pathlib.Path(__file__).resolve().parents[1]

class OregonTests(unittest.TestCase):
 def test_region_envelopes_reject_unsupported_and_cross_state_views(self):
  self.assertEqual(regions.region_for_bounds([-121.9,44.35,-121.8,44.45]),'oregon')
  self.assertEqual(regions.region_for_bounds([-106.1,39.4,-106,39.5]),'colorado')
  self.assertEqual(public_layers.validate_bounds([-121.9,44.35,-121.8,44.45]),[-121.9,44.35,-121.8,44.45])
  for box in [[-122,39,-121,40],[-122,40,-105,45],[True,44,-121,45],[float('nan'),44,-121,45]]:
   with self.assertRaises(ValueError):regions.region_for_bounds(box)
 def test_directory_contains_twelve_sourced_resorts(self):
  fc=json.loads((ROOT/'static/data/oregon/destinations.geojson').read_text())
  resorts=[f for f in fc['features']if f['properties']['kind']=='Resort area']
  self.assertEqual(len(resorts),12)
  for feature in resorts:
   p=feature['properties'];self.assertTrue(p['source_url'].startswith('https://www.openstreetmap.org/'))
   self.assertEqual(p['region'],'oregon');self.assertIn(p['license'],['ODbL 1.0'])
  self.assertTrue({'Mt. Bachelor','Mt. Hood Meadows','Cooper Spur','Summit Pass'}.issubset({f['properties']['name']for f in resorts}))
 def test_starter_preserves_source_topology_and_has_access_layers(self):
  fc=json.loads((ROOT/'static/data/oregon/recreation.geojson').read_text())
  categories={f['properties']['category']for f in fc['features']}
  self.assertTrue({'piste','lift','tour','trail','parking','trailhead'}.issubset(categories))
  self.assertEqual(len({f['properties']['id']for f in fc['features']}),len(fc['features']))
  trails=[f for f in fc['features']if f['geometry']['type']=='LineString'and f['properties']['category']=='trail']
  self.assertTrue(any(len(f['properties'].get('node_ids',[]))==len(f['geometry']['coordinates'])for f in trails))
 def test_peak_inventory_includes_volcanoes(self):
  fc=json.loads((ROOT/'static/data/oregon/peaks.geojson').read_text())
  names={f['properties']['name']for f in fc['features']}
  self.assertTrue({'Mount Hood','Mount Bachelor','South Sister','Broken Top'}.issubset(names))
 def test_expired_forecast_does_not_supply_current_hazard(self):
  now=datetime(2026,12,14,9,tzinfo=timezone.utc)
  f={'type':'Feature','id':1,'geometry':{'type':'Polygon','coordinates':[]},'properties':{'state':'OR','danger_level':4,'start_date':(now-timedelta(days=2)).isoformat(),'end_date':(now-timedelta(days=1)).isoformat(),'travel_advice':'Expired advice'}}
  p=oregon_forecast.normalize(f,'NWAC',now)['properties']
  self.assertEqual(p['danger_level'],-1);self.assertFalse(p['forecast_valid']);self.assertIsNone(p['travel_advice']);self.assertEqual(p['published_danger_level'],4)
 def test_feed_filters_oregon_and_loads_published_bands(self):
  now=datetime.now(timezone.utc)
  def feature(state):return {'type':'Feature','id':1 if state=='OR'else 2,'geometry':{'type':'Polygon','coordinates':[]},'properties':{'state':state,'danger_level':2,'start_date':(now-timedelta(hours=2)).isoformat(),'end_date':(now+timedelta(hours=12)).isoformat()}}
  layer={'features':[feature('OR'),feature('WA')]}
  products=[{'id':10,'published_time':now.isoformat(),'forecast_zone':[{'id':1}]}]
  detail={'bottom_line':'Source text','danger':[{'valid_day':'current','upper':3,'middle':2,'lower':1}],'forecast_avalanche_problems':[]}
  with patch.object(oregon_forecast.fetch_caic,'get_json',side_effect=[layer,products,detail]):rows,warnings=oregon_forecast.fetch_center('NWAC')
  self.assertEqual(len(rows),1);self.assertEqual(rows[0]['properties']['bands'],{'above':3,'near':2,'below':1});self.assertEqual(warnings,[])
 def test_offline_recreation_fallback_is_dated_and_view_limited(self):
  bounds=[-121.9,44.35,-121.8,44.45]
  with tempfile.TemporaryDirectory()as cache,patch.object(recreation,'CACHE',cache),patch.object(recreation,'query_osm',side_effect=RuntimeError('offline')):
   fc=recreation.get_recreation(bounds)
  self.assertTrue(fc['stale']);self.assertTrue(fc['warnings']);self.assertTrue(fc['features']);self.assertEqual(fc['bounds'],bounds)
  self.assertIsNone(recreation.bundled_oregon([-123.2,45.1,-123.1,45.2]))
 def test_place_search_is_region_scoped(self):
  raw={'elements':[{'type':'node','id':1,'lat':44.058,'lon':-121.315,'tags':{'name':'Bend'}},{'type':'node','id':2,'lat':39,'lon':-106,'tags':{'name':'Wrong state'}}]}
  with patch.object(recreation,'query_osm',return_value=raw)as query:
   result=recreation.find_places('Bend, Oregon','oregon')
  self.assertEqual([p['name']for p in result['places']],['Bend']);self.assertIn('-124.7',query.call_args.args[0]);self.assertIn('"Bend"',query.call_args.args[0])

if __name__=='__main__':unittest.main()
