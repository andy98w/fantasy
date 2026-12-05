import httpx
import pytest
from worker.public_feed import PublicFeed
from worker import battle_performance as battles


def test_denial_cooldown_recovery_and_retry_after():
    now = [0]
    statuses = [403, 429, 200]
    calls = []
    def request(url, **kwargs):
        calls.append(url)
        return httpx.Response(statuses.pop(0), request=httpx.Request('GET', url), headers={'retry-after': '1800'})
    feed = PublicFeed(request, lambda: now[0])
    with pytest.raises(httpx.HTTPStatusError): feed.get('https://example.com/scoreboard')
    now[0] = 900
    with pytest.raises(RuntimeError): feed.get('https://example.com/gamelog')
    assert len(calls) == 1
    now[0] = 1800
    with pytest.raises(httpx.HTTPStatusError): feed.get('https://example.com/gamelog')
    now[0] = 3600
    assert feed.get('https://example.com/scoreboard').status_code == 200
    assert feed.states["example.com"]["failures"] == 0


def test_trade_history_batch_stops_on_failure_and_reuses_good_logs(monkeypatch):
    from worker.tests.test_battle_performance import payload
    calls = []
    def request(url, **kwargs):
        calls.append(url)
        return httpx.Response(200 if len(calls) == 1 else 403, json=payload(), request=httpx.Request('GET', url))
    monkeypatch.setattr(battles, '_LOG_CACHE', {})
    monkeypatch.setattr(battles, 'public_feed', PublicFeed(request))
    logs = battles.load_logs([1, 2, 3], 2027)
    assert len(logs[1]) == 1
    assert logs[2] is None and 3 not in logs
    assert len(calls) == 2
    again = battles.load_logs([1, 2, 3], 2027)
    assert again[1] == logs[1]
    assert again[2] is None
    assert len(calls) == 2


def test_denial_does_not_block_independent_history_host():
    calls = []
    def request(url, **kwargs):
        calls.append(url)
        return httpx.Response(403 if 'site.api.' in url else 200, request=httpx.Request('GET', url))
    feed = PublicFeed(request)
    with pytest.raises(httpx.HTTPStatusError): feed.get('https://site.api.espn.com/scoreboard')
    assert feed.get('https://site.web.api.espn.com/gamelog').status_code == 200
    with pytest.raises(RuntimeError): feed.get('https://site.api.espn.com/summary')
    assert len(calls) == 2
