# Changelog

## [0.2.0] — 2026-11-30

- Added a Claude Code transcript adapter with deduplicated message usage and per-model counters.
- Added local Codex 5-hour and weekly quota snapshots with explicit observation times.
- Added provider settings for subscriptions, session and weekly quotas, renewal times, and reset credits. Stored settings distinguish manual and user-estimated values.
- Added agent, model, project, and UTC period filters and per-day chart inspection.
- Refined the dashboard and retained motion for refresh, charts, and pagination with reduced-motion support.
- Documented Antigravity and Hermes data sources and the adapter contract.

## [0.1.0] — 2026-11-30

- Added a local dashboard with recorded token totals, a 14-day history chart, and paginated sessions.
- Added a Codex CLI adapter for active and archived JSONL rollouts.
- Added PATH detection for Codex CLI, Claude Code, Antigravity, and Hermes Agent.
- Added manual refresh, explicit data coverage, loopback serving, and a synthetic demo.
- Published automated tests and the adapter contract.

[0.1.0]: https://github.com/itsgabs7/agent-usage-monitor/releases/tag/v0.1.0
[0.2.0]: https://github.com/itsgabs7/agent-usage-monitor/releases/tag/v0.2.0
