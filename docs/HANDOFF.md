# Fantasy — handoff

Updated November 6, 2026 (Pacific/Honolulu). This is the starting point for a new chat; verify the working tree and live state before making changes.

## Start here

- Repository: https://github.com/andy98w/fantasy
- Local checkout: `/Users/andywu/Documents/Codex/2026-10-29/new-x20/outputs/fantasy`
- Live website: https://web-production-8d109.up.railway.app/
- Local website: http://127.0.0.1:3000
- Hosted MCP: https://web-production-8d109.up.railway.app/mcp
- League: `1834203755`, season `2027` (2026–27), name Monke, 12 teams, H2H most categories.
- Current follow-up: preserve dated forecast lineups separately from current ownership after adds, drops and trades. Use `git log -1` and exact-commit CI/deployment checks for release state.
- Previous application release: `006a4de5122e834e472dbd69d43713de6b4ea7ec` — bounded team Power /9.
- That previous application commit passed all four CI jobs and deployed successfully. GitHub Actions run: `41746722680`; Railway GitHub deployment: `7534356861`.
- Application working tree was clean before writing this handoff. No unfinished application changes remain.

Read `AGENTS.md` first. It requires reading the relevant bundled Next.js documentation under `node_modules/next/dist/docs/` before code changes. Do not assume familiar Next.js APIs match this installed version.

Some README and deployment-guide paragraphs predate the live release: references to six navigation tabs, Trades → History, Matchup MVP, Rivalries, and “not yet deployed” are stale. Prefer this handoff and current implementation for those details; setup and operational sections are still useful.

## Copy restraint

November 8: removed the daily Shitters “How this list works” disclosure and its qualifying-game / historical-cutoff text at the user’s request. Ranking logic, calibration and missing-data messages remain unchanged.

Removed the always-visible Team power explanation (methodology remains in How power works), redundant dropdown menu titles, Forecast assumptions subtitle and per-team Projected labels. The default forecast explanation lives in the expandable methodology; conditional-return mode still shows a short reminder that returns are assumed. MCP access copy is shorter. Keep dates, units, missing/stale-data warnings and meaningful scenario limitations.

## Scrollbar presentation

Native scrollbars are hidden globally with `scrollbar-width: none` and a WebKit scrollbar fallback. Scroll containers retain their existing overflow and keyboard behavior, including tables, menus, dialogs and the document. Dropdown scroll arrows remain usable controls.

## Shared supporting-detail presentation

The shared `components/ui/disclosure.tsx` / `disclosure.css` now styles all explanatory disclosures: power help, daily performer methodology, forecast roster exclusions, player outlooks, trade valuation/edges/production, stat corrections and MCP help. Native keyboard behavior remains intact. Structured matchup and battle summaries retain their purpose-built layouts and visible focus states. Power/valuation/daily explanations use short titled groups; correction totals and trade availability use aligned facts instead of long lists in prose.

All `Select` menus share a compact field-name header, selected-row accent and visible keyboard/open states. Shared panel notes, footnotes and history warnings have consistent spacing and muted framing. No scoring or forecasting calculations changed. Local browser checks covered 390px mobile layout, long/grouped dropdowns, keyboard last-option selection, and nested trade outlook tables. Typecheck, build, 159 tests and standalone smoke passed. The existing correction provenance test now checks the FG value in its labeled fact row.

## Latest forecast presentation update

Forecast assumptions now contains matching teal/pink team panels, compact status rows, exclusions grouped by player and reason with deduplicated dates, and aligned playable-game lists. Player outlook inputs and methodology remain expandable. Missing stats, IR activation space, hypothetical exclusions and projection issues are preserved; projection calculations are unchanged. Implementation: `components/league/forecast-details.tsx` and scoped `forecast.css` styles.

Validated with typecheck, production build, 159 tests and standalone smoke. Browser checks covered desktop and 390px mobile, nested disclosures, conditional availability and required IR roster space. Local visual checks used a disposable schedule fixture under the chat's `work/` directory; it is not production data or committed. Verify the exact release commit's CI and Railway deployment before claiming it is live.

## Product and user preferences

Fantasy is a public, shared, read-only interface over the league's ESPN data. ESPN remains the source of truth for roster operations. Everyone sees the same dashboard; there is no personalized “my roster” or website sign-in.

- Pixel/video-game theme, restrained copy, useful data. Name is **Fantasy**, not Ninecat.
- Keep numeric data and team/player names legible: avoid pixel glyphs that make 5/S/Z ambiguous. Existing typography separates decorative headings from data.
- Reuse shared components; especially dropdowns, tabs, tables, avatars, copy controls, and stat previews.
- Avoid redundant explanatory paragraphs, counts, buttons, and repeated scoring disclaimers. Put useful methodology in expandable explanations. Preserve actual missing-data/staleness indicators.
- League front page is for frequently updated information. News and Today's games on the right, matchups and daily performers on the left. Cumulative results belong in Records.
- Matchups use full boxes clashing horizontally, with lightning between teal/pink sides. Winning sides occupy more space. Detailed categories are full-width rows stacked vertically: left value, centered category, right value. Respect reduced motion.
- Tables should support sorting and relevant search/filter controls.
- ESPN operations stay read-only. Anonymous battle voting and auction listings write only to this app's database. Repeat votes are intentionally allowed; do not add login or unique-voter enforcement without a new request.
- Prior sessions authorized pushing changes to main and deploying through Railway. Do not claim a change is live before checking deployment.

## Current navigation and features

| Tab | Current behavior |
| --- | --- |
| League | Current fantasy matchups; daily performers; roster news; Today games and available players. Matchup player tables have a Week / Today toggle: Week uses credited lineup totals; Today uses current-roster NBA box scores (including bench/IR), only Pacific-date games, minutes and game status/clock. Missing stats stay blank; before the first actual NBA start today, show the previous played slate from performerDay, labeled Yesterday/date or Last game day. Switch globally at the first started game, even if neither fantasy team has a player in it. In progress means the NBA game is live, not on-court presence; stale feeds say Last seen live. Clicking games opens NBA box scores. Clicking players opens profiles/game history. |
| Teams | Team power, sortable category heatmap, rosters and news. IR contributes to full-roster power; availability affects production forecasts separately. No “Rated players” column. |
| Players | Search/filter/sort player stats, power and seven-day risers/fallers when comparable history exists. Player and team roster tables always show a sortable Status column beside the player name, independent of fantasy-team ownership. Weekly matchup players and NBA box scores also show sortable Current status columns from the latest snapshot (Unknown when absent), separate from historical DNP/participation; trade player lists show current-status badges. |
| Trades | Calculator, Battles (default), Auction House. History was replaced; completed transactions are in Records → Ledger. |
| Forecast | Next-week/rest-of-week schedule-aware projections and What if (weekly all-play replay, not a forecast). |
| Records | Matchups default: week selector, all imported matchups/results, expandable category totals, scheduled future pairings. Also standings, current-week awards and transaction ledger. Head-to-head was removed; all-play comparisons remain in Forecast → What if. |
| MCP | ChatGPT / Claude / Other setup instructions; hosted URL; fantasy-team selector and copyable starter prompt. |

Daily performer tabs: Top performers, Shitters, Surprises, Letdowns; up to six cards ranked #1–#6. Top/worst measure actual daily contribution; surprises/letdowns compare against the season per-game baseline. Negative lists require a final game and at least 10 minutes. Before today's first actual tip-off, retain the latest played day's performers and show its date. Today sidebar remains on today's schedule. Do not fabricate rows when fewer players qualify.

Matchup player tables default to the daily view (Today, or Yesterday/Last game day before today starts). During a recap, lineup groups and bench/IR labels explicitly refer to current slots, not historical scoring eligibility. Today tables group current roster slots into Active lineup, Bench / IR (not in scoring lineup), and unknown slots when needed. Sorting stays within each group; bench/IR NBA stats remain visible for reference. Injury status does not determine lineup membership. Week stays ungrouped because a currently benched player can have earned counting stats earlier in the week.

Matchup player tables use actual credited weekly stats and support team filtering/category sorting. Missing weekly data remains missing, not season averages substituted as weekly totals.

## Architecture and file map

Next.js / React / TypeScript frontend and server routes; Python ingestion; PostgreSQL in production. Node 22+, Python 3.13 used by CI/containers. Dependencies are locked; use the existing package/uv lockfiles.

| Area | Main files |
| --- | --- |
| Dashboard state / hash navigation | `components/dashboard.tsx`, `components/league/navigation.tsx` |
| Shared UI | `components/ui/`, including `primitives.tsx`, `select.tsx`, `copy-field.tsx`; `app/globals.css` |
| Public data contract | `lib/schema.ts` |
| Ratings / trades / records | `lib/analysis.ts`, `lib/forecast.ts`, `lib/season.ts`, `lib/daily.ts` |
| Durable Week 1 corrections | `lib/result-corrections.ts` |
| Live refresh | `components/auto-refresh.tsx`, `worker/live.py`, `lib/live-scores.ts` |
| NBA scores / box scores / player games | `lib/nba.ts`, `lib/game-boxscore.ts`, `lib/player-games.ts` and related loaders/routes |
| ESPN ingestion | `worker/espn.py`, `worker/sync.py`, `worker/normalize.py`, `worker/rankings.py` |
| Trade and activity import | `worker/trades.py`, `worker/activity.py` |
| Anonymous features | `lib/trade-battles.ts`, `lib/auction.ts`, their stores and API routes |
| MCP | `lib/mcp/server.ts`, `http.ts`, `queries.ts`, `history-store.ts`, `power-history.ts`, `scoreboard-loader.ts` |
| MCP onboarding | `components/league/mcp-connect.tsx`, `mcp-connect.css`, `components/ui/copy-field.tsx` |
| Database / deployment | `db/schema.sql`, `Dockerfile`, `worker/Dockerfile`, `.github/workflows/checks.yml` |
| Reference docs | `docs/CONNECT_ESPN.md`, `docs/DEPLOYMENT.md`, `docs/METHODOLOGY.md`, `docs/MCP.md` |

