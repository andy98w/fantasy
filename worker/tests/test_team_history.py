from copy import deepcopy

from worker.team_history import enrich_team_history
from worker.tests.test_weekly import side


def fixture():
    home = side()
    home['teamId'] = 1
    away = deepcopy(home)
    away['teamId'] = 2
    away['rosterForMatchupPeriod']['entries'][0]['playerPoolEntry']['player']['id'] = 20
    for team in (home, away):
        team['cumulativeScore']['scoreByStat'].update({'19': {'score': .5}, '20': {'score': 1}})
    game = {'home': home, 'away': away, 'winner': 'TIE', 'id': 88, 'matchupPeriodId': 1}
    from worker.normalize import normalize_matchup
    snapshot = {'league': {'id': 23, 'season': 2027, 'scoringPeriod': 7},
                'forecastSchedule': {'lineupDate': '2026-10-26'},
                'matchups': [], 'teams': [{'id': 1}, {'id': 2}],
                'matchupHistory': [normalize_matchup(game, 2027, include_players=False)]}
    raw = {'league': {'settings': {'scheduleSettings': {'matchupPeriods': {'1': [1], '2': [2]}}}},
           'nbaSchedule': {'settings': {'proTeams': [{'proGamesByScoringPeriod': {
               '6': [{'scoringPeriodId': 6}], '5': [{'scoringPeriodId': 5}]}}]}}}

    def entry(pid, slot, day):
        row = deepcopy(home['rosterForMatchupPeriod']['entries'][0])
        row['lineupSlotId'] = slot
        player = row['playerPoolEntry']['player']
        player['id'] = pid
        player['stats'][1]['scoringPeriodId'] = day
        return row

    payload = {'id': 23, 'seasonId': 2027, 'scoringPeriodId': 6, 'schedule': [game],
               'teams': [{'id': 1, 'roster': {'entries': [entry(1, 0, 6), entry(2, 12, 6),
                                                          entry(3, 13, 6), entry(4, 1, 5)]}},
                         {'id': 2, 'roster': {'entries': [entry(20, 1, 6)]}}]}

    class Client:
        league = 'fake'
        calls = []

        def get(self, url, params, filters):
            self.calls.append((dict(params)['scoringPeriodId'], filters))
            return payload

    return Client(), snapshot, raw, payload


def test_splits_reconcile_and_days_filter_bench_ir_and_previous_games():
    client, snapshot, raw, payload = fixture()
    fresh = deepcopy(snapshot)
    enrich_team_history(client, snapshot, raw, None, limit=1)
    assert client.calls == [(6, {'schedule': {'filterMatchupPeriodIds': {'value': [1]}}})]
    home = snapshot['matchupHistory'][0]['home']
    assert home['performanceComplete'] and home['performers'][0]['stats']['PTS'] == 12
    day = snapshot['teamDays'][0]
    assert day['date'] == '2026-10-25' and day['period'] == 1
    assert day['teams'][0]['playerIds'] == [1] and day['teams'][0]['stats']['PTS'] == 12
    enrich_team_history(client, fresh, raw, snapshot, limit=1)
    assert client.calls[-1] == (5, None)
    assert fresh['matchupHistory'] == snapshot['matchupHistory']
    assert fresh['teamDays'] == snapshot['teamDays']  # wrong date returned, no duplicate


def test_rejects_foreign_leagues_and_invalidates_revised_totals():
    client, snapshot, raw, payload = fixture()
    fresh = deepcopy(snapshot)
    enrich_team_history(client, snapshot, raw, None, limit=1)
    fresh['matchupHistory'][0]['home']['stats']['PTS'] = 25
    enrich_team_history(client, fresh, raw, snapshot, limit=1)
    assert not fresh['matchupHistory'][0]['home']['performanceComplete']
    assert fresh['matchupHistory'][0]['away']['performanceComplete']
    fresh = fixture()[1]
    payload['id'] = snapshot['league']['id'] = 99
    enrich_team_history(client, fresh, raw, snapshot, limit=1)
    assert not fresh['matchupHistory'][0]['home']['performers']
    assert not fresh['teamDays']


def test_optional_outage_keeps_existing_splits_and_days():
    client, snapshot, raw, _ = fixture()
    fresh = deepcopy(snapshot)
    enrich_team_history(client, snapshot, raw, None, limit=1)

    def fail(*args):
        raise TimeoutError()

    client.get = fail
    enrich_team_history(client, fresh, raw, snapshot)
    assert fresh == snapshot
