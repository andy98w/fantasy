import copy
from threading import Event
import pytest
from worker.live import normalize_live
from worker.espn import SyncError
from worker import live

def inputs():
    stats={str(k):{'score':v} for k,v in [(0,20),(6,10),(3,4),(2,2),(1,1),(17,3),(19,.5),(20,.8),(11,2)]}
    m={'id':7,'matchupPeriodId':2,'home':{'teamId':1,'cumulativeScore':{'wins':5,'scoreByStat':stats}},'away':{'teamId':2,'cumulativeScore':{'wins':4,'scoreByStat':stats}}}
    s={'league':{'id':123,'season':2027,'matchupPeriod':2},'matchups':[{'id':7,'home':{'teamId':1},'away':{'teamId':2}}]}
    return {'schedule':[m]},s

def test_live_rejects_partial_wrong_period_and_wrong_teams():
    p,s=inputs()
    assert normalize_live(p,s)['matchups'][0]['home']['wins']==5
    for field,value in [('id',8),('matchupPeriodId',3)]:
        bad=copy.deepcopy(p);bad['schedule'][0][field]=value
        with pytest.raises(SyncError):normalize_live(bad,s)
    bad=copy.deepcopy(p);bad['schedule'][0]['home']['teamId']=99
    with pytest.raises(SyncError):normalize_live(bad,s)
    bad=copy.deepcopy(p);del bad['schedule'][0]['home']['cumulativeScore']['scoreByStat']['0']
    with pytest.raises(SyncError):normalize_live(bad,s)
    with pytest.raises(SyncError):normalize_live({'schedule':[]},s)

def test_continuous_loop_keeps_live_refresh_after_full_import_failure(monkeypatch,capsys):
    stopped=Event();calls=[]
    def fail(_):raise RuntimeError('private credential')
    def refresh():calls.append(1);stopped.set()
    monkeypatch.setattr(live,'run',fail)
    monkeypatch.setattr(live,'game_activity',lambda:(True,60))
    monkeypatch.setattr(live,'refresh_scores',refresh)
    live.watch(stopped)
    assert calls==[1]
    assert 'private' not in capsys.readouterr().err

@pytest.mark.parametrize('offset,state,expected', [(8,'pre',(False,900)), (1/3,'pre',(False,300)), (0,'in',(True,60)), (-2,'post',(True,60)), (-8,'post',(False,900))])
def test_activity_polling_adapts_to_schedule(monkeypatch, offset, state, expected):
    from datetime import datetime, timezone, timedelta
    now=datetime(2026,12,2,18,tzinfo=timezone.utc)
    class FixedDateTime(datetime):
        @classmethod
        def now(cls, tz=None): return now.astimezone(tz)
    class Response:
        def raise_for_status(self): pass
        def json(self): return {'events':[{'date':(now+timedelta(hours=offset)).isoformat(), 'status':{'type':{'state':state}}}]}
    monkeypatch.setattr(live,'datetime',FixedDateTime)
    monkeypatch.setattr(live.public_feed,'get',lambda *a,**kw:Response())
    assert live.game_activity()==expected
