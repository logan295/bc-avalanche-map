import json,unittest
from unittest.mock import patch
import planner
class ToolPlannerTests(unittest.TestCase):
    def setUp(self):
        planner._CALLS.clear()
        self.result=dict(mode='search',area_query='Bend',start_query=None,end_query=None,waypoint_queries=[],overnight_queries=[],activity='ski',category='resort',route_action='new',days=None,distance_miles=None,layer_actions=[],camera_action='none',clarification='')
    def test_search_schema_and_names_only_context(self):
        with patch('planner._generate',return_value=self.result) as generate:
            self.assertEqual(planner.understand({'version':2,'prompt':'Find ski resort in Bend','region':'oregon','context':{'selected_name':'Hoodoo','coord':[-121,44],'secret':'private'}},{'GEMINI_API_KEY':'test'}),self.result)
        sent=json.loads(generate.call_args.args[0]);self.assertEqual(sent['context'],{'selected_name':'Hoodoo'});self.assertIn('NOT hike discovery',generate.call_args.args[2])
    def test_many_stops_and_backpacking(self):
        result={**self.result,'mode':'route','activity':'backpack','waypoint_queries':['Stop '+str(i) for i in range(64)],'days':5,'overnight_queries':['Named hut']}
        with patch('planner._generate',return_value=result):self.assertEqual(planner.understand({'version':2,'prompt':'Backpack five days'},{}),result)
        for field,value in [('waypoint_queries',['x']*65),('days',31),('layer_actions',[{'id':'arbitrary-code','enabled':True}]),('camera_action','eval'),('distance_miles',float('nan'))]:
            planner._CALLS.clear()
            with self.subTest(field=field),patch('planner._generate',return_value={**result,field:value}),self.assertRaises((RuntimeError,ValueError)):planner.understand({'version':2,'prompt':'test'},{})

    def test_area_only_route_becomes_discovery(self):
        base=dict(self.result,mode='route',days=4,distance_miles=4,area_query='Beaverton',category='all',activity='hike')
        for start,mode in [(None,'discover'),('named trailhead','route')]:
            with patch('planner._generate',return_value=dict(base,start_query=start)):
                result=planner.understand({'version':2,'prompt':'Find a four mile walk in Beaverton'}, {})
                self.assertEqual(result['mode'],mode)
                self.assertIsNone(result['end_query'])
                self.assertIsNone(result['days'])
                self.assertEqual(result['distance_miles'],4)
