from datetime import datetime, timezone
import pytest
from worker.battle_performance import normalize_games, review_ends, evaluate

TRADE = {'id':'a','completedAt':'2026-11-18T20:00:00Z','moves':[
    {'playerId':1,'fromTeamId':1,'toTeamId':2}, {'playerId':2,'fromTeamId':2,'toTeamId':1}]}
STATS = {'PTS':20,'REB':5,'AST':4,'STL':1,'BLK':1,'3PM':2,'TO':2,'FGM':7,'FGA':15,'FTM':4,'FTA':5}
def game(when,stats=None):return {'id':when,'startsAt':when,'stats':stats or STATS}

def test_only_completed_pacific_weeks_after_monday_noon():
    assert list(review_ends(TRADE['completedAt'],datetime(2026,11,23,19,59,tzinfo=timezone.utc))) == []
    assert list(review_ends(TRADE['completedAt'],datetime(2026,11,23,20,tzinfo=timezone.utc))) == ['2026-11-22']
    assert list(review_ends(TRADE['completedAt'],datetime(2026,11,30,20,tzinfo=timezone.utc))) == ['2026-11-22','2026-11-29']

def test_only_after_trade_and_through_week_end_count():
    logs={1:[],2:[game('2026-11-18T19:00:00Z'), game('2026-11-19T03:00:00Z'), game('2026-11-23T07:30:00Z'),game('2026-11-23T08:00:00Z')]}
    target,evidence=evaluate(TRADE,1,logs,'2026-11-22')
    assert evidence['received']['PTS']==40
    assert len(evidence['games'])==2
    assert target>0
    assert evaluate(TRADE,2,logs,'2026-11-22')[0]==-target

def test_attempt_weighting_turnovers_ties_and_missed_games():
    bad={**STATS,'FGM':4,'FGA':20,'FTM':1,'FTA':5,'TO':6}
    logs={1:[game('2026-11-20T03:00:00Z',bad)],2:[game('2026-11-20T03:00:00Z')]}
    target,evidence=evaluate(TRADE,1,logs,'2026-11-29')
    assert evidence['edge']==3  # Equal counting stats, wins FG impact / FT impact / TO.
    assert target>0
    assert evaluate(TRADE,1,{1:[],2:[]},'2026-11-29')[0]==0
    with pytest.raises(KeyError): evaluate(TRADE,1,{1:[]},'2026-11-29')

def payload():
    return {'filters':[{'name':'season','value':'2027'}], 'names':['points','totalRebounds','assists','steals','blocks','turnovers','fieldGoalsMade-fieldGoalsAttempted','freeThrowsMade-freeThrowsAttempted','threePointFieldGoalsMade-threePointFieldGoalsAttempted'],
            'events':{'1':{'id':'1','gameResult':'W','gameDate':'2026-11-20T03:00:00Z'}},
            'seasonTypes':[{'displayName':'2026-27 Regular Season','categories':[{'type':'event','events':[{'eventId':'1','stats':['20','5','4','1','1','2','7-15','4-5','2-5']}]}]}]}

def test_game_log_validation_and_dedup():
    p=payload(); row=p['seasonTypes'][0]['categories'][0]['events'][0]
    p['seasonTypes'][0]['categories'][0]['events'].append(row)
    assert len(normalize_games(p,2027))==1
    with pytest.raises(ValueError): normalize_games(p,2026)
    row['stats'][0]='--'
    with pytest.raises(ValueError): normalize_games(p,2027)
    with pytest.raises(KeyError): normalize_games({},2027)
    p=payload();p['events']={}
    with pytest.raises(KeyError): normalize_games(p,2027)
