# Public NBA fallback

Implemented December 4, 2026. This describes the new code, not proof of hosted provider availability. The older ESPN-first follow-up in HANDOFF.md is superseded by this implementation once released.

## Routing

Public schedules, Today/recap, Tomorrow, box scores and MCP try ESPN, then NBA.com's free CDN, then API-NBA when `API_SPORTS_KEY` and `DATABASE_URL` are available. The old `NBA_PROVIDER=api-nba` selection no longer makes API-NBA the primary source. A valid empty ESPN day is authoritative; errors and stale results allow fallback. Original fetch timestamps and stale markers survive failures.

NBA.com can supply starting lineups, explicit on-court flags, shot locations and play-by-play. Missing details in a usable ESPN box trigger an NBA.com attempt; API-NBA is not queried merely to enrich details it does not provide. Live on-court badges require exactly five explicit flags. Missing locations remain unplotted. Providers can deny access independently; there is no guarantee of full coverage when all appropriate sources fail.

Game IDs are namespaced (`nba-…`, `apinba-…`, native ESPN IDs). Cross-provider matching requires one fixture with the same home/away teams and Pacific date. A shared PostgreSQL registry preserves the mapping across web processes and restarts. Responses retain the caller's game/team IDs, including shot and play-by-play references. Player IDs are never interchanged between providers: live boxes match a unique full name and NBA team, and unknown players keep separate identities.

## Historical features

Player profiles, observed stat ranges and MCP game logs first use ESPN. Fallback uses one bulk regular-season archive for the league/season:

1. NBA.com LeagueGameLog plus its season schedule, or
2. API-NBA season games plus season player statistics.

The web process persists this archive in `public_nba_resources` under `history:<league>:<season>`. Dashboard reads warm it after the response when calibration is unavailable or a fallback schedule is in use; player-history reads also request it. The five-minute worker reads the archive for daily calibration and trade performance reviews, without additional API-NBA requests. A cold API-NBA archive may take successive five-minute attempts because the shared request gap applies between its two requests. No visitor traffic means this web-driven warmup does not run.

The archive records actual game times and historical team membership. A unique full name can track a player across NBA trades; abbreviated names still require the adapter's conservative current-team match. Final games must reconcile player points with both team scores. Missing/invalid statistics, mismatched seasons, duplicate identities and overdue unfinished fixtures remain incomplete. Player histories must meet independently imported game counts; unavailable histories never become zero production. Calibration retains its 28-day window, two-day exclusion, 300-player-game/seven-date minimum and current reference pool. Trade reviews defer on incomplete archives.

Future NBA Cup fixtures with undetermined opponents do not invalidate the season archive. A request for a day containing those fixtures remains unavailable rather than claiming an empty schedule.

Historical fallback includes regular-season games. ESPN remains the source for postseason histories. Injury fallback uses the current authenticated fantasy-roster status and previously collected recent headlines; it explicitly lacks a detailed report or return estimate. News already has independent ESPN/RotoWire ingestion and retained headlines. Authenticated fantasy ownership, lineups, transactions, matchup results and league settings remain ESPN-only because public NBA providers cannot replace private league data.

## Limits and storage

- Existing API-NBA PostgreSQL coordination is unchanged: 90 app requests/day, a 6.1-second gap, per-key leases and shared cooldown. The two new bulk history requests share that budget; six-hour caching allows at most eight routine successful bulk requests/day, plus counted failures. Never log the key.
- NBA.com has separate per-host cooldowns, request coalescing and a bounded process cache. HTTP denial honors Retry-After (at least 15 minutes); other failures wait at least one minute. These free-provider breakers are process-local, not a cross-instance rate-limit guarantee.
- History refresh claims in PostgreSQL coalesce web instances for five minutes. Successful archives are reused for six hours and expire after 24 hours. Stale data retains its original timestamp.
- `PublicNbaStore` creates its table under a PostgreSQL advisory schema lock. Existing API-NBA cache and budget tables remain separate. Database failures do not authorize unmetered API requests.

## Validation and release

Regression tests cover provider order, verified empty schedules, persisted cross-provider identities, ambiguous fixtures, daily-line alignment, shot coordinates, source cooldown, history completeness, player team changes, calibration and trade-review deferral. The PostgreSQL suite covers shared registry/archive reads and concurrent refresh claims.

Direct NBA.com CDN probes from the development environment returned HTTP 403, including the standard library headers; the stats endpoint timed out. These findings do not establish Railway's access. Verify the exact release's CI, web and worker deployments, API-NBA bulk coverage, archive creation and the next worker import before claiming historical features are restored. Do not promise real-time API-NBA data or complete injury reports.

Provider references: [API-NBA endpoint guide](https://www.api-football.com/news/post/how-to-get-started-with-api-nba-the-complete-beginners-guide), [NBA live endpoint schemas](https://github.com/swar/nba_api/tree/master/src/nba_api/live/nba/endpoints), [NBA API endpoint guide](https://github.com/swar/nba_api/blob/master/docs/nba_api/stats/endpoint_guide.md).

## Production verification follow-up — December 4

PR #1 was merged at `629efcb` and deployed to both Railway services. The first live check found three issues that fixture tests had missed:

- The NBA season schedule includes future Cup placeholders with team ID zero. These must be set aside for historical processing while keeping their dates explicitly unresolved.
- `site.api.espn.com` returned 403 while `site.web.api.espn.com` player history returned 200. Public ESPN cooldowns now isolate hosts in both web and worker.
- The API-NBA key's free plan rejected `season=2026` (its response allowed only 2022–2024). This entitlement error now cools only the rejected query for 24 hours; it must not pause available date/game requests. Quota/authentication/general provider errors retain the shared account cooldown and all attempted calls still consume budget.

Railway probes with the application's NBA headers successfully returned the 2026–27 schedule and 7,201 LeagueGameLog rows. These provider probes are not by themselves proof of successful normalization, archive creation or worker calibration; verify the follow-up deployment before claiming recovery.
