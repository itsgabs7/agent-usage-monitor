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

## Planned

- Validate more Claude Code transcript variants and subagent accounting with sanitized fixtures.
- Prototype opt-in quota capture through the documented Claude Code and Antigravity status lines.
- Add a Hermes adapter using read-only SQLite and tested session schema versions.
- Add local aliases for pseudonymous projects and customizable UTC date ranges.
- Extend the adapter system with reusable contract checks and source discovery.
- Compare consumption across agents where counter semantics are compatible.
- Add opt-in Telegram alerts with explicit control over shared data.
- Investigate optional remote monitoring with authentication and opt-in data sharing.
