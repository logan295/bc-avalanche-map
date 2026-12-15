import io,json,math,unittest
from unittest.mock import patch
import marine

class MarineTests(unittest.TestCase):
    def setUp(self):marine._CACHE.clear()
    def test_catalog_unique_sourced_coastal_spots_and_aliases(self):
        fc=marine.spots();self.assertEqual(len(fc['features']),52)
        ids=[f['properties']['id'] for f in fc['features']];self.assertEqual(len(ids),len(set(ids)))
        for f in fc['features']:
            lon,lat=f['geometry']['coordinates'];self.assertTrue(-124.8<=lon<=-123.5 and 41.9<=lat<=46.3)
            self.assertTrue(f['properties']['source_url'].startswith('https://'))
            self.assertTrue(f['properties'].get('location_accuracy'))
            self.assertLessEqual(f['properties']['coordinate_precision_degrees'],0.01)
        self.assertIn('Smugglers Cove',next(f for f in fc['features'] if 'Short Sands' in f['properties']['name'])['properties']['aliases'])
    def test_request_uses_sourced_location_sea_grid_epoch_times_and_cached_model(self):
        data={'latitude':45.79,'longitude':-123.95,'hourly':{'time':[1797242400],'wave_height':[None]},'current':{'wave_height':0,'sea_surface_temperature':12}}
        with patch('urllib.request.urlopen',side_effect=lambda *a,**k:io.StringIO(json.dumps(data))) as call:
            first=marine.forecast('surf-or-oswald-west-state-park');second=marine.forecast('surf-or-oswald-west-state-park')
        self.assertEqual(call.call_count,2);self.assertTrue(second['cached']);self.assertFalse(first['cached'])
        url=next(c.args[0].full_url for c in call.call_args_list if 'marine-api.' in c.args[0].full_url)
        self.assertIn('cell_selection=sea',url);self.assertIn('timeformat=unixtime',url);self.assertIn('length_unit=metric',url)
        self.assertEqual(first['forecast']['hourly']['wave_height'],[None]);self.assertEqual(first['forecast']['current']['wave_height'],0)
    def test_unknown_spot_never_queries_provider(self):
        with patch('urllib.request.urlopen') as call,self.assertRaises(ValueError):marine.forecast('invented')
        call.assert_not_called()
    def test_provider_failure_is_not_cached_or_replaced_with_fake_forecast(self):
        with patch('urllib.request.urlopen',side_effect=TimeoutError),self.assertRaises(RuntimeError):marine.forecast('surf-or-oswald-west-state-park')
        self.assertFalse(marine._CACHE)

    def test_unexpected_provider_units_are_rejected(self):
        data={'latitude':45.79,'longitude':-123.95,'hourly':{'time':[1]},'current_units':{'wave_height':'ft'}}
        with patch('urllib.request.urlopen',side_effect=lambda *a,**k:io.StringIO(json.dumps(data))),self.assertRaises(RuntimeError):marine.forecast('surf-or-oswald-west-state-park')
        self.assertFalse(marine._CACHE)
