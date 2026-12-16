import concurrent.futures
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import shared_maps
import planner


class SharingTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        for ctx in (patch.dict(os.environ, {}, clear=True),
                    patch.object(shared_maps, 'DB', Path(temp.name)/'test.sqlite3')):
            ctx.start()
            self.addCleanup(ctx.stop)
        self.token = shared_maps.handle(dict(action='create', name='Weekend'))['token']

    def call(self, action, **fields):
        return shared_maps.handle(dict(action=action, token=self.token, **fields))

    def test_concurrent_pins(self):
        def add(i):
            return self.call('add', author=str(i), name='Meeting point', coord=[-106,39])
        with concurrent.futures.ThreadPoolExecutor(6) as pool:
            list(pool.map(add, range(8)))
        board = self.call('read')
        self.assertNotIn('token', board)
        self.assertNotIn(self.token.encode(), shared_maps.DB.read_bytes())
        self.assertEqual(len(board['pins']),8)
        self.assertEqual(self.call('read', since=9),dict(revision=9))
        self.assertEqual(len(self.call('remove', id=board['pins'][1]['id'])['pins']),7)

    def test_boundaries(self):
        for coord in ([1,False],[1,float('nan')],[1,91],[-181,1],['0',0],None):
            with self.assertRaises(ValueError):
                self.call('add', author='A',name='a',coord=coord)
        with self.assertRaises(ValueError):
            shared_maps.handle(dict(action='read',token='missing'))
        with patch.dict(os.environ,{'VERCEL':'1'}),self.assertRaises(LookupError):
            self.call('read')

    def test_gemini_route_edits(self):
        planner._CALLS.clear()
        for action in ['reverse','out_and_back']:
            result=dict(mode='route',area_query=None,start_query=None,end_query=None,waypoint_queries=[],
                        overnight_queries=[],activity='all',category='all',route_action=action,days=None,
                        distance_miles=None,layer_actions=[],camera_action='none',clarification='')
            with patch('planner._generate',return_value=result) as generate:
                self.assertEqual(planner.understand(dict(version=2,prompt=action,
                    context=dict(activity='bike',token=self.token)),{}),result)
                self.assertNotIn(self.token,generate.call_args.args[0])
                self.assertIn('bike',generate.call_args.args[0])

    def test_blob_private_read_and_conflicting_updates(self):
        import io, json, urllib.error
        requests=[]
        def store(req, timeout):
            requests.append(req)
            self.assertNotIn(self.token,req.full_url)
            self.assertNotIn(self.token.encode(),req.data or b'')
            if req.get_method() == 'PUT':
                self.assertEqual(req.get_header('X-vercel-blob-access'),'private')
                self.assertEqual(req.get_header('X-if-match'),str(len(requests)-1))
                if len(requests)==2:
                    raise urllib.error.HTTPError(req.full_url,412,'Conflict',{},None)
                path=urllib.parse.parse_qs(urllib.parse.urlparse(req.full_url).query)['pathname'][0]
                return io.StringIO(json.dumps(dict(pathname=path)))
            self.assertIn('.private.blob.vercel-storage.com/',req.full_url)
            self.assertTrue(req.full_url.endswith('?cache=0'))
            row=io.StringIO(json.dumps(dict(name='Test',revision=len(requests),
                pins=[] if len(requests)==1 else [dict(id='other')])))
            row.headers={'ETag':str(len(requests))}
            return row
        with patch.dict(os.environ,{'VERCEL':'1','BLOB_READ_WRITE_TOKEN':'vercel_blob_rw_test_example'}), patch('urllib.request.urlopen',side_effect=store):
            self.assertTrue(shared_maps.enabled())
            result=self.call('add',author='A',name='Mine',coord=[0,0])
            self.assertEqual(len(result['pins']),2)
            self.assertEqual(result['pins'][0]['id'],'other')
            self.assertNotIn('token',result)
