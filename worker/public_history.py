"""Read the shared, validated NBA history archive without spending provider quota.

The web provider warms a bulk season archive under the same API-NBA budget as
scores. Missing/incomplete archives defer analytics; they never imply zeros.
"""
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo
from .daily_calibration import calibrate, complete

ZONE = ZoneInfo('America/Los_Angeles')


def load_archive(conn, snapshot, now=None):
    if conn is None:
        return None
    season = snapshot['league']['season']
    key = f"history:{snapshot['league']['id']}:{season}"
    try:
        row = conn.execute('SELECT payload FROM public_nba_resources WHERE key=%s', (key,)).fetchone()
        archive = row[0] if row else None
        if not archive or archive.get('version') != 1 or archive.get('season') != season:
            return None
        fetched = datetime.fromisoformat(archive['fetchedAt'].replace('Z', '+00:00'))
        now = now or datetime.now(timezone.utc)
        if fetched.tzinfo is None or not timedelta(0) <= now - fetched < timedelta(days=1):
            return None
        if not isinstance(archive['games'], list):
            return None
        return archive
    except Exception:
        return None


def archive_calibration(snapshot, archive):
    if not archive:
        return None
    today = datetime.fromisoformat(snapshot['syncedAt']).astimezone(ZONE).date()
    end, start = today - timedelta(days=2), today - timedelta(days=29)
    # An old archive cannot certify a newer historical window.
    fetched = datetime.fromisoformat(archive['fetchedAt'].replace('Z', '+00:00'))
    if fetched.astimezone(ZONE).date() <= end:
        return None
    games = []
    for entry in archive['games']:
        game = entry['game']
        date = datetime.fromisoformat(game['startsAt'].replace('Z', '+00:00')).astimezone(ZONE).date()
        if not start <= date <= end:
            continue
        if not entry.get('complete') or game['state'] != 'final':
            return None
        lines = [line for line in entry['lines'] if line.get('minutes', 0) >= 10]
        if any(not complete(line['stats']) for line in lines):
            return None
        games.append({'id': game['id'], 'date': date.isoformat(), 'lines': lines})
    result = calibrate(snapshot, games, start.isoformat(), end.isoformat())
    if result:
        result['source'] = archive['source'] + ' final NBA game statistics'
    return result


def archive_logs(snapshot, archive):
    if not archive:
        return {}
    players = {p['id']: p for p in snapshot['players']}
    logs = {}
    # Partial season feeds cannot certify a complete trade review. All final
    # games must reconcile before missing player appearances can mean no game.
    if any(not entry.get('complete') for entry in archive['games']):
        return {}
    for entry in archive['games']:
        game = entry['game']
        for line in entry['lines']:
            pid = line['playerId']
            if pid not in players or not complete(line['stats']):
                continue
            logs.setdefault(pid, []).append({'id': game['id'], 'startsAt': game['startsAt'], 'stats': line['stats']})
    # Match independently imported participation counts. Missing rows never
    # become zero production, including rookies/ambiguous cross-provider names.
    return {pid: sorted(games, key=lambda g: g['startsAt']) for pid, games in logs.items()
            if len(games) >= players[pid]['gamesPlayed']}