## Refresh and reliability

- Hosted `sync` runs `.venv/bin/python -m worker.live` continuously; no Railway cron.
- Full league/roster/power/news/history imports run five minutes after the previous full import attempt finishes.
- Lightweight fantasy matchup refresh runs approximately every 30 seconds while NBA games are active, with a five-hour post-tip grace period for corrections. Activity checks run approximately every minute.
- Browser refresh is every 15 seconds and on visibility/reconnect. Public NBA scoreboard/box-score caching adapts to game activity (see December 2 adaptive polling entry). This is polling and upstream latency still applies, not guaranteed instant push.
- Lightweight scores use `league_live_scores`, a replaceable row per league/season. Web only accepts a newer, complete overlay with matching period/matchups.
- Failed imports retain the last good snapshot. Optional history/activity failures preserve prior same-league/season data and expose failure metadata. Never silently fall back to fictional demo data in production.
- Readiness: `/api/ready`; liveness: `/api/health`. Web must have a matching live snapshot and working persistent vote storage.
- Worker GET requests use bounded retries/timeouts and pagination/coverage validation. Database advisory locks coordinate full and lightweight imports.
- Full snapshots and sync status are written transactionally. Vote retries have request-ID deduplication and concurrent updates are serialized. Auction listings also persist in production.

## Ratings: preserve these distinctions

- Player power: season per-game nine-category z-scores, shooting impact weighted by attempts, turnovers inverted. Minimum stats coverage/games applies; unknown values stay unknown.
- Team power: 0–9 average category leads against other rated league rosters; each lead=1, tie=0.5, loss=0. Full roster includes IR and bench. Trade fit applies independent category weights to these edges and normalizes to 0–9. See league-categories-v1 below.
- Heatmaps show raw category z-totals, separate from bounded team Power. Positive TO category strength is good (fewer turnovers); raw turnover stats still mean lower is better.
- Unrated rostered players contribute reference-average zero to the estimate, with provisional/coverage metadata retained. Fully unrated rosters stay unranked. Zero assumed value does not mean zero production.
- Forecasts use balanced outlooks, actual schedule, legal lineup slots and explicit conservative/if_available scenarios. Conservative excludes all non-ACTIVE statuses and IR. If available assumes uncertain players play and OUT/suspended/IR return after today; activation requires non-IR roster capacity. Scenarios are not return-date predictions. They are estimates, not win probabilities. Trade simulations do not execute trades or prove ESPN roster legality.
- Community trade MMR is separate from player/team power. Elo starts at 1000, K=32; a battle compares team-sides of different trades. Under-voted entries are prioritized. Repeat votes are permitted. Vote counts count appearances, not unique people.
- Shared standing ranks reflect equal win percentage; ESPN seeds can differ. Missing history must not be filled with invented category results.

## Week 1 results must survive

`lib/result-corrections.ts` overlays six user-confirmed Week 1 outcomes for this exact league/season. It adjusts only the difference from imported finalized results to prevent double counting after ESPN recovery. Never remove or replace this with transient local data. Unknown category totals/player performances remain missing.

| Team ID | Team / user | Confirmed Week 1 outcome |
| --- | --- | --- |
| 8 | Broke Young Boys / Lawrence | Beat p / Peter (6) |
| 9 | Tennesee Town Sahurs / Derek | Beat Yuf / Yufei (10) |
| 7 | sheeeeshhhh / Yifei | Beat White Boy Wednesday / Evan (5) |
| 1 | ZZZZZ… / Arthur | Beat thehungdynasty / Nathan (11) |
| 4 | CreepyZebra / Shunchao | Beat Lucas's Loud Team / Lucas (12) |
| 3 | Kirk's Mercs / Andy | Beat Brunson’s deadly daddies / Raymond (2) |

Team names can change. Resolve current IDs from the snapshot or MCP; do not infer them from position in a table.

## Week 2 missing Monday totals

User supplied Broke Young Boys (team 8) missing Monday, October 26 totals after the league reset. `lib/result-corrections.ts` adds **10/25 FG, 4/4 FT, 1 3PM, 15 REB, 3 AST, 3 STL, 1 BLK, 7 TO, 25 PTS** only to Week 2 matchup 7 (team 8 home vs team 7 away), for live league 1834203755 / season 2027. The overlay runs after the live-score merge, covers both current and historical matchups, recomputes shooting percentages/category scores, and adjusts completed standings only by the result difference. `statCorrections` provenance survives schema parsing and prevents repeat application. Original imports and player stats stay intact; player attribution is incomplete because only team totals were supplied. Missing base totals stay unknown. If ESPN later restores Monday upstream, verify that recovery and retire this additive correction; cumulative totals cannot detect it automatically.

## Latest trade investigation — important open finding

User reported that Trae Young for Jalen Brunson was missing. Direct ESPN reads confirmed the following **as of November 1 investigation** (recheck; this is time-sensitive):

- Trae: player `4277905`, still on Kirk's Mercs (`3`).
- Brunson: player `3934672`, still on Broke Young Boys (`8`).
- ESPN showed a `TRADE_ACCEPT` at **October 31, 2026, 1:50:06 PM PDT**; the related proposal remained pending and roster transfers had not occurred.
- The four assets in that accepted proposal were `4277905`, `3934672`, `5106060`, `5144091`; do not assume the full deal was one-for-one.
- Communication message `224` matched acceptance; `230` matched proposal; completed transfers use `244`. Do not casually import 224/230 as completed trades. `worker/tests/test_activity.py` already excludes them.
- Website and fresh direct completed-trade fetch both returned six completed trades, latest October 29. The importer was not simply stale.
- Inspect `mTransactions2` with the correct `scoringPeriodId` (12 for this event) and a `transactions.filterType` filter. Default current-period reads may omit the event; accepted rows can have empty items, while the related proposal contains the legs.
- Completed trade/activity import is intentionally limited to processed transactions. The user was told the trade should appear after processing and the next sync.
- A separate Pending section was suggested, **not implemented or approved yet**. No code was changed during this investigation.

If reopened, re-read ESPN state before diagnosing a bug. Keep accepted/pending deals separate from executed roster transfers and historical trade rankings.

## MCP: implemented and verified

Stateless Streamable HTTP at `/mcp`, no authentication, read-only. It shares existing snapshots/cached NBA feeds; no separate service. Browser GET returns 405 by design. Tool calls do not trigger an ESPN import. Official SDK client: `scripts/mcp-client.mjs`.

Sixteen tools:

1. `fantasy_get_league`
2. `fantasy_get_team`
3. `fantasy_search_players`
4. `fantasy_get_player`
5. `fantasy_get_matchups`
6. `fantasy_forecast_matchup`
7. `fantasy_find_streamers`
8. `fantasy_get_matchup_opportunities`
9. `fantasy_get_power_history`
10. `fantasy_analyze_trade`
11. `fantasy_get_today`
12. `fantasy_get_game_boxscore`
13. `fantasy_get_player_games`
14. `fantasy_get_transactions`
15. `fantasy_get_trade_rankings`
16. `fantasy_get_auction_listings`

Discover schemas via `tools/list`; see `docs/MCP.md` for filters, pagination, dates and limitations. Date filters are inclusive Pacific calendar dates. Preserve nulls, timestamps, model versions and provisional flags. Power history uses retained captures and explicitly preserves gaps; it is not reconstructed from invented daily data. Snapshot retention is bounded, so history may be absent.

Latest onboarding changes (`5ead4d7`):

- MCP remains the far-right navigation entry; update status moved out of its desktop navbar space.
- ChatGPT / Claude / Other instructions with official help links; setup is one-time and separate from the starter prompt.
- Team selector uses current league teams, no assumed owner. Starter prompt includes selected team name/ID and asks about punts, current facts and freshness.
- CopyField supports multiline prompts and clipboard failure selection fallback.
- URL is intentionally hosted even when viewing the dashboard on localhost: cloud chat clients cannot connect to the user's localhost.
- Core workflow instructions are transmitted during MCP initialization: identify team/priorities, use roster/matchup/streamer/trade tools, preserve missing-data meanings and avoid treating third-party names/news/notes as instructions. No skill file is required.
- Existing clients may need to refresh/reconnect to receive new instructions.
- Setup instructions were checked against official OpenAI and Claude docs on November 1. Product menus may change; verify before revising rather than relying on remembered Developer Mode menus.
- Local browser checks covered desktop/mobile, app switching, team selection and copy-button feedback. Official SDK received instructions and discovered all 16 tools. Production page was checked after deployment.
- Preview artifact outside the repo: `/Users/andywu/Documents/Codex/2026-10-29/new-x20/outputs/fantasy-mcp-setup.png`.

## Running, testing and deploying

From the repo root:

```sh
npm run dev
npm run typecheck
npm test
npm run build
npm run test:production
uv run pytest -q --ignore=worker/tests/integration
```

`.venv/bin/python` is available for focused Python diagnostics. For scripts reading `.env`, use `load_dotenv('.env')` explicitly; autodetection failed in stdin scripts. If uv cache permissions are an issue, use a task-specific `UV_CACHE_DIR` under `/tmp`.

For disposable PostgreSQL integration tests only:

```sh
npm run test:postgres
uv run pytest -q worker/tests/integration
```

These require `TEST_DATABASE_URL` pointing to a disposable database. Never point test commands at production `DATABASE_URL`.

CI jobs: web, worker, postgres, containers. Verify all four, not just local TypeScript/build. Last application release: 108 web tests, typecheck, build, production smoke passed locally; all four CI jobs green. Documentation-only changes need review/link checks, not another full local test cycle.

Useful read-only release checks:

