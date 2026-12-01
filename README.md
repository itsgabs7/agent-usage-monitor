# Agent Usage Monitor

Agent Usage Monitor brings recorded sessions, token usage, provider quotas, and rule-based recommendations into one local dashboard. It runs on your machine with Node.js and zero third-party runtime dependencies.

![Agent Usage Monitor dashboard showing clearly labeled synthetic sessions, token history, and agent source status](docs/dashboard.png)

*Dashboard in synthetic demo mode. See the [provider settings screenshot](docs/settings.png).*

## Quick start

Install Node.js 22 or newer. For the Hermes SQLite adapter, use a maintained Node version with built-in read-only SQLite, such as Node.js 22.13 or later in the 22.x line or Node.js 24 or newer.

### Windows PowerShell · tested

```powershell
git clone https://github.com/itsgabs7/agent-usage-monitor.git
cd agent-usage-monitor
npm.cmd start
```

### Linux and macOS · startup instructions, not tested for this release

```sh
git clone https://github.com/itsgabs7/agent-usage-monitor.git
cd agent-usage-monitor
npm start
```

Open `http://127.0.0.1:4177` in your browser. The app requires no package installation or build. You can also extract the portable ZIP from the [release](https://github.com/itsgabs7/agent-usage-monitor/releases/tag/v0.4.1) and run it from that folder. The archive expects Node.js to be installed.

Start it in the environment where your agents write their logs, including inside WSL when appropriate. Use **Refresh data** after an agent records a session. Set `PORT` before launching if port 4177 is in use. Press Ctrl+C to stop the server.

### Optional Windows desktop launcher

Double-click `start-desktop.cmd` to open the compact panel and tray icon. The launcher reuses an existing compatible local server or starts its own. Use the tray menu to open the full dashboard, enable startup at sign-in, or exit. Native notifications are off until enabled in **Settings → Notifications**. For troubleshooting, run `powershell.exe -NoProfile -STA -File .\scripts\desktop.ps1` from PowerShell to see startup errors. The Windows launcher is an unsigned script. Follow your device's script-execution policy.

![Compact Windows app showing synthetic quotas and integration availability](docs/compact.png)

*The native compact panel in synthetic demo mode. See the [desktop design decision](docs/desktop.md).*

| Environment variable | Default and purpose |
| --- | --- |
| `CODEX_HOME` | `~/.codex`; override the Codex log root |
| `CLAUDE_CONFIG_DIR` | `~/.claude`; override the Claude Code config and history root |
| `HERMES_HOME` | `%LOCALAPPDATA%\hermes` on Windows, `~/.hermes` on Linux and macOS; override the profile containing `state.db` |
| `AUM_CONFIG_HOME` | `~/.agent-usage-monitor`; override the directory for the monitor's local settings |

To explore with synthetic records, stop the local server and run:

```sh
npm run demo
```

Demo mode uses synthetic sessions, quota snapshots, and subscriptions. Its settings are held in memory and cleared when the process exits. It reads neither agent logs nor real settings.

## What the dashboard shows

- Recorded Codex, Claude Code, and compatible Hermes sessions, with a separate diagnosis, source, and latest dated event for each agent.
- Filters by agent, attributable model, UTC period, and pseudonymous project. Filters update totals, the chart, and paginated history.
- Consumption comparisons by agent, model, and project, plus an interactive 14-day chart grouped by UTC session start date.
- A provider quota center, manually entered monthly subscription cost and currency, and rules for renewal, capacity, and explicitly dated reset-credit expiry.
- First-run setup instructions, a responsive dashboard with reduced-motion support, English and Brazilian Portuguese, and configurable automatic refresh while the tab is visible.

On the v0.5.0 development branch, the dashboard fetches aggregate usage and one session page separately. See the [local API reference](docs/api.md), [benchmark report](docs/v0.5.0-technical-report.md), and [Fedora validation guide](FEDORA-VALIDATION.md). The portable ZIP remains the primary distribution channel. The development branch can also be packed and installed locally using the [unpublished CLI instructions](FEDORA-VALIDATION.md#offline-cli-package-lifecycle).
- Incremental Codex and Claude history reads, cached Hermes database results, cross-source overlap notices, and a redacted integration diagnostic.
- Configurable quota, reset, credit-expiry, and stale-data alerts, with optional native Windows and Telegram delivery. [Notification setup](docs/notifications.md)

| Agent | Command detection on PATH | Usage adapter | Quotas |
| --- | --- | --- | --- |
| Codex CLI | `codex` | Active and archived local rollouts | Local 5-hour and weekly snapshots where present, with manual overrides |
| Claude Code | `claude` | Local top-level project transcripts | Manual or user-estimated |
| Antigravity | `antigravity`, `agy` | Research documented | Manual or user-estimated |
| Hermes Agent | `hermes` | Compatible local `state.db` via read-only SQLite | Manual or user-estimated |

## Quotas and subscriptions

Choose a provider under **Provider limits**. The **Recorded snapshot** label identifies a Codex quota observed in a rollout. The time of the recorded observation is shown, including a warning if the recorded reset has passed. These snapshots can lag behind the provider's current state. Absolute allowance and reset credits remain unavailable unless set manually.

In **Settings**, choose a provider and enter an optional plan, billing cycle, subscription renewal date, and monthly cost with an ISO currency code. Cost is shown independently of token consumption. Each provider has separate short-session and weekly quota windows. Enter allowance, balance, reset, and reset credits where known. Enter the credit expiry separately from the quota reset. Tag a window **Manual** for values copied from the provider or **Estimated** for your own estimates. Saving a window overrides its recorded snapshot. Clear its values to restore automatic fallback. Settings accept this device's local time and display dates in UTC on the dashboard.

Settings are stored in `~/.agent-usage-monitor/settings.json`. Set `AUM_CONFIG_HOME` before starting to use a different directory. Closing every monitor process before upgrading avoids concurrent writes from older versions. If a forced stop leaves a settings lock, see [configuration recovery](docs/diagnostics.md#recover-a-settings-save). The app tracks reset credits without spending or redeeming them.

**Dashboard preferences** changes the interface language and configures refresh at 30 seconds, 1 minute, or 5 minutes. Automatic refresh is off by default. It pauses while the tab is hidden.

### How recommendations work

- Subscription and reset-credit reminders use an explicit date within the next seven days. Credit alerts also require a positive credit balance.
- Low-quota observations require at most 15% remaining in a recent recorded snapshot and a detected agent with usable records. The app ignores snapshots with passed or unknown reset times. It uses a maximum age of one hour for session snapshots and one day for weekly snapshots.
- A possible unused-capacity observation requires at least 80% remaining in a recent weekly snapshot, an upcoming weekly reset within 48 hours, and a subscription renewal within seven days. Its purpose is to review plan fit. The app does not encourage consuming quota, estimate financial value from token volume, or consult an AI API.

## Data coverage and limits

- Codex reads uncompressed rollouts under `sessions` and `archived_sessions`, keeps the latest cumulative usage per session, and leaves mixed or unknown models unattributed. Claude Code reads top-level UUID-named project transcripts and sums reported assistant message usage once per message ID. It excludes subagent transcripts. Missing counters stay unavailable, and recorded zeros remain visible.
- Hermes reads one local profile with a supported `sessions` table. It uses per-model usage only where the database provides compatible model rows. Other profiles, unavailable runtimes, and incompatible schemas have no imported metrics. Antigravity keeps PATH detection and manual quota settings while its documented interfaces are under evaluation.
- Model filters use only usage that can be attributed to the selected model. Projects group by working directory, displayed as a stable pseudonym. A monorepo can have several project labels if an agent records different working directories.
- The period filter uses the UTC session start date. The chart shows the last 14 calendar days. Sessions can span days, forked sessions can inherit prior usage, and counter definitions vary by agent. Totals describe the visible local records and cannot be used as a billing ledger or exact daily consumption.
- Codex quotas are historical observations from the default rate-limit bucket across local logs. They cannot distinguish multiple accounts using the same home. Live provider availability, payments, and costs are outside this release.
- Refresh checks source metadata and reuses unchanged results. Codex and Claude read appended bytes after the last complete JSONL record. Restart after manually rewriting a log. A first scan or a changed large Hermes database can take longer.
- Recorded totals may overlap when Hermes ran a bound Codex thread. The dashboard flags explicit matches and leaves the original counters intact. Command detection checks the server process's PATH, so GUI-only installations can be missed.

## Architecture and adapters

Local adapters normalize metadata and counters into the existing `GET /api/dashboard` endpoint. The local API also exposes `/api/agents`, `/api/usage`, `/api/quotas`, `/api/projects`, `/api/recommendation`, `/api/health`, `/api/alerts`, and `/api/compact`. The browser uses native HTML, CSS, and JavaScript. [API reference](docs/api.md) · [Adapter contract](docs/adapters.md) · [Technical audit](docs/audit.md)

## Privacy

The app binds to `127.0.0.1` and has no telemetry. The dashboard and native launcher make no provider requests. Telegram can send selected summaries only when you start its separate, optional sidecar. The dashboard API excludes prompt text, responses, full project paths, account details, and credentials. Use demo mode for public screenshots. The server is intended for one trusted local user. [Security policy](SECURITY.md)

## Contributing

Run the test suite and source checks before opening a pull request:

```sh
npm ci
npm test
npm run check
node scripts/smoke.js
```

GitHub Actions runs synthetic tests and CLI smoke checks on Windows, Linux, and macOS. Native desktop interaction is Windows-only. The maintainer validation used real Codex logs and synthetic Claude Code, Hermes, and Telegram fixtures. Use the [diagnostic procedure](docs/diagnostics.md) to validate an installed agent without sharing personal records.

Read the [contribution guide](CONTRIBUTING.md), [roadmap](ROADMAP.md), and [changelog](CHANGELOG.md). Agent Usage Monitor is licensed under the [MIT License](LICENSE).
