#!/usr/bin/env python3
"""Resume the durable named-place queue; pausing keeps unfinished work on disk."""
import argparse,json,os,signal,sys
sys.path.insert(0,os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import report_store
import server

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--worker',action='store_true');args=parser.parse_args()
    print(json.dumps(report_store.seed()),flush=True);print('Source cards prepared:',report_store.seed_baselines(),flush=True)
    if args.worker:
        def stop(signum,frame):raise SystemExit(0)
        signal.signal(signal.SIGTERM,stop)
        try:report_store.run_worker(server.load_secrets)
        finally:
            with report_store.connect() as con:
                row=con.execute('SELECT owner FROM worker WHERE id=1').fetchone()
                if row and (row['owner'] or '').startswith(str(os.getpid())+'-'):
                    con.execute('UPDATE worker SET owner=NULL,heartbeat=NULL WHERE id=1')
                    con.execute("UPDATE places SET status='pending' WHERE status='running'")
