# Adapter architecture

Agent Usage Monitor uses dependency-free JavaScript modules. Run `npm test` to exercise the storage, adapter, and HTTP contracts with synthetic records.

## Data flow

Local agent data → adapter → `src/monitor.js` → dashboard API → browser

The agent registry pairs an ID, display name, and PATH command candidates with an optional adapter. Command detection never starts a process. An installed command, a readable source, and available counters are independent signals.

The server assembles a dashboard on demand. It shares an in-flight scan between concurrent requests and isolates adapter failures. Each agent reports a source, availability state, provenance, and latest dated record. The browser and the filtered usage API use the same comparison helpers. Manual settings are stored in a separate app-owned JSON file. [Local API reference](api.md)

## Adapter contract

Implement an async `collect(options)` in `src/adapters/` and register it in `src/monitor.js`. Return the following fields:

| Field | Contract |
| --- | --- |
| `sessions` | Array of normalized session records |
| `diagnostics` | `{ sourceFound, files, skipped }` describing discovery and read coverage without revealing paths |
| `quotas` | Optional object with `session` and/or `weekly` snapshots, only for a verified source |
| `issue` | Optional machine-readable failure, such as `schema_incompatible`, when normal counts cannot describe the source |

A session keeps the v0.1 fields `id`, `agent`, `startedAt`, `usageAt`, and `usage`. Add `project` as `{ id, label }` or null and `modelUsage` as `[{ model, usage }]` when supported. IDs should be pseudonymous. The `projectFrom` helper derives a stable label from a normalized working directory without exposing the path. Model names must be suitable for display. Use null for unavailable values. Timestamps use ISO 8601 UTC.

A usage object contains `total`, `input`, `output`, `cached`, and `reasoning` counters. Preserve a reported zero. Do not add cache or reasoning fields twice or attach an entire multi-model session to one model. If an adapter cannot safely attribute usage to individual models, use an empty `modelUsage` array. Use a null model for a measured but unidentified bucket that should contribute to the session total only.

A recorded quota snapshot contains `origin: "real"`, `observedAt`, `unit`, and nullable `allowance`, `remaining`, `resetsAt`, and `resetCredits`. Use the provider's observation time when available or the timestamp of the event that recorded the snapshot. Keep limits separate from rolling session token totals. Never infer a quota or a reset credit balance from token use. A user-supplied window is stored by the settings service with `manual` or `estimated` provenance.

## Contribution checklist

- Allowlist files and fields. Stream line-based histories and handle unreadable folders or partially written records.
- Leave raw paths, credentials, conversation text, tool calls, account IDs, and raw transcripts outside the normalized result.
- Document source paths, counter semantics, deduplication, and known blind spots. See [provider research](provider-sources.md).
- Test an empty source, missing counters, duplicate records, anonymous metadata, and malformed input with synthetic fixtures.
- Verify that demo mode remains independent of the real adapter.
