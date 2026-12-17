import io,json,math,unittest
from unittest.mock import patch
import marine

class MarineTests(unittest.TestCase):
    def setUp(self):marine._CACHE.clear()
    def test_catalog_unique_sourced_coastal_spots_and_aliases(self):
        fc=marine.spots();self.assertEqual(len(fc['features']),483)
        from collections import Counter
        self.assertEqual(Counter(f['properties']['region'] for f in fc['features']),
                         {'washington':29,'oregon':52,'california':402})
        ids=[f['properties']['id'] for f in fc['features']];self.assertEqual(len(ids),len(set(ids)))
        for f in fc['features']:
            lon,lat=f['geometry']['coordinates'];self.assertTrue(-125.5<=lon<=-116.95 and 32.5<=lat<=49.01)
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

    def test_coast_uses_model_cells_and_excludes_missing_bearings(self):
        data=dict(latitude=45.82,longitude=-124.24,
                  current_units=dict(zip(marine.SWELL.split(','),['m','°','s'])),
                  current=dict(time=1797242400,swell_wave_direction=0,swell_wave_height=1.5,swell_wave_period=12))
        missing=dict(data, latitude=43.9, current=dict(data['current'],swell_wave_direction=None))
        with patch('urllib.request.urlopen',return_value=io.StringIO(json.dumps([data,data,missing]))) as get:
            coast=marine.coastal_swell()
            self.assertEqual(marine.coastal_swell(),coast)
            get.assert_called_once()
            self.assertEqual(coast['cells'],[dict(coord=[-124.24,45.82],height=1.5,period=12,bearing=0,time=1797242400)])

    def test_marine_optional_wind_failure_and_secondary_swell(self):
        def response(request, timeout):
            if 'marine-api.' not in request.full_url:raise TimeoutError()
            self.assertIn('secondary_swell_wave_direction',request.full_url)
            self.assertIn('forecast_days=7',request.full_url)
            return io.StringIO(json.dumps(dict(latitude=44,longitude=-124,hourly=dict(time=[1]))))
        with patch('urllib.request.urlopen',side_effect=response):
            self.assertIsNone(marine.forecast('surf-or-oswald-west-state-park')['wind'])

    def test_buoy_observation_requires_recent_measured_waves(self):
        xml=marine.ET.fromstring('<stations><station type="buoy" id="46041" name="Cape"/><station type="fixed" id="46042"/></stations>')
        head='#STN LAT LON YYYY MM DD hh mm WDIR WSPD GST WVHT DPD APD MWD PRES PTDY ATMP WTMP\n#text\n'
        row='46041 47.35 -124.74 2026 12 16 23 50 250 9.0 12 3.6 12 7.5 267 1014 MM 11.7 9.6'
        now=marine.datetime(2026,12,17,tzinfo=marine.timezone.utc).timestamp()
        rows=marine.parse_buoys(xml,head+'\n'.join([row,row.replace('46041','46042'),row.replace('3.6','MM')]),now)
        self.assertEqual(len(rows),1)
        self.assertEqual((rows[0]['direction'],rows[0]['height'],rows[0]['water_c']),(267,3.6,9.6))
        for invalid in [row.replace('3.6','nan'),row.replace('23 50','12 00'),row.replace('12 16','12 17')]:
            self.assertEqual(marine.parse_buoys(xml,head+invalid,now),[])
        self.assertIsNone(marine.parse_buoys(xml,head+row.replace('267','MM'),now)[0]['direction'])

    def test_buoy_wind_only_update_keeps_prior_wave_timestamp(self):
        station=marine.ET.fromstring('<station id="46041" lat="47" lon="-124" type="buoy"/>')
        data=b"""#YY MM DD hh mm WDIR WSPD GST WVHT DPD APD MWD PRES ATMP WTMP DEWP VIS PTDY TIDE
#yr
2026 12 17 00 00 250 10 12 MM MM MM MM 1014 12 10 MM MM MM MM
2026 12 16 23 50 250 9 12 3.6 12 7.5 267 1014 11.7 9.6 MM MM MM MM
"""
        now=marine.datetime(2026,12,17,tzinfo=marine.timezone.utc).timestamp()
        with patch('marine.time.time',return_value=now),patch('urllib.request.urlopen',return_value=io.BytesIO(data)):
            row=marine._recent_wave(station)[0]
            self.assertEqual((row['time'],row['water_c'],row['height']),(now-600,9.6,3.6))
