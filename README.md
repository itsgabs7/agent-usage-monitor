# Agent Usage Monitor

Agent Usage Monitor brings recorded sessions, token usage, and provider quotas into one local dashboard. It runs on your machine with Node.js and zero third-party runtime dependencies.

![Agent Usage Monitor dashboard showing clearly labeled synthetic sessions, token history, and agent source status](docs/dashboard.png)

*Dashboard in synthetic demo mode. See the [provider settings screenshot](docs/settings.png).*

## Quick start

Install Node.js 22 or newer, then run:

```sh
git clone https://github.com/itsgabs7/agent-usage-monitor.git
cd agent-usage-monitor
npm start
```

Open `http://127.0.0.1:4177` in your browser. The app requires no package installation or build. In Windows PowerShell you can use `npm.cmd start`. You can also download the source archive from the [release](https://github.com/itsgabs7/agent-usage-monitor/releases/tag/v0.2.0).

The monitor uses `CODEX_HOME` (default `~/.codex`) and `CLAUDE_CONFIG_DIR` (default `~/.claude`). Start it in the environment where your agents write their logs, including inside WSL when appropriate. Use **Refresh data** after an agent records a session. Set `PORT` before launching if port 4177 is in use. Press Ctrl+C to stop the server.

To explore with synthetic records, stop the local server and run:

```sh
npm run demo
```

Demo mode uses synthetic sessions, quota snapshots, and subscriptions. Its settings are held in memory and cleared when the process exits. It reads neither agent logs nor real settings.

## What the dashboard shows

- Recorded Codex and Claude Code sessions, reported token counts, readable-source indicators, and command detection.
- Filters by agent, attributable model, UTC period, and pseudonymous project. Filters update totals, the chart, and paginated history.
- An interactive 14-day chart grouped by UTC session start date, manual rescanning, and responsive layout with reduced-motion support.
- A provider quota center and a **Settings** page for subscriptions, quota overrides, and reset credits.

| Agent | Command detection on PATH | Usage adapter | Quotas |
| --- | --- | --- | --- |
| Codex CLI | `codex` | Active and archived local rollouts | Local 5-hour and weekly snapshots where present, with manual overrides |
| Claude Code | `claude` | Local top-level project transcripts | Manual or user-estimated |
| Antigravity | `antigravity`, `agy` | Research documented | Manual or user-estimated |
| Hermes Agent | `hermes` | Research documented | Manual or user-estimated |

## Quotas and subscriptions

Choose a provider under **Provider limits**. The **Recorded snapshot** label identifies a Codex quota observed in a rollout. The time of the recorded observation is shown, including a warning if the recorded reset has passed. These snapshots can lag behind the provider's current state. Absolute allowance and reset credits remain unavailable unless set manually.

In **Settings**, choose a provider and enter an optional plan, billing cycle, or subscription renewal date. Each provider has separate short-session and weekly quota windows. Set the allowance, remaining balance, next reset, and reset credits where known. Tag a window **Manual** for values copied from the provider or **Estimated** for your own estimates. The app does not generate estimates. Saving a window overrides its recorded snapshot. Clear the values to restore automatic fallback. Settings accept this device's local time and display renewal times in UTC in the dashboard.

Settings are stored in `~/.agent-usage-monitor/settings.json`. Set `AUM_CONFIG_HOME` before starting to use a different directory. Run one writable monitor process per settings directory. The app tracks reset credits without spending or redeeming them.

## Data coverage and limits

- Codex reads uncompressed rollouts under `sessions` and `archived_sessions`, keeps the latest cumulative usage per session, and leaves mixed or unknown models unattributed. Claude Code reads top-level UUID-named project transcripts and sums reported assistant message usage once per message ID. It excludes subagent transcripts. Missing counters stay unavailable, and recorded zeros remain visible.
- Model filters use only usage that can be attributed to the selected model. Projects group by working directory, displayed as a stable pseudonym. A monorepo can have several project labels if an agent records different working directories.
- The period filter uses the UTC session start date. The chart shows the last 14 calendar days. Sessions can span days, forked sessions can inherit prior usage, and counter definitions vary by agent. Totals describe the visible local records and cannot be used as a billing ledger or exact daily consumption.
- Codex quotas are historical observations from the default rate-limit bucket across local logs. They cannot distinguish multiple accounts using the same home. Live provider availability, payments, and costs are outside this release.
- Refresh rescans local files. Large histories can take longer. Command detection checks the server process's PATH, so GUI-only installations can be missed.

## Architecture and adapters

Local adapters normalize metadata and counters into the existing `GET /api/dashboard` endpoint. Settings are served separately via `GET /api/settings` and `PUT /api/settings/:provider`. The browser uses native HTML, CSS, and JavaScript. See the [adapter architecture and contract](docs/adapters.md) and [provider source research](docs/provider-sources.md) before adding an integration.

## Privacy

The app binds to `127.0.0.1`, has no telemetry, and makes no provider requests. It stores only your manual settings on disk. The API exposes token counters, quota snapshots, models, timestamps, and pseudonymous identifiers. Prompt text, responses, full project paths, account details, and credentials are excluded. Use demo mode for public screenshots. The server is intended for one trusted local user. [Security policy](SECURITY.md)

## Contributing

Run the test suite and source checks before opening a pull request:

```sh
npm ci
npm test
npm run check
```

Read the [contribution guide](CONTRIBUTING.md), [roadmap](ROADMAP.md), and [changelog](CHANGELOG.md). Agent Usage Monitor is licensed under the [MIT License](LICENSE).
