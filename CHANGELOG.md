# Changelog

## Unreleased (v0.5.0)

- Load usage aggregates and bounded session pages separately in the dashboard, with snapshot consistency and the original API endpoints still available.
- Improve first-run prompts and differentiate missing, incompatible, and stale local sources.
- Add an isolated Antigravity CLI status line prototype for synthetic testing and supervised validation.
- Add the unpublished npm CLI candidate, reproducible synthetic benchmarks, and a privacy-safe Fedora validation procedure.

## [0.4.1] — 2026-12-01

- Serialize settings updates across monitor instances and reject conflicting revisions without overwriting a successful save.
- Bound local settings and Telegram configuration reads and reject nonregular files and direct symbolic links.
- Warn before leaving the settings page with unsaved provider or dashboard preferences.

## [0.4.0] — 2026-11-30

- Added incremental, bounded JSONL collection and caching for unchanged Hermes databases.
- Added conservative detection of potential Hermes/Codex overlap using explicit thread bindings.
- Added a Windows tray launcher, compact quota panel, and optional start at sign-in.
- Added configurable local alerts and an optional Telegram sidecar restricted to authorized private users.
- Added portable distribution, three-platform CI, and source-safe integration diagnosis and reporting templates.

## [0.3.0] — 2026-11-30

- Added a Hermes Agent adapter for compatible local SQLite state, with read-only access and schema diagnostics.
- Improved Claude Code streamed usage handling and updated the Antigravity source investigation.
- Added per-agent source diagnostics, newest record timestamps, and consumption comparisons by agent, model, and project.
- Added local recommendations for fresh quota observations, subscription renewal, and explicitly dated reset credits.
- Added manually entered monthly subscription cost and currency.
- Added six local integration endpoints, bilingual interface, onboarding, and configurable visible-tab refresh.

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
[0.3.0]: https://github.com/itsgabs7/agent-usage-monitor/releases/tag/v0.3.0
[0.4.0]: https://github.com/itsgabs7/agent-usage-monitor/releases/tag/v0.4.0
[0.4.1]: https://github.com/itsgabs7/agent-usage-monitor/releases/tag/v0.4.1
