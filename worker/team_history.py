"""Recover dated scoring lineups and reconciled player totals in bounded batches."""
from datetime import date, timedelta
from math import isfinite

from .normalize import SLOTS, normalize_matchup
from .weekly import COUNTS


def _day_totals(teams, season, scoring):
    """mRoster can contain a player's previous game. Only the exact day counts."""
    result, seen = [], set()
    for team in teams:
        ids = []
        totals = dict.fromkeys(COUNTS.values(), 0)
        for entry in team['roster']['entries']:
            slot = SLOTS[entry['lineupSlotId']]
            if slot in ('BE', 'IR'):
                continue
            player = entry['playerPoolEntry']['player']
            pid = player['id']
            if type(pid) is not int or pid <= 0 or pid in seen:
                raise ValueError('Ambiguous lineup')
            seen.add(pid)
            for split in player.get('stats', []):
                if (split.get('seasonId') != season or split.get('statSourceId') != 0
                        or split.get('statSplitTypeId') != 5 or split.get('scoringPeriodId') != scoring):
                    continue
                stats = split.get('stats')
                if not stats or stats.get('42') == 0:
                    continue
                if (stats.get('42') != 1 or pid in ids or stats['13'] > stats['14'] or stats['15'] > stats['16']
                        or any(not isfinite(stats[k]) or stats[k] < 0 for k in COUNTS)):
                    raise ValueError('Invalid game split')
                ids.append(pid)
                for key, name in COUNTS.items():
                    totals[name] += stats[key]
        if ids:
            result.append({'teamId': team['id'], 'playerIds': ids, 'stats': totals})
    return result


def _merge_week(matches, saved):
    """Carry splits forward only for the same matchup and unchanged official totals."""
    by_id = {m['id']: m for m in saved}
    for match in matches:
        old = by_id.get(match['id'])
        if not old or old['period'] != match['period'] or any(
                old[k]['teamId'] != match[k]['teamId'] for k in ('home', 'away')):
            continue
        for key in ('home', 'away'):
            side, source = match[key], old[key]
            if source.get('performanceComplete') and source['stats'] == side['stats']:
                side['performers'] = [p for p in source['performers'] if p['stats']['GP'] > 0]
                side['performanceComplete'] = True


def enrich_team_history(client, snapshot, raw, previous, limit=4):
    league = snapshot['league']
    if not previous or any(previous['league'][k] != league[k] for k in ('id', 'season')):
        previous = {}
    history = snapshot['matchupHistory']
    _merge_week(history, previous.get('matchupHistory', []))
    daily = {d['date']: d for d in previous.get('teamDays', [])}
    snapshot['teamDays'] = list(daily.values())
    schedule = snapshot.get('forecastSchedule')
    if not schedule:
        return
    today = date.fromisoformat(schedule['lineupDate'])
    opening = today - timedelta(days=league['scoringPeriod'] - 1)
    monday = opening - timedelta(days=opening.weekday())
    weeks = raw['league']['settings']['scheduleSettings']['matchupPeriods']
    periods = {week: int(period) for period, span in weeks.items() for week in span}
    game_days = {game['scoringPeriodId'] for team in raw['nbaSchedule']['settings']['proTeams']
                 for games in team.get('proGamesByScoringPeriod', {}).values() for game in games
                 if 0 < game['scoringPeriodId'] < league['scoringPeriod']}
    available = {m['period'] for m in history + snapshot['matchups']}
    missing = {m['period'] for m in history if not (m['home']['performanceComplete'] and m['away']['performanceComplete'])}
    # Prioritize one scoring day per missing week. ESPN omits weekly rosters
    # from bulk history unless scoringPeriodId falls inside that week.
    requests, backfill = [], []
    for scoring in sorted(game_days, reverse=True):
        day = opening + timedelta(days=scoring - 1)
        period = periods.get((day - monday).days // 7 + 1)
        if period not in available:
            continue
        if period in missing:
            requests.append((scoring, day.isoformat(), period, True))
            missing.remove(period)
        elif day.isoformat() not in daily:
            backfill.append((scoring, day.isoformat(), period, False))
    # Always try the latest completed slate while older weeks are backfilling.
    pending = requests + backfill
    if backfill and requests and backfill[0][0] > requests[0][0]:
        pending.insert(0, pending.pop(len(requests)))
    for scoring, day, period, weekly in pending[:limit]:
        params = [('view', 'mRoster'), ('scoringPeriodId', scoring)]
        filters = None
        if weekly:
            params.extend([('view', 'mMatchupScore'), ('view', 'mScoreboard')])
            filters = {'schedule': {'filterMatchupPeriodIds': {'value': [period]}}}
        try:
            payload = client.get(client.league, params, filters)
            if (payload.get('id'), payload.get('seasonId'), payload.get('scoringPeriodId')) != (
                    league['id'], league['season'], scoring):
                continue
            if weekly:
                saved = [normalize_matchup(m, league['season']) for m in payload['schedule']
                         if m.get('matchupPeriodId') == period and m.get('home') and m.get('away')
                         and m.get('winner') in ('HOME', 'AWAY', 'TIE')]
                _merge_week(history, saved)
            teams = payload['teams']
            if sorted(t['id'] for t in teams) != sorted(t['id'] for t in snapshot['teams']):
                continue
            totals = _day_totals(teams, league['season'], scoring)
            if totals:
                daily[day] = {'date': day, 'period': period, 'teams': totals}
        except (KeyError, TypeError, ValueError):
            continue  # Missing optional splits must never invalidate official scores.
        except Exception:
            break  # Stop the batch during upstream outages.
    if any(day not in daily for _, day, _, _ in pending):
        snapshot['teamDaysIncomplete'] = True
    snapshot['teamDays'] = sorted(daily.values(), key=lambda d: d['date'])
