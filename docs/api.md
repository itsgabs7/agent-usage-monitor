# Local API

All routes are served on `http://127.0.0.1:4177` by default. Change `PORT` before starting the monitor to use another port. The API uses JSON, sets `Cache-Control: no-store`, rejects foreign Host and Origin headers, and is intended for trusted processes on the same machine. Run orchestrators such as Hermes or Orca in the same host or environment as the monitor. The API does not initiate any orchestration.

## Read resources

| Method | Path | Response |
| --- | --- | --- |
| GET | `/api/health` | `{ status, version, mode }`. Checks the HTTP process and does not scan provider files. |
| GET | `/api/agents` | `{ mode, scannedAt, agents }`. Includes command detection, per-agent source, availability, latest dated record, and counts. |
| GET | `/api/usage` | `{ mode, scannedAt, summary, comparisons, sessions }`. Accepts the filters below. |
| GET | `/api/overview` | Aggregate dashboard data, a 14-day UTC trend, one comparison, filter options, agent states, and recorded quotas. |
| GET | `/api/sessions` | `{ mode, scannedAt, snapshot, page, limit, total, sessions }`. Returns one bounded page. |
| GET | `/api/quotas` | `{ mode, scannedAt, quotas }`. Each provider has its configured subscription and effective session and weekly windows. |
| GET | `/api/projects` | `{ mode, scannedAt, projects }`. Lists pseudonymous projects with recorded totals and coverage. |
| GET | `/api/recommendation` | `{ mode, scannedAt, recommendations }`. Lists rules that fired and their basis. |
| GET | `/api/alerts` | `{ mode, scannedAt, nativeEnabled, alerts }`. Alerts include kind, timestamp, and source provenance. |
| GET | `/api/compact` | `{ mode, scannedAt, nativeEnabled, agents, quotas, alerts }`. One compact payload for the Windows tray. |

The existing `GET /api/dashboard` continues to return the combined agent, session, and recorded-quota fields. `mode` is `local` or `demo`. Every record in demo mode is synthetic. `scannedAt` is the time of collection. `integration.lastDataAt` is the newest available event timestamp in the selected local source, which can be older than the scan. The timestamps do not indicate upstream service availability.

### Paginated dashboard reads

Both routes accept the usage filters below. Start with `/api/overview?group=agent` to refresh the local scan, then pass its `snapshot` to subsequent requests for consistent counts and pages. The comparison `group` is `agent` (default), `model`, or `project`. `totalSessions` counts all sessions before filters, and `summary.sessions` and `/api/sessions.total` count filtered sessions.

```sh
snapshot=$(curl -fsS 'http://127.0.0.1:4177/api/overview?days=14' | jq -r '.snapshot')
curl -fsS "http://127.0.0.1:4177/api/sessions?snapshot=$snapshot&days=14&page=1&limit=8"
```

`page` starts at 1. `limit` defaults to 8 and accepts 1 through 100. Pages preserve collector order (newest session first), and a page past the end returns an empty array with the same total. A request without a snapshot performs a fresh scan. The server holds the two most recent snapshots in memory, and an expired or unknown snapshot returns HTTP 409. Obtain a fresh overview and retry. Aggregate responses contain no individual sessions. Model and project options, and comparisons for those dimensions, grow with the number of distinct labels. The original `/api/dashboard` and `/api/usage` remain available with their original, unpaginated response shapes.

### Usage filters

- `agent` accepts `codex`, `claude`, `antigravity`, or `hermes`.
- `model` matches an attributable model label exactly. Matching sessions include only the selected model's counters.
- `project` accepts a pseudonymous ID from `/api/projects`.
- `days` accepts 1–365 inclusive UTC calendar days, counting the scan date.
- `since` and `until` accept inclusive `YYYY-MM-DD` UTC session-start dates. Use either or both without `days`.

`summary` includes `sessions`, `withTotals`, and `tokens`. Each comparison group adds an `id` and optional `label`. A null group ID means unattributed. Model group counts can overlap because one session can include multiple models. Model-level records can cover fewer tokens than the underlying session. A null token total means unavailable. Zero means zero was reported.

```sh
curl 'http://127.0.0.1:4177/api/usage?agent=hermes&days=14'
curl 'http://127.0.0.1:4177/api/recommendation'
```

For Windows PowerShell, use `Invoke-RestMethod 'http://127.0.0.1:4177/api/health'` or call `curl.exe`.

### Provenance and recommendations

Agent integration `state` is one of `ready`, `partial`, `no_usage`, `missing`, `empty`, `unsupported`, `read_error`, `schema_incompatible`, `runtime_unavailable`, or `path_not_regular`. Command detection is separate. An available source may have no executable on PATH.

Quota windows use `origin: real` for a recorded snapshot and `manual` or `estimated` for user-entered values. A null window is unavailable. Absolute allowance and the expiry of reset credits are independent fields. Subscription cost and its currency are user-entered, with no conversion or cost-per-token calculation.

Recommendations have `agent`, `code`, `priority`, and `basis`. The possible codes are `check_source`, `review_renewal`, `credits_expiring`, `low_quota`, and `review_headroom`. Dates and counters appear only when relevant. Expiry recommendations require an explicit expiry and a nonzero credit balance. Low-quota and unused-capacity observations require a fresh recorded percentage from an agent with usable data and a recognized local command. The unused-capacity rule also requires a near-term renewal. These rules offer reasons to verify or review capacity and do not request additional consumption.

## Settings

`GET /api/settings` returns the current document with a `revision`. `PUT /api/settings/:provider` updates a single provider with `{ revision, provider }`. `PUT /api/settings/preferences` accepts `{ revision, preferences: { language, refreshSeconds } }`, where language is `en` or `pt-BR`, and the interval is `0`, `30`, `60`, or `300` seconds. Successful updates return the updated document. Use `Content-Type: application/json` for writes.

Preferences may also contain `alerts` with `nativeEnabled`, `lowPercent`, `quotaLeadMinutes`, `creditLeadDays`, and `staleHours`. Each threshold accepts zero for off or one of the values available in Settings. `possibleOverlap` on /api/usage counts selected Hermes rows with an explicit Codex binding and available counters on both sides. Those rows retain their recorded totals.

Invalid usage filters or settings return HTTP 400. Unsupported methods return 405, conflicting settings revisions return 409, and oversized bodies return 413. A failed local read may return 500. Error responses are plain text and omit internal paths.