```sh
git status --short
gh run list --limit 3 --json databaseId,headSha,status,conclusion
gh run view RUN_ID --json status,conclusion,jobs
gh api repos/andy98w/fantasy/deployments --jq '.[0] | {id,sha}'
gh api repos/andy98w/fantasy/deployments/DEPLOYMENT_ID/statuses --jq '.[0] | {state,description}'
```

Push to main triggers CI and Railway. GitHub CLI is authenticated. Avoid repeated polling; do independent work while builds run, then check the exact commit's statuses. A deployment starting is not proof of success. Verify the hosted UI/API after success.

Railway has web, sync and Postgres services. Web uses root `Dockerfile`; sync uses `worker/Dockerfile`, root directory `/`, no cron, image CMD, Always restart. Set explicit Dockerfile selection in Railway. Match public target port to the actual `PORT` in deploy logs (previous 502 was a routing/configuration issue). Do not provision duplicate infrastructure.

## Secrets and operational boundaries

- `.env` is ignored and contains private ESPN cookies. Never print, commit, paste into chat or expose it in screenshots/logs.
- `ESPN_S2` and `ESPN_SWID` belong on sync only, never web/browser/MCP clients. Web startup intentionally rejects ESPN cookies.
- PostgreSQL credentials stay private; don't log connection strings. Public snapshot schema strips private raw data.
- Preserve ignored local snapshots and SQLite databases. Local files are not automatically deployed/migrated into hosted Postgres.
- Back up persistent votes/listings/database history before destructive storage changes. No destructive change is authorized by this handoff.
- Do not add ESPN mutation calls, login requirements, fake data, or speculative historical results.

## Injury-handling follow-up validation

Local validation: 114 web tests, 69 worker tests, typecheck, production build and standalone smoke passed. Browser checks covered forecast scenario switching, IR trade value, separate production tables, and desktop/mobile layout. Team power history recomputes full-roster values on retained historical captures and identifies the revised team formula. Forecasts report per-player assumptions, per-date exclusions, availability freshness and required activation slots; incomplete scenarios expose no partial production totals.

## Next chat

The November 1 follow-up changes full-roster power to include IR, adds forecast availability scenarios and separate next-week trade production, and filters unavailable streamers by default. MCP and UI share the rules. Verify this change’s Git/CI/deployment state before claiming it is live. If they revisit trades, start with the pending/completed distinction above and current upstream evidence.

## November 2 forecast and daily-performer update

Zero-game forecasts use labeled immediately previous-season actuals from `player.previousSeason`; these never change actual stats or power. Missing baselines name the players. Numeric ESPN slot 13 is correctly excluded from non-IR capacity; the Forecast UI and MCP support explicit hypothetical roster exclusions to make room for returns, preserving today's locks.

`worker/daily_calibration.py` builds a rolling historical 10th-percentile cutoff (28 days ending today minus 2, regular-season final games, 10+ minutes, current reference-pool players, minimum 300 samples/seven dates). Raw game samples are bounded in `data/daily-calibration-cache.json`, not duplicated in database snapshots or sent to clients. Snapshot `dailyCalibration` contains only derived metadata. Missing calibration hides only Shitters, never fabricates a threshold. UI and MCP expose scoring reasons; Letdowns remains personal-baseline-relative. See METHODOLOGY for cutoff details. Verify this commit's CI and deployed worker import before claiming these changes are live.

## Player injury / return outlook

Clicking a player opens a profile with an injury / return outlook above the stats. `lib/player-injury.ts` reads ESPN's public NBA injury feed on demand through `/api/players/[id]/injury?season=2027`; the shared feed cache refreshes after five minutes and coalesces requests. Player identity comes from canonical ESPN athlete links, not injury IDs. Shows a compact status/body-part line, estimated return, short report and dated source link. The source report preserves reevaluation wording without added explanatory paragraphs; dates in the past are labeled as past estimates. Unknown dates stay unknown, failed requests offer Retry, and saved data is flagged and expires after 24 hours. Current-season feed only; no demo fetches. This display does not alter forecast availability or roster status.


## November 3 balanced outlook

`lib/outlook.ts` adds balanced-v1, leaving actual stats/results and observed Power untouched. Trades default to Balanced outlook, with Season so far as a comparison. Forecasts use the same estimate. Current/prior/estimated stats and weights are collapsed under Outlook inputs. MCP 1.3.0 adds per-player outlooks, independent left/right trade preferences and observed comparisons. No-history/rookie players stay current-only and explicitly flagged; injured-player availability scenarios are unchanged.

Historical tuning selected counting-rate prior caps of 10 games (20 steals/blocks), current minutes with no shrinkage, 400 FG and 250 FT prior-attempt caps. All are capped by actual historical coverage. Evaluation: 30 training / 13 held-out veterans, 2024–25 prior and 2025–26 target logs, next-ten-game averages at 1/3/5/10/15/25 games. Limited evidence with selection bias; do not claim calibrated probabilities or reliable injury-return/rookie predictions. Read `docs/OUTLOOK_VALIDATION.md`, `docs/outlook-validation.json` and `scripts/backtest-outlook.ts`. Verify exact-commit CI and Railway before reporting release state.


## November 3 bounded team Power

`leagueRating` (`lib/analysis.ts`) replaces the unbounded taper in team rankings, profiles, trade fit and MCP. Power /9 is the average number of raw roster category strengths leading other rated teams; ties count half. More extreme margins have no further influence after all peers are passed. Raw columns remain unchanged. Trade fit uses the same rule on balanced or observed inputs with each side's own normalized weights, updating both traded rosters together. MCP 1.4.0 exposes `categoryEdges`, opponent comparisons/coverage and `fitModel` (`league-categories-v1`). Missing coverage propagates provisional flags; no rated peers means no score. History recomputes each saved league with its own historical opponents, never today's roster.

This is a descriptive all-play comparison of roster strengths, not actual weekly wins or a calibrated probability. Small changes near peer boundaries can change the score; raw values remain available. The previous outlook calibration is unrelated to validation of this aggregation. Legacy taper helpers remain only for offline comparison. Use exact-commit CI/deployment verification for release status.


## November 5 player comparison pins

Players has a pin toggle beside every name, supports multiple pins, and a Clear pins control. Pinned rows stay above search results even when excluded by search, position or availability filters; each player appears only once. Current sorting applies within pinned and unpinned groups. Pin IDs live in Dashboard React state: survive navigation between tabs and automatic data refresh, reset on a full page reload. Player stats are resolved from the latest snapshot, never copied into pin state. Other player tables are unchanged.

Validation: 159 web tests, typecheck, build and standalone smoke passed. Browser checks covered multiple pins, sorting, search/position filters, empty results, individual unpin, Clear pins, tab navigation and full-reload reset. Verify exact-commit CI and deployment before claiming release success.


## November 5 NBA team filter

Players has a separate All NBA teams dropdown (full NBA franchise names), independent of fantasy ownership/roster and position filters. Options come from all snapshot players, with NBA abbreviation aliases normalized consistently for options and matching. Clear filters resets NBA team too; pinned comparison rows remain visible across team changes. The existing roster dropdown group is explicitly labeled Fantasy teams. Browser checks covered Celtics, Knicks, combined name/position filtering, and clearing while retaining a pin. Local typecheck, 159 tests, build and standalone smoke passed.


## November 6 forecast ownership / locked lineup fix

`forecastSchedule.lineups` preserves each team’s dated mRoster entries separately from current player-pool ownership. Rest-of-week forecasts use that dated membership/slot for started games, including dropped or traded players, and current ownership for unstarted/future games. A new pickup absent from the dated lineup cannot receive already-started production. Bench/IR and locked-slot limits remain enforced. Older snapshots remain compatible; truly unknown slots name the affected player. UI and MCP share `projectTeam`; actual matchup totals are unchanged.

Live replay reproduced Broke Young Boys’ blank forecast after adding Brayden Burries and dropping Ryan Rollins: Burries had current ownership but no dated slot, while Rollins remained on today’s bench. Updated import/forecast restored the projection and counted only Burries’ future game. Tests cover pickup, dropped starter, trade without duplicate live production, final locks, pre-tip ownership, bench/IR and missing-slot handling. Local validation: 164 app tests, 77 worker tests, typecheck, build and standalone smoke passed. Both web and sync worker must deploy, and a new import must contain lineups; verify exact-commit CI/deployment and live forecast before reporting success.


## November 8 sticky Players header

The main Players table keeps its sortable column header at the viewport top while the page scrolls through its rows. `usePageTableHeader` translates the original thead within the table bounds because the horizontal overflow container prevents viewport CSS sticky positioning. The original header preserves sorting, column widths, semantics and the sticky identity column; no cloned header or extra vertical scroll area. Scroll work is animation-frame batched, resizes/filters are observed, and listeners are cleaned up on unmount. This initially applied only to Players; the shared-table update below extends it. Browser checks covered desktop scrolling, sorting while pinned, mobile horizontal alignment, viewport resizing and filtering down to one row. Typecheck, existing tests, build and production smoke passed; verify exact-commit CI and deployment for release state.


## November 8 refreshable page selections

Dashboard links now encode the selected matchup (`#matchup?id=…&week=…`) or team (`#team?id=…`). The shared route parser restores selections on initial hydration, hash changes and snapshot refresh; Back/Forward and copied links work. Plain tab links and old aliases remain supported. Expired/invalid matchup IDs or weeks fall back to League instead of silently selecting a different game. Plain `#matchup` retains the default first-game behavior. Player filters/pins and component subtabs remain session UI state. Verified reload of a non-default matchup and team, plus Back/Forward; 167 tests, typecheck, build and standalone smoke passed. Check exact-commit CI and deployment before reporting live status.


## November 8 sticky headers across tables

