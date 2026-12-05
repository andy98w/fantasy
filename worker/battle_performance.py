"""Weekly, idempotent adjustments to the SAME MMR used by human votes.

Realized package production since the trade, including games after later moves.
Each category has one vote. Shooting uses makes minus expected makes at fixed
47% FG / 78% FT baselines (attempt weighted). These are scoring conventions,
not fitted forecasts. The performance component targets +/-64 MMR, moves at
most 16 per completed week, and ramps over the first 14 post-trade days.
"""
from datetime import datetime, timedelta, timezone
import json
import math
import sys
from zoneinfo import ZoneInfo
import time
from .public_feed import public_feed
from .daily_calibration import COUNTS, SHOTS, complete
from .rankings import REQUIRED

ZONE = ZoneInfo('America/Los_Angeles')
_LOG_CACHE = {}

def load_logs(ids, season, fallback=None):
    logs = {}
    for pid in ids:
        key = (pid, season)
        cached = _LOG_CACHE.get(key)
        if cached and cached[0] > time.time():
            logs[pid] = cached[1] if cached[1] is not None else (fallback or {}).get(pid)
            continue
        try:
            response = public_feed.get(f'https://site.web.api.espn.com/apis/common/v3/sports/basketball/nba/athletes/{pid}/gamelog', params={'season': season}, timeout=10)
            value = normalize_games(response.json(), season)
        except Exception:
            logs[pid] = (fallback or {}).get(pid)
            _LOG_CACHE[key] = (time.time() + 900, None)
            # Stop this batch and defer all unknown histories, never score them as zero.
            for remaining in ids:
                if remaining not in logs and remaining in (fallback or {}):
                    logs[remaining] = fallback[remaining]
            break
        _LOG_CACHE[key] = (time.time() + 21600, value)
        logs[pid] = value
    if len(_LOG_CACHE) > 2000:
        _LOG_CACHE.clear()
    return logs

DDL = '''CREATE TABLE IF NOT EXISTS battle_performance (
 scope TEXT NOT NULL, entry_id TEXT NOT NULL, week_end TEXT NOT NULL,
 delta DOUBLE PRECISION NOT NULL, target DOUBLE PRECISION NOT NULL,
 evidence TEXT NOT NULL, created_at TEXT NOT NULL,
 PRIMARY KEY(scope,entry_id,week_end)
);'''


def instant(value):
    result = datetime.fromisoformat(value.replace('Z', '+00:00'))
    if result.tzinfo is None: raise ValueError('Missing timezone')
    return result


def normalize_games(payload, season):
    # An error/empty response is not evidence that an injured player scored zero.
    filters = {item['name']: item['value'] for item in payload['filters']}
    if filters.get('season') != str(season): raise ValueError('Wrong season')
    names, events, types = payload['names'], payload['events'], payload['seasonTypes']
    if not isinstance(events, dict) or not isinstance(types, list) or not names: raise ValueError('Incomplete log')
    games = {}
    for kind in types:
        if 'regular season' not in kind['displayName'].lower(): continue
        for category in kind['categories']:
            if category['type'] != 'event': continue
            for row in category.get('events', []):
                event = events[row['eventId']]
                if event['id'] != row['eventId']: raise ValueError('Wrong event')
                if event['gameResult'] not in ('W', 'L', 'T'): continue
                values = dict(zip(names, row['stats'], strict=True))
                stats = {cat: float(values['totalRebounds' if key == 'rebounds' else key]) for key, cat in COUNTS.items()}
                for key, (made, attempts) in SHOTS.items():
                    stats[made], stats[attempts] = map(float, values[key].split('-'))
                if not complete(stats) or stats['3PM'] > stats['3PA']: raise ValueError('Incomplete stats')
                started = instant(event['gameDate'])
                if not season - 1 <= started.year <= season: raise ValueError('Wrong date')
                games[event['id']] = {'id': event['id'], 'startsAt': started.isoformat(), 'stats': stats}
    return sorted(games.values(), key=lambda game: game['startsAt'])


def review_ends(completed_at, now):
    """Monday-Sunday Pacific weeks, finalized no earlier than Monday noon."""
    start = instant(completed_at).astimezone(ZONE).date()
    end = start + timedelta(days=6-start.weekday())
    while datetime.combine(end + timedelta(days=1), datetime.min.time(), ZONE) + timedelta(hours=12) <= now:
        yield end.isoformat()
        end += timedelta(days=7)


