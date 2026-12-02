import os
from pathlib import Path
from datetime import datetime, timezone
from uuid import uuid4
from concurrent.futures import ThreadPoolExecutor
import psycopg
from psycopg import sql
import pytest
from worker.battle_performance import update_performance
from worker.tests.test_battle_performance import TRADE, game

def test_weekly_reviews_retry_concurrency_vote_preservation_and_scope():
    url=os.environ.get('TEST_DATABASE_URL')
    if not url:pytest.skip('TEST_DATABASE_URL not configured')
    schema='test_'+uuid4().hex
    with psycopg.connect(url,autocommit=True) as admin:
        admin.execute(sql.SQL('CREATE SCHEMA {}').format(sql.Identifier(schema)))
        def connect():return psycopg.connect(url,autocommit=True,options=f'-c search_path={schema}')
        try:
            with connect() as db:
                db.execute(Path('db/schema.sql').read_text())
                db.execute("INSERT INTO battle_ratings VALUES('live:1:2027','best','a:1',1032,2,2)")
            snapshot={'mode':'live','league':{'id':1,'season':2027},'trades':[TRADE]}
            logs={1:[],2:[game('2026-11-20T03:00:00Z')]}
            now=datetime(2026,11,23,20,tzinfo=timezone.utc)
            def review():
                with connect() as db:update_performance(db,snapshot,now,lambda pid,_:logs[pid])
            with ThreadPoolExecutor(2) as pool:list(pool.map(lambda _:review(),range(2)))
            with connect() as db:
                assert db.execute('SELECT count(*) FROM battle_performance').fetchone()[0]==2
                rating,votes=db.execute("SELECT rating,votes FROM battle_ratings WHERE entry_id='a:1'").fetchone()
                assert 1032<rating<=1048 and votes==2
                assert db.execute('SELECT sum(delta) FROM battle_performance').fetchone()[0]==0
                # Simulate an intervening manual vote; retries cannot undo its points.
                db.execute("UPDATE battle_ratings SET rating=rating+7,votes=votes+1 WHERE entry_id='a:1'")
                update_performance(db,snapshot,now,lambda *_:pytest.fail('Already reviewed; must not refetch'))
                assert db.execute("SELECT rating,votes FROM battle_ratings WHERE entry_id='a:1'").fetchone()==(rating+7,3)
                # Next week missing feed: no writes. Recovery completes exactly once.
                later=datetime(2026,11,30,20,tzinfo=timezone.utc)
                def fail(*_):raise RuntimeError('Feed down')
                update_performance(db,snapshot,later,fail)
                assert db.execute('SELECT count(*) FROM battle_performance').fetchone()[0]==2
                logs[2].append(game('2026-11-26T03:00:00Z'))
                update_performance(db,snapshot,later,lambda pid,_:logs[pid])
                assert db.execute('SELECT count(*) FROM battle_performance').fetchone()[0]==4
                assert db.execute('SELECT max(abs(delta)) FROM battle_performance').fetchone()[0]<=16
                assert db.execute("SELECT votes FROM battle_ratings WHERE entry_id='a:1'").fetchone()[0]==3
                # A failure mid-transaction rolls back both ledger and rating.
                db.execute("ALTER TABLE battle_performance ADD CONSTRAINT reject_insert CHECK (week_end < '2026-12-01') NOT VALID")
                before=db.execute('SELECT sum(rating) FROM battle_ratings').fetchone()
                with pytest.raises(psycopg.Error):update_performance(db,snapshot,datetime(2026,12,7,20,tzinfo=timezone.utc),lambda pid,_:logs[pid])
                assert db.execute('SELECT sum(rating) FROM battle_ratings').fetchone()==before
                assert db.execute('SELECT count(*) FROM battle_performance').fetchone()[0]==4
        finally:admin.execute(sql.SQL('DROP SCHEMA {} CASCADE').format(sql.Identifier(schema)))