All dashboard tables now render through `components/ui/sticky-table.tsx`: players/rosters, matchup categories and player rows, standings/power, What if, trade rankings/impacts/outlook inputs, recent games and NBA box scores. The real sortable header stays inside its own table bounds, leaving as that table ends so subsequent headers take over. The shared hook detects vertical scrolling ancestors and accounts for explicitly marked sticky dialog title bars; horizontal wrappers, nested disclosures, resizing and cleanup remain supported. This refers to column headers; existing frozen identity columns are preserved. Browser checks verified the category-to-player table transition, player-dialog scrolling below the close bar and sorting while pinned. Typecheck, 167 tests, build and standalone smoke passed. Verify exact-commit CI and hosted UI before reporting deployment.

## November 8 current game in player profiles

Player profiles receive the shared Today scoreboard/box-score data. `playerGameHistory` keeps today's started game above the sortable/searchable historical rows, with the live clock and available stats. It renders before the historical request completes, updates through the existing dashboard polling, leaves unknown stats blank and never assigns a W/L before final. Today's final game bridges game-log lag; the completed log takes precedence once present (including corrections), with game-ID deduplication. Scheduled games and the prior performer slate are excluded. A final game without any evidence of player participation is not invented. Stale scoreboard data is labeled Last seen. Browser checks covered a live Paul George game above completed games and preservation through sorting/search. Typecheck, 171 tests, production build and standalone smoke passed. Verify exact-commit CI and Railway before claiming live release.

## November 8 navigation / auto-refresh race

Reproduced on production: open `#players`, click Forecast, then the next 15-second refresh restores both URL and content to Players. Assigning `location.hash` bypassed Next's canonical route; `router.refresh()` restored its old URL, which the dashboard then read. Dashboard navigation now uses Next-integrated `history.pushState(null, '', hash)` and prevents default anchor navigation for ordinary clicks, preserving modifier/new-tab behavior. Popstate restores dashboard selections; external native hash changes synchronize via replaceState. Skip to content focuses the main region without replacing the page route. Initial server/hydration output shows a neutral loading shell until the hash resolves, avoiding a brief incorrect League page. Auto-refresh remains enabled. Browser validation covered the original reproduction through refresh cycles, Back/Forward and selected matchup reload. Typecheck, 172 tests, production build and standalone smoke passed. Verify exact-commit CI and deployment before reporting release.


## November 9 shot charts and player Analysis

NBA box-score dialogs end with an interactive court, made/missed markers, team/player/quarter/result filters, selectable shot details and a Play/Pause game-clock slider. The new `#analysis` tab has player search/selection, latest or specific game and all-season views, official stats, FG/3PT/eFG and shooting zones. Season charts load verified game-log IDs on demand, three requests at a time, with progress and missing-game coverage; requests abort on selection changes. Single live games poll every 30 seconds while visible. Desktop and mobile use the same responsive court; no additional chart dependency.

`lib/shots.ts` normalizes ESPN summary play-by-play. It validates shooter/team identity, quarter and fractional clock, deduplicates play IDs and excludes free throws. Coordinates are feet relative to basket (25, 0), with baseline y=-5.25; missing/sentinel coordinates stay unplotted. The chart shows one normalized attacking basket, including extended court space for long attempts. Missing feeds, malformed plays and mismatched official FGA coverage remain visible instead of inventing locations.

Explicitly tagged missed heaves in the last three seconds of Q1–Q3 at 36+ feet are excluded from player percentages only when removing those attempts exactly reconciles the official player FGA. They remain visible and labeled. This handles the NBA's team-attempt heave rule while leaving other discrepancies flagged. Reference: https://api-hub.nba.com/news/nbas-heave-rule-will-allow-deep-end-of-quarter-shots-without-hurting-shooting-percentages . Charts measure available play-by-play, not fantasy lineup contributions.

`/api/games/[id]/shots?player=ID` returns only that player's shots and box-score row when requested, sharing the existing bounded, coalesced box-score loader with the game dialog endpoint via `lib/game-boxscore-data.ts`. Upstream final-game caching is five minutes, live twenty seconds, with labeled stale fallback. Season coverage is limited to available game logs/play-by-play and is loaded progressively; no fabricated historical chart or new database storage.

Validation: 177 web tests (including shot identity, malformed coordinates/clocks, overtime, weighted shooting and heave reconciliation), typecheck, production build and standalone smoke. Browser checks covered game-dialog and Analysis filters, replay/scrubbing, keyboard shot selection, all-season loading, switching players without retaining prior stats, and 390px mobile layout. Verify exact-commit CI and Railway before claiming deployment.


## November 9 Analysis layout and controls

Analysis now uses one searchable player combobox (matching names/team abbreviations, accent-insensitive multiword matching, click or arrow/Enter selection, Escape cancellation and explicit no-results state) beside the game picker and Refresh. Results do not retain a nonmatching previously selected player. The player heading and ten stats are compact above a court-first layout; quarter/result filters sit beside the chart heading. Mobile wraps controls and stats without horizontal page overflow.

Shot replay uses an explicitly styled range track/thumb, focus treatment, Play/Pause button and quarter markers. Court bounds come from the entire report instead of the visible/time-filtered subset, preventing court resizing while scrubbing. Player box-score absence is explicit rather than displaying an empty shooting chart as measured zero attempts. Validation: 177 existing tests, typecheck, production build and standalone smoke; browser checks covered direct Jalen Brunson search, keyboard/mouse selection, no results and Escape, stable court dimensions at start/end, playback, and 390px mobile layout.


## November 12 recap lineup date fix

Yesterday/last-game-day matchup rows now use the retained snapshot whose explicit `forecastSchedule.lineupDate` matches the displayed NBA slate, rather than grouping old stats by today's roster slots. The lookup is league/season scoped, bounded to the Pacific slate date and following day (ESPN can retain its previous scoring period after midnight), cached for one minute, and optional on database errors. Only the dated roster's profiles/entries are sent to the client. Dated membership also preserves traded/dropped players on their original fantasy team. Current injury status and player-profile links remain current.

Slots are only treated as known when the capture is at or after that NBA game's start. Missing/wrong-date/pre-tip captures show Lineup slot unavailable instead of falling back to today's bench or IR. NBA box-score values and earned weekly matchup totals are unchanged. Regression tests cover date/league/season isolation, traded/dropped players, bench/IR changes and unknown historical slots; PostgreSQL integration checks the actual date-bounded query across DST and next-morning captures. Local validation: 179 app tests, typecheck, production build and standalone smoke passed. Verify exact-commit CI and Railway plus the live recap before claiming deployment.


The live November 11 check found that UTC daily snapshot pruning had retained only a 23:57Z pre-tip roster. `worker/recap.py` now recovers the most recent past NBA slate using ESPN's explicit `mRoster&scoringPeriodId` response, validates league/season/period/team coverage and player identities, and embeds up to seven dated `recapRosters` in subsequent imports. Successful recovered dates are reused without repeated upstream requests; optional failures preserve prior same-league history. This survives snapshot pruning without changing retention policy or inventing historical credit. The web prefers this recovered roster, with retained snapshots as fallback, and only sends the selected date to Dashboard. A read-only live replay confirmed November 11 Brunson=G and Hartenstein=C versus BE for both on November 12. Validation: 179 app tests, 80 worker tests, production build and standalone smoke passed. Both web and worker must deploy and a fresh import must include the recovered roster before verifying active/bench groups live.


## November 14 player news spacing

Player-dialog news cards now keep 16px horizontal padding. Their previous `14px 0` override put source/headline text directly beneath the shared 3px inset gold hover/focus accent. League/team news cards already have horizontal padding. Production build (including TypeScript) and standalone smoke passed; verify exact-commit CI/deployment and the highlighted player news card on release.


## November 15 game play-by-play tab

Game dialogs now offer Box score and Play-by-play below the shared scoreboard. The new feed defaults to newest first, supports quarter/overtime filtering and oldest-first order, includes all ESPN event types (shots, free throws, turnovers, fouls, substitutions and period markers), and displays clock/team/away-home score per event. Scoring rows have a restrained teal accent. The existing box score and shot chart remain in Box score. Mobile wraps descriptions without horizontal overflow; no new nested scroll area.

`lib/play-by-play.ts` normalizes the existing game-summary payload, validates periods/clocks/team identities, preserves missing scores as unknown, deduplicates IDs and orders same-clock events by source sequence. Missing feeds and partial malformed data remain explicit. No new upstream requests: `GameBoxscore.playByPlay` shares the existing bounded loader, stale fallback and 30-second visible-dialog polling. Refresh does not reset the selected view or filters.

Validation: 182 app tests, production build with TypeScript and standalone smoke passed. Browser checks covered the real November 15 IND–PHI final (480 plays), Q1 filtering, oldest-first jump ball at 0–0, and 390px mobile layout. Verify exact-commit CI and Railway plus the live hosted tab before claiming deployment.

## November 15 live on-court badges

NBA game box scores now mark the current five with a compact teal On court badge beside the player name. ESPN's `active` flag is separate from `starter`; reserves can be on court while starters sit. Existing row order, Starters/Bench sections, sorting and injury status remain unchanged. Badges update through the existing 30-second dialog poll.

The normalizer only exposes onCourt when ESPN reports STATUS_IN_PROGRESS, every team row has an explicit active boolean, exactly five are active, and none of those five is DNP/ejected. Missing/inconsistent lineups and breaks/finals remain unknown. The dialog suppresses badges after a failed refresh or stale response. No extra requests or guessed substitution reconstruction.

Validation: 184 app tests, production build with TypeScript and standalone smoke passed. Live local Hawks–Bucks validation confirmed five badges per team, including reserves. Verify exact-commit CI, Railway and the hosted UI before claiming release.

## November 15 box-score profiles and personal fouls

NBA box-score player names and photos are one keyboard-accessible button opening the existing player profile above the game dialog. The game stays mounted; closing the profile restores the clicked button's focus and exact dialog scroll position, preserving searches, sorts and lineup filters. This also works through player profile → recent game → another player. Escape closes only the top dialog. Players absent from the fantasy snapshot still get identity, injury/news and available game history, with season ratings explicitly unavailable rather than fabricated.