def evaluate(trade, team_id, logs, week_end):
    start = instant(trade['completedAt'])
    end = datetime.combine(datetime.fromisoformat(week_end).date() + timedelta(days=1), datetime.min.time(), ZONE)
    received = {m['playerId'] for m in trade['moves'] if m['toTeamId'] == team_id}
    sent = {m['playerId'] for m in trade['moves'] if m['fromTeamId'] == team_id}
    def package(ids):
        games = [dict(g, playerId=pid) for pid in sorted(ids) for g in logs[pid] if start < instant(g['startsAt']) < end]
        stats = {key: sum(g['stats'][key] for g in games) for key in REQUIRED}
        vector = {key: stats[key] for key in ('PTS','REB','AST','STL','BLK','3PM')}
        vector.update({'FG%': stats['FGM'] - .47*stats['FGA'], 'FT%': stats['FTM'] - .78*stats['FTA'], 'TO': -stats['TO']})
        return games, stats, vector
    incoming, out = package(received), package(sent)
    edge = sum(0 if math.isclose(incoming[2][c], out[2][c], abs_tol=1e-8) else 1 if incoming[2][c] > out[2][c] else -1 for c in incoming[2])
    weight = min(1, max(0, (end - start).total_seconds()/86400/14))
    target = round(64 * edge / 9 * weight, 3)
    evidence = {'version': 'package-9cat-v1', 'received': incoming[1], 'sent': out[1], 'edge': edge,
                'games': incoming[0] + out[0], 'completedAt': trade['completedAt']}
    return target, evidence


def apply_review(conn, scope, trade, logs, end, now):
    """All sides commit together; same advisory lock as manual vote writes."""
    with conn.transaction():
        conn.execute('SELECT pg_advisory_xact_lock(hashtext(%s))', (scope,))
        for team in sorted({m[k] for m in trade['moves'] for k in ('fromTeamId','toTeamId')}):
            entry = f"{trade['id']}:{team}"
            if conn.execute('SELECT 1 FROM battle_performance WHERE scope=%s AND entry_id=%s AND week_end=%s', (scope,entry,end)).fetchone(): continue
            previous = conn.execute('SELECT COALESCE(sum(delta),0) FROM battle_performance WHERE scope=%s AND entry_id=%s', (scope,entry)).fetchone()[0]
            target, evidence = evaluate(trade, team, logs, end)
            # No fresh games means no new reward, even when approaching the cap.
            week_start = datetime.fromisoformat(end).date() - timedelta(days=6)
            fresh = any(instant(g['startsAt']).astimezone(ZONE).date() >= week_start for g in evidence['games'])
            delta = round(max(-16, min(16, target-previous)), 3) if fresh else 0
            conn.execute('INSERT INTO battle_ratings(scope,mode,entry_id) VALUES(%s,\'best\',%s) ON CONFLICT DO NOTHING', (scope,entry))
            conn.execute("UPDATE battle_ratings SET rating=rating+%s WHERE scope=%s AND mode='best' AND entry_id=%s", (delta,scope,entry))
            conn.execute('INSERT INTO battle_performance VALUES(%s,%s,%s,%s,%s,%s,%s)', (scope,entry,end,delta,target,json.dumps(evidence),now.isoformat()))


def update_performance(conn, snapshot, now=None, fetch_logs=None):
    if snapshot['mode'] != 'live' or snapshot.get('tradeSyncError'): return
    now = now or datetime.now(timezone.utc)
    scope = f"live:{snapshot['league']['id']}:{snapshot['league']['season']}"
    conn.execute(DDL)
    done = set(conn.execute('SELECT entry_id,week_end FROM battle_performance WHERE scope=%s', (scope,)).fetchall())
    pending = [(trade,end) for trade in snapshot.get('trades', []) for end in review_ends(trade['completedAt'],now)
               if any((f"{trade['id']}:{m[k]}",end) not in done for m in trade['moves'] for k in ('fromTeamId','toTeamId'))]
    if not pending: return
    ids = sorted({m['playerId'] for trade,_ in pending for m in trade['moves']})
    season = snapshot['league']['season']
    if fetch_logs:
        logs = {}
        for pid in ids:
            try: logs[pid] = fetch_logs(pid, season)
            except Exception: logs[pid] = None
    else:
        from .public_history import load_archive, archive_logs
        logs = load_logs(ids, season, archive_logs(snapshot, load_archive(conn, snapshot, now)))
    # Each trade can progress independently; unavailable logs never mean zeros.
    for trade,end in sorted(pending,key=lambda item:(item[1],item[0]['id'])):
        if any(logs.get(m['playerId']) is None for m in trade['moves']):
            print('Trade performance review deferred: game history unavailable.',file=sys.stderr)
            continue
        apply_review(conn,scope,trade,logs,end,now)
