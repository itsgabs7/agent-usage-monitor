# Roadmap

## Shipped in v0.1.0

- Local dashboard with a Codex CLI rollout adapter, session history, recorded token counters, source coverage, and manual refresh.
- PATH detection for Codex CLI, Claude Code, Antigravity, and Hermes Agent.
- A normalized adapter contract and an isolated synthetic demo.

## Shipped in v0.2.0

- Claude Code local session and token monitoring alongside Codex CLI.
- Provider quota center with recorded Codex 5-hour and weekly snapshots and local manual or estimated entries.
- Persistent provider and subscription settings, including reset credits.
- Agent, model, period, and project filters, plus documented adapter and provider contracts.

## Shipped in v0.3.0

- Read-only Hermes session adapter, improved Claude Code stream handling, and individual diagnoses for all four agents.
- Consumption comparisons, manually entered subscription costs, and rule-based quota and renewal recommendations.
- Local integration API, English and Brazilian Portuguese, onboarding, and configurable automatic refresh.

## Shipped in v0.4.0

- Bounded incremental JSONL collection, Hermes read caching, and possible overlap indicators.
- Windows tray, compact quota panel, optional sign-in launch, and configurable native alerts.
- Optional Telegram delivery, commands with a private-user allowlist, portable ZIP, and Windows, Linux, and macOS CI.
- Privacy-safe integration diagnostics and issue templates.

## In validation for v0.5.0

- Validate the paginated dashboard, first-run diagnostics, and offline CLI package lifecycle on Fedora.
- Validate Codex, Hermes, and Claude Code against installed versions. Exercise Telegram only with a dedicated test bot and disposable workspace.
- Evaluate the opt-in Antigravity CLI status line prototype with a real account and documented quota fields. Keep manual quotas available while validation is pending.

## Planned

- Validate more Claude Code transcript variants and subagent accounting with sanitized fixtures.
- Assess opt-in quota capture through the documented Claude Code status line.
- Expand Hermes coverage across profiles and validate with installed Hermes releases on more operating systems.
- Add local aliases for pseudonymous projects and customizable UTC date ranges.
- Extend the adapter system with reusable contract checks and source discovery.
- Validate the local API with opt-in clients on the same machine, including future Hermes and Orca integrations.
- Evaluate signed multiplatform desktop builds and persistent alert delivery history.
- Investigate optional remote monitoring with authentication and opt-in data sharing.