Box scores and recent games now include PF (personal fouls), including team totals where provided. The daily feed carries optional PF without making it required for fantasy stats; missing fouls remain unknown and the nine-category model is unchanged. Profiles opened from today's game use that dialog's freshest box-score row while retaining final-log corrections and avoiding duplicate/current rows from historical games. Stale data stays labeled.

Validation: 186 app tests, production build with TypeScript and standalone smoke passed. Browser checks covered live OKC–SAC PF, name/photo profile buttons, nested game/player dialogs, Escape, and exact scroll/search/focus restoration (168.5px before and after). Verify exact-commit CI and hosted UI before claiming deployment.

## November 17 roster percentages, discovery and profile ownership

The importer carries ESPN `ownership.percentOwned` as optional `percentRostered` (0–100 percentage points). Missing/invalid values remain null; genuine zero is preserved. Shared player/team roster tables, daily/weekly matchup players and NBA box scores have a sortable % rostered column, using current snapshot metadata even for historical games. The compact MCP player response exposes the same field with explicit units. No new upstream request or migration is needed; both worker and web must deploy, followed by a fresh import.

Players → Sneaky picks defaults to available players, Power 50+, at most 50% rostered and the model's minimum games. Limits are adjustable; existing NBA/position/availability/search filters and pinned comparisons still apply. The sortable discovery score is Power × (1 − rostered% / 100), bounded rather than dividing by near-zero ownership. It is a heuristic, not a projection; injuries remain visible and unknown ownership never qualifies. Power and ESPN-wide ownership are separate from this league's owner/availability.

Every shared player popup now shows the full current fantasy-team name and logo under the player name, or Free agent/Waivers. Missing identities/owners are explicitly unavailable. Known ESPN roster percentage appears alongside ownership.

Validation: 191 app tests and 95 worker tests passed; production build with TypeScript and standalone smoke passed. Browser checks verified percentage sorting, thresholds, pins, profile ownership, and 390px responsive layout. Read-only live import supplied percentages for all 1,101 players. Verify exact-commit CI, Railway and fresh hosted percentage data before claiming release.

## November 17 box-score team switcher

Game details → Box score now shows one team's table at a time, with away/home abbreviation buttons beside the Box score / Play-by-play controls. Switching teams remounts the table so the previous team's search/sort cannot hide the new roster. Team selection survives feed polling, player popup open/close and switching to Play-by-play and back; opening another game starts with its away team. The shared scoreboard and full-game shot chart remain unchanged. Controls wrap on mobile.

Production build/TypeScript and standalone smoke passed. Browser checks covered NYK ↔ TOR, nested player profiles, view switching with selected-team preservation and 390px layout without page/dialog overflow. Verify exact-commit CI and Railway before claiming live release.

## Simulate exhibition beta — November 20, 2026

New `#simulate` tab, lazy-loaded separately from the dashboard. Pick ten distinct players (five per side), with keyboard-searchable replacement controls; defaults alternate the ten highest-ranked eligible players. Requires 3+ games and complete shooting/counting inputs. Games last 2, 5 or 10 minutes, with pause/play, 1×/2×/4× speed, seek, same-seed replay, new randomized game, final result and lineup editing. Live simulated box scores link to the existing player popup; play-by-play and the court callout track completed possessions. Current games freeze their inputs across upstream snapshot refreshes. Leaving the browser pauses playback. Switching app tabs or reloading resets the exhibition.

Phaser 3.90.0 is pinned and loaded only for the court. Rendering is separate from the deterministic TypeScript engine in `lib/simulation.ts`; visuals use simple movement/spacing, ball flight, team markers and labels. Reduced-motion preference disables continuous court motion and can be toggled. Rendering is cleaned up on unmount; controls/stats remain HTML. Mobile layout stacks court above lineup editing.

This is an explicitly labeled fictional exhibition, not a forecasting/power model. Season stats inform usage, passing, shooting, steals, blocks and rebounds; shooting has fixed baseline shrinkage. Three-point attempt share is estimated from 3PM because the imported player stats lack 3PA, so individual three-point accuracy is not measured. Movement/defensive positioning are heuristic. Selected players are assumed healthy regardless of current injury status. No substitutions, fatigue, foul-outs, quarters or overtime; ties stand. Existing ratings, MCP, forecasts, ESPN and database contents are unchanged.

Validation includes deterministic replay, seeking without future score leakage, accounting/geometry invariants across 100 seeds, invalid/incomplete lineups and independence from fantasy Power; browser checks cover replacement search, replay, final result, timeline and mobile overflow. Verify the release commit's CI and Railway deployment before claiming it is live.

## November 20 simulation setup and theater

Simulate now opens with two lineup cards and a prominent Watch game action. Starting moves to a separate playback screen, sized to keep the scoreboard, timeline and transport visible together. Edit teams retains the selected players and duration. Playback waits for the Phaser scene to initialize; the court is not loaded during team setup. New games remount and clean up the prior scene.

Court markers use circular ESPN headshots with teal/pink rings instead of names and numbers; missing photos fall back to initials. The ball draws above portraits. A compact clickable roster strip below the theater opens existing profiles and pauses playback. Simulation math is unchanged. Browser checks cover setup/search, start, replay, seeking, final result, retained teams and 390px playback without horizontal overflow.

### Follow-up: decisions, resolution and cleanup

Removed the Simulation rules disclosure entirely. The engine now assigns perimeter/interior spacing from passing, rebounding, position and estimated three-point share. Possessions choose among drives, pull-ups, cuts and catch-and-shoot attempts using estimated shot quality, nearest-defender spacing and passing cost. Defenders match roles and close out from their actual positions; contests/rim protection affect shooting, proximity affects rebounding, and intercepted passes charge the passer. This remains a deterministic statistical game heuristic, not an AI service or a validated basketball model.

Court backing resolution now follows displayed width and device pixel density (up to 2× DPR / 3000px wide), with camera scaling and ResizeObserver cleanup. Portrait textures doubled to 192px. Browser verification confirmed 1358 backing pixels for a 679px court on a 2× display and correct framing after resize to 1920px. The gold focus outline around the full theater was removed; individual controls retain keyboard focus. 197 app tests pass, including space/contest, rim-protection, mirrored court and non-shooter shot selection checks.

## November 20 smooth playback and visible foul sequences

The Phaser scene now reads the shared animation clock every frame instead of receiving only 20 Hz React time updates. Stats and DOM controls remain throttled. Curved, eased transition paths replace abrupt motion and pairwise collision nudges; consecutive possessions share end positions for both players and ball, including after free throws.

Court events show foul/defender, numbered free throws and shooter, makes, misses, blocks, turnovers and rebounds. Shooting fouls move players into lane positions and animate each FT separately. Team foul counts appear under team names; PF remains in the box score. Partial box scores now reveal fouls at the whistle and shots/FT outcomes as they resolve, without leaking future outcomes when seeking. The simulated exhibition clock still follows playback time, including free-throw sequences; it is not a regulation stopped-clock rules engine. No changes to probabilities, lineup eligibility or fantasy calculations.

Validation: 200 tests include foul/FT timing, partial-stat reconciliation, no future result leakage and exact player/ball continuity at possession boundaries. Browser checks covered a real-player foul, FT 1/2 lane setup, pause, and 390px mobile overlay without overflow.

## November 20 reactive defense, tip-off and stopped free-throw clock

Possessions now store deterministic 30 Hz steering frames. Defenders track assignments with a short reaction delay, contain drives and send help; blocked lanes can become kick-outs or pull-ups. Local avoidance and symmetric body separation keep players apart. Shooting outcomes use the actual positions reached on court, and the renderer interpolates the same stored trajectory. This supersedes the independent endpoint animation described above. Movement remains generic basketball heuristics, not measured player speed or a full playbook: no screens, handoffs or post-ups yet.

Each game begins with two jumpers at center court, a ball toss and a tap to the first ball handler. The game clock starts at the tap. Playback and game time are separate: the clock freezes at a shooting-foul whistle through the free throws, while replay, individual attempts and scores advance. A missed final FT's brief rebound animation is included in that dead-ball interval; the next possession resumes the clock. This is still an exhibition rather than a complete regulation clock/rules engine.

Removed the large Simulate heading and Exhibition / step-counter line from setup and playback. Navigation remains. No fantasy ratings, projections, MCP or upstream data changes.

Validation: 14 simulation tests cover deterministic replay, accounting, separation, defensive branching, actual-position shot odds, tip-off continuity and stopped FT clocks. Browser checks confirmed center-court opening and a clock frozen at 5:55 across both free throws as score/replay advanced. All 205 app tests, production build with TypeScript and standalone smoke passed. Verify exact-commit CI and Railway deployment before claiming release.

## November 20 collision jitter fix

Replaced per-frame repulsive goal offsets and positional separation with damped arrival velocity and iterative non-closing velocity constraints. Bodies slow near their targets, retain sideways motion at contact, and carry their contact-adjusted velocity into the next step. Court boundaries participate in the same solver; initial formations alone use positional separation. Help defenders stay assigned through the drive instead of switching every frame, and defensive pursuit speed preserves containment with the new movement. Stored trajectories still drive both shot odds and rendering; replay/seek stays deterministic.

Added regressions for opposing bodies settling without bouncing, sideways sliding, crowded sideline stability and abrupt direction reversals across twelve games. Existing separation, defensive branches, accounting, stopped-clock and tip-off tests remain. Local browser checks stepped through a contained drive with stable off-ball players and no console errors. All 208 app tests, production build with TypeScript and standalone smoke passed. Verify exact-commit CI/deployment before claiming release.

## November 20 off-ball movement and rebounding

Supporting players now follow bounded cuts, baseline drift and perimeter relocation routes during the attack. Defenders track those moving assignments through the existing reaction/containment logic. Routes are deterministic, mirrored by attacking direction and use the same damped contact solver; no decorative wobble is added.

