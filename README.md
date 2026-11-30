# Agent Usage Monitor

Agent Usage Monitor is a local dashboard for developers who use AI coding agents and want to see their recorded sessions and token usage in one place. It runs on your machine with Node.js and has zero third-party runtime dependencies.

![Agent Usage Monitor dashboard showing clearly labeled synthetic sessions, token history, and agent source status](docs/dashboard.png)

*Screenshot of the running app in synthetic demo mode.*

## Quick start

Install Node.js 22 or newer, then run:

```sh
git clone https://github.com/itsgabs7/agent-usage-monitor.git
cd agent-usage-monitor
npm start
```

Open `http://127.0.0.1:4177` in your browser. The app requires no package installation or build. You can also download and extract the source archive from the [release](https://github.com/itsgabs7/agent-usage-monitor/releases/tag/v0.1.0).

The monitor uses `CODEX_HOME` when set and otherwise looks in `~/.codex`. Start it from the same environment as Codex CLI, especially when using WSL or a custom home. Use **Refresh data** after Codex has written a session. Set the `PORT` environment variable before starting the app if port 4177 is in use. Press Ctrl+C to stop it.

To explore with synthetic records, stop the local server and run:

```sh
npm run demo
```

Demo mode reads neither agent logs nor executable paths.

## What the dashboard shows

- Recorded Codex sessions and reported token totals, with input and output counters when available.
- The number of sessions with token totals, log read issues, and availability of agent commands.
- An interactive 14-day chart grouped by UTC session start date. Select a day to see its recorded tokens and session coverage.
- Paginated session history, manual rescanning, and a responsive dashboard.

| Agent | Command detection on PATH | Usage adapter |
| --- | --- | --- |
| Codex CLI | `codex` | Local active and archived rollouts |
| Claude Code | `claude` | Planned |
| Antigravity | `antigravity`, `agy` | Planned |
| Hermes Agent | `hermes` | Planned |

## Data coverage and limits

- The Codex adapter reads uncompressed `rollout-*.jsonl` files in `sessions` and `archived_sessions` under the Codex home. It expects session metadata and the Codex `token_count` event format. Future format changes and logs in other locations may reduce coverage.
- The collector keeps the latest usable cumulative snapshot in each log and deduplicates copies of the same session. Missing counters stay unavailable. A recorded zero is displayed as zero.
- The all-time token total reflects the available snapshots for local sessions. Sessions can span days, and the chart attributes each whole snapshot to its session start date. These figures do not represent a billing ledger or exact daily consumption. Forked sessions may carry inherited counters.
- The provider limits panel marks quota allowances, remaining usage, and reset times as unavailable. Costs and live service availability are outside the current integration. Command detection checks only the server process's PATH, so GUI-only installations and unlisted binaries can be missed.
- Refresh rescans local files. The scan may take longer with large histories. The monitor has no database, background polling, or remote access.

## Architecture and adapters

```text
Codex rollouts → Codex adapter → normalized dashboard → loopback HTTP → browser
                          PATH command detection ↗
```

- `src/adapters/codex.js` reads local session metadata and token counters.
- `src/monitor.js` registers agents and adapters, checks PATH, and assembles the dashboard.
- `src/server.js` serves static assets and `GET /api/dashboard` on loopback.
- `public/` contains the dashboard's HTML, CSS, and JavaScript.

To develop an adapter, add a module under `src/adapters/` with an `id` and an async `collect(options)` method returning `{ sessions, diagnostics }`. Emit normalized sessions shaped as `{ id, agent, startedAt, usageAt, usage }` with a pseudonymous session ID and UTC timestamps. Use a null usage timestamp or numeric counter when the source does not supply it. The usage object accepts `total`, `input`, `output`, `cached`, and `reasoning` or can be null. Return diagnostics with `sourceFound`, `files`, and `skipped`, register the adapter in `src/monitor.js`, and add tests with synthetic records. Derive counters only from documented or verified local fields.

## Privacy

The app runs on `127.0.0.1` and does not contact external servers, load remote assets, or store results on disk. Its API returns aggregate metadata, pseudonymous session IDs, timestamps, and token counters. The collector scans Codex rollout files but does not retain or expose prompt text, responses, project paths, account details, or credentials. Do not share live API responses or screenshots if your usage patterns are sensitive. See [SECURITY.md](SECURITY.md).

## Contributing

Run the test suite and source checks before opening a pull request:

```sh
npm ci
npm test
npm run check
```

Read the [contribution guide](CONTRIBUTING.md), [roadmap](ROADMAP.md), and [changelog](CHANGELOG.md). Agent Usage Monitor is licensed under the [MIT License](LICENSE).
