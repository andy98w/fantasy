from copy import deepcopy
from datetime import datetime, timezone
from worker.public_history import load_archive, archive_calibration, archive_logs
from worker.battle_performance import load_logs, _LOG_CACHE
from worker.tests.test_daily_calibration import fixture


def archive_fixture():
    snapshot, games = fixture()
    snapshot['league']['id'] = 123
    archive = {'version': 1, 'season': 2027, 'source': 'API-NBA', 'fetchedAt': '2026-11-02T19:00:00Z', 'stale': False,
               'games': [{'game': {'id': g['id'], 'startsAt': g['date'] + 'T20:00:00Z', 'state': 'final'},
                          'complete': True, 'lines': [dict(line, minutes=20) for line in g['lines']]} for g in games]}
    return snapshot, archive


def test_archive_calibrates_real_history_and_refuses_incomplete_or_old_windows():
    snapshot, archive = archive_fixture()
    result = archive_calibration(snapshot, archive)
    assert result['sampleSize'] == 320
    assert result['source'] == 'API-NBA final NBA game statistics'
    broken = deepcopy(archive)
    broken['games'][0]['complete'] = False
    assert archive_calibration(snapshot, broken) is None
    broken = deepcopy(archive)
    broken['fetchedAt'] = '2026-10-30T19:00:00Z'
    assert archive_calibration(snapshot, broken) is None
    assert archive_calibration(snapshot, None) is None


def test_archive_read_checks_identity_freshness_and_does_not_spend_quota():
    snapshot, archive = archive_fixture()
    class Connection:
        def execute(self, query, params):
            assert query.startswith('SELECT payload')
            assert params == ('history:123:2027',)
            return self
        def fetchone(self):
            return [archive]
    now = datetime(2026, 11, 2, 20, tzinfo=timezone.utc)
    assert load_archive(Connection(), snapshot, now) == archive
    assert load_archive(Connection(), snapshot, now.replace(day=4)) is None
    archive['season'] = 2026
    assert load_archive(Connection(), snapshot, now) is None


def test_trade_history_never_interprets_missing_players_or_partial_games_as_zero():
    snapshot, archive = archive_fixture()
    logs = archive_logs(snapshot, archive)
    assert 1 in logs and 2 not in logs
    archive['games'][0]['complete'] = False
    assert archive_logs(snapshot, archive) == {}


def test_trade_log_outage_uses_available_fallback_for_whole_batch(monkeypatch):
    _LOG_CACHE.clear()
    calls = []
    def fail(*args, **kwargs):
        calls.append(1)
        raise RuntimeError('denied')
    monkeypatch.setattr('worker.battle_performance.public_feed.get', fail)
    fallback = {1: [{'id': 'nba-1'}], 3: [{'id': 'nba-3'}]}
    logs = load_logs([1, 2, 3], 2027, fallback)
    assert logs[1] == fallback[1] and logs.get(2) is None and logs[3] == fallback[3]
    assert len(calls) == 1
    assert load_logs([1], 2027, fallback)[1] == fallback[1]
    assert len(calls) == 1
    _LOG_CACHE.clear()