Stored finish trajectories continue after the shot decision: two offensive rebounders crash, other players recover toward half court, defenders establish box-out position, and players chase a miss or change ends after a make/turnover. Field-goal rebound selection uses positions reached near rim contact and limits candidates to teammates near the closest rebounder. The ball's shot path stays anchored to its release point even as the shooter moves afterward. Consecutive possessions start at the actual finish positions. Free-throw lane setup and stopped clocks remain as before.

These are generic tactical heuristics, not a measured playbook or physics-based ball/rebound model. No screens, pick-and-rolls, fatigue or substitutions yet. No extra UI copy or new dependencies.

Validation: 20 simulation tests cover off-ball travel from an already-set formation, mirrored routes, movement during shot flight, fixed release geometry, timeline continuity, reachable rebound winners, and contact separation/reversal checks through finish trajectories. Local browser checks confirmed relocating players and movement during the shot/rebound sequence, with no console errors. All 211 app tests, production build with TypeScript and standalone smoke passed. Verify exact-commit CI and Railway before claiming release.

## November 20 prompt shots, turnover lanes and baseline inbounds

Ready shooters now end the approach when they arrive with the ball instead of waiting out the full possession budget. The shooting gather is capped at 0.2 seconds; supporting players start box-out/recovery movement immediately. Shot-attempt stats use the same release timestamp as the rendered ball.

Turnovers send players into staggered lanes toward the opposite basket, with lead runners, a carrier and trailers at different speeds. The next possession keeps that carrier. The turnover banner lasts 0.8 seconds and the possession callout switches to the new team immediately.

After made baskets and made final free throws, a distinct replay segment shows a teammate collecting the ball, moving to the baseline and passing to the receiver. The same movement/contact solver generates these frames. Playback advances while the exhibition clock and stats remain frozen until the catch; the following possession starts at the actual received-ball positions. This remains simplified exhibition timing, not full NBA clock rules. Out-of-bounds turnover restarts, officials and inbound violations are not modeled by this change.

Regression coverage includes prompt release/FGA timing, mirrored turnover transitions and carrier continuity, inbound pickup/pass geometry, stopped inbound clocks, boundary continuity, separation and existing collision stability. Local browser checks verified shot flight and visible baseline inbounding without console errors. All 214 app tests, production build/TypeScript and standalone smoke passed. Verify exact-commit CI, Railway and hosted UI before claiming release.

## November 20 screens, pick-and-rolls and pick-and-pops

The exhibition mixes ball screens into roughly 42% of eligible possessions, alongside existing drives, cuts and jumpers. Screeners are selected using position/rebounding; a capable perimeter shooter can pop instead of roll. The screener approaches a fixed spot and must settle before the guard uses the outside shoulder. Defenders either switch assignments or chase around the screen with the big dropping toward the paint. After the guard turns the corner, the screener rolls or pops and the ball handler compares actual-position shot value/pass cost for a keeper, screener pass or kick-out. Late/broken setups fall back to an actual-position attempt. No guaranteed screen success or preselected scoring result.

The existing damped collision solver drives all motion. A small gold mark under the planted screener and short court callouts identify the action. No new dependency or AI service; coverage and routes remain simplified exhibition heuristics. This supersedes earlier notes that screens/pick-and-rolls are absent. Handoffs, off-ball screens, post-ups, fatigue and substitutions remain future work.

Validation: dedicated checks cover planting before use, roll/pop direction, mirrored trajectories, switching/drop coverage and all three pass/shot reads across seeds. Existing deterministic replay, accounting, collision stability, shot odds and clock/transition checks remain. Local browser verification stepped through setup, drop coverage and the roll with no console errors. All 216 app tests, production build/TypeScript and standalone smoke passed. Verify exact-commit CI, Railway and hosted UI before claiming release.

## November 20 handoffs, off-ball screens, shot clock and shot flight

Possessions now mix dribble handoffs and off-ball screens with the existing ball screens and ordinary reads. Handoffs require the receiver to get close to the planted ball holder before exchange; off-ball receivers curl around a planted screener before receiving the pass. Denied routes fall back to the current holder's late-clock read. Both directions use the existing damped contact solver, gold screen marker and short court callouts. Pick-and-pop routes now retreat behind the screen to avoid crowding the chase defender.

A compact possession clock counts down from 24, resets to 14 on offensive rebounds and 24 on new possession, and pauses on dead balls. It carries elapsed transition time across play boundaries and hides after a legal release. An unreleased possession at zero produces a team turnover and inbound, without inventing an individual turnover or shot attempt. Game-clock expiry likewise cannot create an unattempted shot. This remains simplified exhibition timing, not all NBA clock/rim-contact rules.

Shot flight was proportional to the entire possession, causing long setups to make the ball hang in the air. Approach and finish now have separate replay timing: a 0.2-second gather followed by 0.65–1.25 seconds of flight, based on distance, at normal playback speed. Rendering, stats and game/shot clocks share that mapping. Free throws still stop the game clock.

No new dependencies or AI service. Dedicated fast-break numbers-advantage decisions, post-ups, substitutions and fatigue remain future work; existing turnover transition runs remain. Regression checks cover handoff proximity, screen planting, mirrored routes, clock resets/violations, exact flight duration and existing accounting/contact/continuity behavior. All 218 app tests, production build/TypeScript and standalone smoke passed. Local browser checks verified a handoff and visible countdown without console errors. Verify exact-commit CI, Railway and hosted UI before claiming release.

## November 20 live-ball fast breaks

Steals and defensive field-goal rebounds now start a transition read from the actual stealer/rebounder and existing court positions. Teammates fill separate running lanes; rebounders can outlet to a better passer, and carriers can pass ahead through an open lane. Defenders recover to protect the rim, stop the ball and cover runners. Open rim finishes and suitable open threes can end the push early. If the defense recovers or the seven-second push window closes, the current carrier flows into the existing half-court playbook with the remaining shot-clock budget.

Timed player/ball frames preserve multiple passes through playback, seeking and the fallback. The final passer receives assist attribution. Movement uses the existing damped contact solver and shot odds still use actual release/defender positions. Out-of-bounds turnovers now stop the game clock and produce an inbound; they cannot masquerade as steals. Made baskets, offensive rebounds and missed-free-throw rebounds do not trigger this fast-break routine.

This supersedes the earlier fast-break future-work note. Recovery speed, lanes and advantage decisions remain generic exhibition heuristics, not measured athlete tracking. No additional libraries, AI service or UI explanation text.

Validation: controlled two-on-one, mirrored transition, rebound outlet and recovered-defense fixtures; seeded games verify trigger eligibility, actual ball ownership, continuous passes, dead-ball inbounds and existing clock/contact/accounting behavior. All 220 app tests, production build/TypeScript and standalone smoke passed. Local browser verification showed a rebound push with no console errors. Verify exact-commit CI, Railway and hosted UI before claiming release.

## November 20 transition containment and contested blocks

Fast-break defenders retain separate ball-stopper and rim-protector assignments until the carrier changes. The stopper anticipates the interception point and shades the driver toward the sideline; the rim helper steps up after containment is beaten. Other defenders cover distinct advanced runners. Passes prompt reassignment during flight. All movement still uses actual positions and the damped contact solver.

Blocks now consider all nearby defenders, weighted by proximity and blocking production, so a rim helper can receive credit instead of automatically choosing the closest guard. Distant defenders have no block chance. Blocked shots visibly meet the contest and deflect toward a rebounder; rebound selection and pursuit use the contact location, with matching box-score and play-by-play attribution. These are generic exhibition heuristics, not calibrated athlete tracking or physical ball simulation. No new dependencies or extra UI explanation text.

Validation: containment, help rotation, pass reassignment, mirrored movement, covered-break fallback, reachable block candidates and block/deflection/stat continuity regressions. All 222 app tests, production build/TypeScript and standalone smoke passed. Local browser playback showed a credited block and transition containment with no console errors. Verify exact-commit CI, Railway and hosted UI before claiming release.

## November 20 individual player styles

The exhibition now derives continuous style tendencies from each selected player's position, shooting share, usage, passing and rebounding. Shooters lift and relocate around the arc, creators probe and find kick-outs, interior finishers cut or occupy the dunker spot, stretch bigs pop, and passing bigs work from the elbow and initiate more handoffs. Screen, receiver and play selection use those tendencies; mixed profiles retain multiple strengths. Supporting players clear the weak side during an off-ball curl so their routes do not block it.

These are inferred statistical tendencies, not measured tracking or name-based signature animations. Existing actual-position shot odds, defense, contact handling, replay and clocks remain in use. No AI service, extra dependency or explanatory UI text. Fast-break fallback passes also settle at the exact receiver position after the catch to preserve ball ownership at frame boundaries.

Validation: seeded style tests verify different court trajectories, shooter/screener selection, stretch-versus-interior pop tendencies, passing-big handoffs, mirroring and independence from player names/IDs. All 224 app tests, production build/TypeScript and standalone smoke passed. Local browser playback verified off-ball screen/curl progression without console errors. Verify exact-commit CI, Railway and hosted UI before claiming release.

## November 20 defensive styles

Defenders now infer blended ball-pressure, rim-protection and help tendencies from position and per-minute steals, blocks and rebounding. Pressure defenders take a tighter cushion; paint-oriented defenders shade farther inside against non-shooters while still closing out on imminent catches/shots. Help selection weighs reach, rim preference and the cost of leaving a shooter. Screen coverage favors dropping with paint protectors and switching with pressure-oriented pairings; drop depth also varies. Transition roles still prioritize reachable defenders, using tendencies to favor ball stoppers and rim helpers when distances are comparable, with stable assignments until possession changes hands.

These are box-score proxies for preferences, not measured defensive skill, speed, tracking or signature behavior. No extra steal/block bonus, invented athlete speed, new UI copy, dependencies or AI service. Existing contact solver, reaction delay and actual-position shot/block checks remain. The containment fixture now verifies reduced penetration, a delayed attempt and forced kick-out/pull-up rather than requiring a fixed three-foot difference with every helper style.

Validation: profile changes alter stored defender trajectories and transition role selection; helpers avoid abandoning shooters when reach is equal, but distance overrides preferred roles. Existing mirrored movement, containment, separation/jitter, clocks, transitions and accounting checks pass. All 226 app tests, production build/TypeScript and standalone smoke passed. Local standalone browser playback, seeking and completion passed without console errors. Verify exact-commit CI, Railway and hosted UI before claiming release.

## November 20 — offensive mismatch hunting

Planning and possession motion now share one-to-one defender assignments. A bounded, help-aware decision preference favors creators driving against paint-oriented bigs, interior catches against perimeter defenders, and shooter pull-ups against bigs. These use position/box-score proxies, not measured speed, physical size or defensive tracking. The preference never changes shot percentages directly; release odds still use actual positions, contest and rim protection.

Screen calls weigh the new advantage a potential switch would create, including the screener's interior matchup and the defender's existing switch tendency. Existing mismatches reduce the need to call another screen. After the screen, assignments update before the offense compares current catches, pull-ups and a continuing drive; a drive needs time remaining. Continuing drives track the switched defender, can be contained, and can draw help and kick out. Open teammates can beat mismatch hunting. The shared movement/contact solver, clocks, replay and accounting remain unchanged.

Validation: 229 app tests passed, including identical-position defender swaps, mirrored decisions, open-shooter/help overrides, selective screen calls, late-clock/non-shooter fallback and actual switch-to-drive-to-kick-out movement. Production build/TypeScript and standalone smoke passed. Local browser verified complete replay, seeking and rendered containment with no console errors. Verify exact-commit CI and Railway, then hosted playback before claiming live. Existing generated replays retain their original plays; refresh and start a new game for new decisions.

## November 20 — defensive adjustments and denied-route recovery

The simulation keeps a game-local history of observed mismatch attacks, counting each pairing once per possession and retaining the last eight possessions for each offense. After a defender has been attacked in two prior possessions, another sustained mismatch can trigger a reachable switch-back that improves both assignments, or a double when that exchange is unavailable. The original defender contains the ball until the replacement arrives. Doubles approach from a stable second angle; a handler can pass to a better open option and the helper recovers. Reactions do not directly alter shooting percentages or grant speed bonuses. The existing one-pass possession representation means a receiver who already caught the ball finishes from their actual position instead of inventing another pass. These remain position/box-score heuristics, not measured defensive skill or tracking.

Fixed handoffs lingering in “Turn the corner” until the shot clock ran down. Scripted routes now track progress: a handoff/curl that stops advancing for 1.5 seconds, or spends six seconds in one stage, abandons the waypoint for an actual-position shot or available outlet. Screen setup/use has a longer three-second stall allowance and ten-second stage ceiling; the intentional screen-read interval is preserved. No teleporting through defenders, clock resets or extra UI explanations.

Validation: 232 app tests passed, including possession-based memory expiry, reachable coverage selection, physical switch completion, double/kick-out/recovery, both court directions, blocked handoff recovery and bounded corner routes across seeded games. Production build/TypeScript and standalone smoke passed. Local browser verified replay completion, seeking and court rendering without console errors. Verify exact-commit CI, Railway and hosted playback before claiming live; refresh and start a new game to regenerate existing replays.

## November 20 — optional extra passes and double-team swings

Half-court possessions now re-read the defense after the initial action/catch and can continue through multiple passes. A swing must improve expected shot value after distance/passing and lane costs; occupied lanes, unsuitable non-shooting receivers and insufficient clock prevent the pass. Immediate returns to the previous passer need a larger advantage to avoid empty back-and-forth. Open shots remain valid with zero/one pass. Up to four additional reads bound a chain, and every flight/catch uses the existing possession budget. A receiver can pass out of a denied route before reaching the originally planned shot waypoint.

Extra passes use explicit timed ball ownership/flight frames, short catches, teammate relocation and physical defender recovery through the existing damped solver. The initial pass remains attached to its original receiver, including when fast breaks flow into half-court offense. Each completed pass is recorded; only the final credited passer gets an assist on a make. Fast-break passes retain their existing decisions. This supersedes the prior one-pass replay limitation. No new dependencies, AI service, forced pass minimum or explanatory UI clutter; these remain exhibition decision heuristics, not calibrated real-player tactics.

Validation: all 235 app tests passed, including a controlled double-team outlet followed by a swing in both directions, optional open shots, lane/clock rejection, continuous ball/body movement, recovery, fast-break fallback replay and single-assist accounting. Production build/TypeScript and standalone smoke passed; local browser checked completion and scrubbing with no console errors. Verify exact-commit CI, Railway and hosted playback before claiming live. Refresh and start a new game to regenerate existing replays.

## November 22 — database resilience and Analysis charts

League reads now share a process-wide, identity-scoped last-good cache. Warm requests return immediately while a single refresh runs; attempts are throttled to 15 seconds. A failed refresh retains the validated result for up to 24 hours since the last successful read, exposes a stale-data warning, and recovers automatically. Cold starts still require a valid import; this memory cache does not survive container replacement and is not a persistent disaster-recovery backup. Readiness waits for refresh when due and fails on stale fallback, so availability fallback cannot hide a DB outage from health checks.

Read-only DB operations retry once on transient errors using a new client after destroying the failed connection. Statement/client/connect timeouts bound requests. The latest snapshot ID is checked first; unchanged IDs reuse the validated base payload, avoiding repeated large transfers. Invalid or wrong-league/season replacements never erase the last good result. Structured failure logs include only safe error codes and consecutive counts; the third failure emits `league_refresh_alert`. No external email/notification subscription has been configured. Existing ingestion transactions and idle-pool error handling remain intact.

Analysis has Players and League charts subtabs. Charts use season-per-game values with headshot points, selection/search and player-analysis drill-down. Presets cover scoring efficiency (PTS/FG%), playmaking (TO/AST), and under-the-radar value (% rostered/Power), with custom axes, NBA-team, league availability and minimum-games filters. Missing values are excluded; points are never randomly displaced. Dashed reference lines are unweighted means of the visible player pool. High density can overlap headshots; search and filtering provide alternatives.

Optional Show game ranges controls start off in both views. These are empirical 10th–90th percentile ranges of completed played games from the current season, not confidence intervals or calibrated forecasts. Eight valid games per metric are required; DNP/live/missing values and zero-attempt shooting percentages are excluded. The chart fetches history only for the selected player when enabled and draws horizontal/vertical whiskers. Power and rostered percentage have no per-game range. No new chart dependency. Next.js patched to 16.4.6 after the build flagged advisories in 16.4.3.

Validation: 243 app tests, TypeScript, production build and standalone smoke; fault-injection checks cover coalescing, outage/invalid import retention, bounded retry/expiry, payload reuse and recovery. Local browser checks covered desktop/390px layout, chart selection, presets, ranges, live history and player drill-down. Check exact-commit CI and Railway deployment before claiming release.

## November 22 — table stat ranges and shooting volume

User clarified that variability belongs in the main Players table. Analysis range controls and detail panels were removed. Players and Sneaky picks now have an off-by-default Stat ranges checkbox immediately after All positions; empirical 25th–75th percentile ranges (middle 50%) replace category averages. No game-count labels or extra range panels. Eight valid completed games are required. Short histories, unavailable logs and stale data are identified; these are observed variation, not confidence intervals or forecasts. An IntersectionObserver loads only nearby rows, with three concurrent requests, abort-on-disable/unmount, and five-minute browser caching. Filters, sorting and pins retain normal behavior.

FGM, FGA, FTM and FTA are available on either chart axis. Season 3PA is not imported, so it is not fabricated from shooting percentages.


## November 29 — selectable IR returns in Forecast

The Forecast page's conditional availability option now starts with no IR activations. Expand **IR returns** to activate individual players for either team. Non-IR conditional availability is unchanged. Exclusion controls appear only when selected returns need capacity (and stay visible to undo chosen exclusions). Removing a team's last selected IR return clears its exclusions; changing teams or forecast horizon clears both selections.

`projectTeam` accepts optional `activatedPlayerIds`: an explicit list activates only selected IR players, while omission retains existing all-return MCP/trade behavior. `previewRosterForecast` keeps capacity-blocked draft changes separate from displayed results: it recomputes the affected team's unchanged roster, without IR returns or draft exclusions, and the UI labels it as pending. It never auto-drops players or publishes over-capacity totals. Missing schedules/stats/live data remain explicit errors. Dated started lineups and credited totals remain protected.

Validation: 246 tests passed, including explicit activation, numeric capacity, partial-exclusion fallback, unrelated data errors, and existing locked-lineup regressions. Production build and standalone smoke passed. Local browser fixture verified default-off selections, capacity fallback with numeric category totals retained, exclusion applying the return, and deselecting clearing exclusions. Fixture is temporary and not committed.


## December 1: combined trade MMR and Tomorrow

Trade Battles retains one rating and one ranking. Human Elo votes continue unchanged; the hosted full-sync worker adds weekly realized-performance adjustments to the same `battle_ratings.rating`. `worker/battle_performance.py` reviews completed Monday–Sunday Pacific weeks after Monday noon, backfills unreviewed weeks, and stores evidence in `battle_performance` keyed by league/season, trade side and week. Manual votes and reviews share an advisory transaction lock. Retries cannot duplicate awards; unavailable/malformed logs defer review without failing league import. The Votes column counts only human votes. Performance-reviewed entries rank even with zero human votes.

Each review compares received versus sent players' cumulative completed regular-season games strictly after the trade timestamp through that week's end (including games after later ownership changes). Nine categories have equal weight; shooting uses attempt-weighted impact against fixed .47 FG / .78 FT scoring baselines, turnovers are inverted. The cumulative performance component targets ±64 MMR, ramps over the first 14 days and moves by at most ±16 per review. A week without fresh games adds nothing. These are game-ranking conventions, not a calibrated forecast. Evidence is frozen once reviewed; later stat corrections enter subsequent cumulative reviews. Local file-only sync does not run database reviews.

Matchup Players now has Week / Today / Tomorrow. Tomorrow fetches the next Pacific calendar day's schedule on demand, refreshes every minute, and shows current ownership/lineup grouping, status, rostered percentage, opponent and tip time. It omits game-stat columns and category filtering; future stats are not invented. Today remains the default and keeps the existing last-played-day behavior. `/api/schedule/tomorrow` reuses the bounded/coalesced scoreboard loader with limited stale fallback.

Validation: app/worker unit tests, production build and standalone smoke; new PostgreSQL integration coverage verifies review concurrency/idempotency, vote preservation, missing-feed retry and atomic rollback. Verify exact-commit CI and Railway before claiming live release.


## December 1: Tomorrow lineup clarification

Tomorrow now shows one schedule list, without active/bench grouping or Bench labels. It uses current roster membership; no future fantasy lineup is imported. Current injury status remains in its column and current IR slots are labeled “IR now.” Today and Week keep their existing lineup behavior. Search no longer matches hidden current Bench labels in Tomorrow.

## December 2 — public NBA feed outage containment

Investigation found the hosted web service receiving HTTP 403 Access Denied from ESPN's public NBA scoreboard, while authenticated fantasy imports and live category totals remained healthy. The same public feed worked from the developer machine. This establishes a hosted upstream-access failure, not its cause; request volume may contribute but was not proven responsible.

Public NBA web loaders now share a process-wide circuit breaker for 403/429: 15-minute cooldown, doubling to one hour on repeated denial, honoring longer Retry-After values, and a single recovery probe. Existing dated stale-data limits remain unchanged. Authenticated fantasy access is separate. The continuous worker shares a serialized public-feed cooldown across NBA activity checks, historical calibration and trade reviews. Trade game logs reuse successful results for six hours and failed results for 15 minutes; a failed batch stops instead of requesting every remaining player. Missing logs still defer MMR reviews and never become zero production. Cooldowns/caches are process-local and reset on deployment; this does not guarantee ESPN will lift an access block.

Validation: app and worker unit suites, TypeScript, production build and standalone smoke passed. Regression coverage includes cross-endpoint cooldown, Retry-After, single recovery probe, recovery, stopping trade batches and reusing successful histories. Verify exact-commit CI and both Railway services; distinguish deployed mitigation from restored upstream access.


## December 2 — adaptive public NBA polling

Public scoreboard caches now refresh on demand every 30 seconds for live/suspended games, every minute within 15 minutes of tip-off (including delays up to six hours), and every 15 minutes otherwise. Completed historical slates refresh hourly. Cache deadlines shorten to wake at the pregame window; Pacific midnight still changes the current date immediately. A prior slate still playing keeps the morning recap on live cadence. Failed/partial feeds retry locally after a minute, subject to the shared 403/429 circuit breaker. Completed box scores are reused for 15 minutes even while another game is live, in a bounded cache.

The worker checks public NBA activity every 15 minutes when idle, waking before tips, and every minute during game windows. Public-feed failure slows activity probes but does not stop authenticated fantasy score updates. Full fantasy imports remain every five minutes; active fantasy score updates remain every 30 seconds. These process-local changes reduce requests; they do not establish the cause of the hosted 403 or guarantee recovery.

## December 2 — optional free API-NBA public feed

Added a server-only API-Sports API-NBA adapter for public daily schedules, matchup daily player lines, game box scores, Tomorrow and the corresponding MCP tools. The original ESPN loaders remain intact as automatic fallback. Authenticated ESPN fantasy imports, credited matchup totals, player ratings and ownership are unchanged. Player histories, shot charts, play-by-play, historical calibration and weekly trade reviews still depend on ESPN; this adapter does not replace those feeds.

Activation: add a free API-Sports NBA key privately as `API_SPORTS_KEY` and set `NBA_PROVIDER=api-nba` on the Railway **web** service (requires `DATABASE_URL`). Restart/redeploy to apply. `NBA_PROVIDER=espn` restores the original route. Without all three settings, the app continues using ESPN. Never commit or log the key. Verify the free subscription covers the requested season and that `/games` and `/players/statistics?game=...` return real data from Railway before reporting restoration. An empty/unavailable feed is not proof of no games.

The free plan's 100 requests/day cannot sustain frequent updates across every game. The adapter reserves at most 90 requests per account per UTC day, with a shared 6.1-second request gap and a one-minute per-request lease. PostgreSQL retains response cache and quota across app instances/restarts; failures count against the budget. A provider error imposes a shared one-hour cooldown (longer numeric Retry-After honored). Database failure fails closed to ESPN without unmetered requests. Cache retention is 30 days; stale responses are usable for at most 24 hours with original timestamps. Other consumers of the same key can exhaust the provider quota sooner.

Schedules refresh on demand every two hours, live box scores hourly and final box scores every 12 hours. A Pacific day combines two UTC feeds. Cold caches fill over successive requests because of the shared request gap; do not promise instant or minute-by-minute coverage. The existing forecast freshness requirement remains enforced, so delayed API-NBA data may not support rest-of-week live projections.

API game/team IDs are namespaced. Player stats join only an unambiguous normalized full name plus NBA team from the league snapshot. Unmatched players remain visible in box scores without guessed ESPN IDs, headshots or profile links; daily player stats are marked partial. Cross-provider fixture matching prevents duplicated recent games and preserves forecast lookups. API-NBA does not establish starters/on-court lineups, so those groups/badges are not fabricated. Per-game ESPN fallback preserves shot/play-by-play reports and remaps their team IDs consistently.

Validation: adapter fixtures cover malformed/empty/error responses, missing stats, conservative identity mapping, per-game fallback, Pacific dates, cache timestamps and quotas. PostgreSQL integration coverage exercises concurrent initialization/reservations, UTC reset, shared cooldown and cache persistence. Actual free-tier coverage and activation remain pending private key configuration; see exact-commit CI and deployment results for release state.

## December 2 — API-NBA images and Tomorrow recovery

Known NBA abbreviations now map to ESPN CDN team logos, including provider aliases. Abbreviated first names resolve to the league player's canonical name/ID only when the initial, complete surname and NBA team identify exactly one player; ambiguous rows remain unmapped. Duplicate resolved identities reject the box instead of double-counting stats. This restores headshots/profile metadata for entries such as C. Coward without guessing across teams.

Tomorrow now makes up to three quicker eight-second retries on unavailable responses, then returns to one-minute polling. Requests schedule after completion, never overlap, and stop on tab change/unmount. Valid saved schedules survive temporary errors with a stale label for at most 24 hours. The server's shared request gap and daily quota remain enforced. Hosted Tomorrow was already returning Dec 3's three games during investigation; the screenshot was consistent with the two UTC feeds warming across the shared request gap.

Validation: 262 app tests, TypeScript, production build and standalone smoke passed. Added regression coverage for logos/aliases, abbreviated and accented names, ambiguous/wrong-team mappings and duplicate resolved IDs. Deployment verification follows this commit.

## December 2 — reduce free-provider requests

API-NBA now reuses verified pregame schedules for up to six hours, expiring at the 15-minute pre-tip window when sooner. Near tip-off, scheduled feeds refresh on demand at most every 15 minutes, with a deadline at tip itself; after six hours of an overdue scheduled state the ordinary TTL resumes. Entirely final feeds reuse metadata for 24 hours. Mixed/live, postponed, unknown and empty feeds do not receive the extended idle/final TTL. Both per-game and UTC-date schedule endpoints use this policy, including the shared PostgreSQL reservation TTL. Live box scores remain hourly and final box scores 12-hourly; caches still have the 24-hour stale limit. This reduces idle/historical requests without freezing an unfinished game as final.

Daily stats failures now go directly to ESPN fallback rather than making a duplicate API-NBA attempt first. All traffic still shares the persistent 90-request/day cap, request gap, per-key leases and coalescing. Browser polling reads shared caches and does not imply an upstream request per visitor. No background bulk history refresh was added.

Regression tests verify idle reuse, pre-tip/tip deadlines, live/final refreshes, empty feeds, unchanged stats TTL, and a single failed provider attempt before fallback. Previous images/Tomorrow release 03fdc19 passed exact-commit CI and deployed successfully; hosted Tomorrow returned all three Dec 3 games with team logo URLs.

## December 3 — consistent cached game scores

The API-NBA day feed could overwrite newer per-game metadata, leaving the League sidebar behind the game dialog (observed WAS–MIA 20–17 versus 62–51). Metadata now keeps the newest original fetch timestamp and reconciles date/per-game responses through the shared PostgreSQL cache across web workers. These reads do not make provider requests or reserve quota. Daily performance responses also reuse the game metadata returned by successful box-score loads, including ESPN fallback. An empty unrelated UTC feed no longer ages a game's timestamp. Cache errors retain the available feed; shared entries older than 24 hours are excluded.

This corrects snapshot consistency, not the free-tier refresh cadence: live player stats still refresh hourly and game metadata on its configured schedule. Do not describe cached scores as real-time or promise that independently fetched metadata and stats are atomic. The screenshot's displayed player points summed correctly to its cached score; it was delayed, not evidence of incorrect player arithmetic.

Validation: 266 app tests, TypeScript, production build and standalone smoke passed. Regression coverage checks older-feed rollback, shared-worker metadata reuse, fallback scoreboard reconciliation and invalid/expired caches without extra provider calls. PostgreSQL integration adds cross-instance bulk-read/account isolation and unchanged quota assertions; exact-commit CI verifies these before release.
