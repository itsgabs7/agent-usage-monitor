# Fedora beta validation

Use a disposable Fedora VM or a separate user account and a scratch workspace. Test the exact candidate commit. Keep test artifacts outside the checkout. This procedure is pending execution on Fedora with installed agents. GitHub Actions on Ubuntu covers synthetic regressions.

## Runtime and synthetic smoke tests

Run the checks once with Node.js 24 and once with Node.js 22.13 or later in the 22 line. On current Fedora versions, `sudo dnf install nodejs` installs the default Node.js and npm tools. Use the matching versioned Fedora packages or a separately installed official Node.js binary if you need a specific major version. Record the versions actually used. [Fedora Node.js package guide](https://developer.fedoraproject.org/tech/languages/nodejs/nodejs.html) · [Fedora Node.js packages](https://packages.fedoraproject.org/pkgs/nodejs24/)

```sh
git rev-parse --short HEAD
node --version
npm --version
node --input-type=module -e "import {DatabaseSync} from 'node:sqlite'; const db = new DatabaseSync(':memory:'); db.close()"
npm ci --offline --ignore-scripts --no-audit --no-fund
npm test
npm run check
node scripts/smoke.js
```

Use Bash for the remaining commands. Isolate monitor settings in a private temporary directory.

```sh
umask 077
scratch=$(mktemp -d)
export AUM_CONFIG_HOME="$scratch/config"
mkdir -m 700 "$AUM_CONFIG_HOME"
export PORT=4177
npm run demo
```

Open `http://127.0.0.1:4177` in a browser. Confirm the synthetic banner, filters, charts, comparisons, quota selector and session pages, plus a refresh after changing language. Check mobile and keyboard navigation. In the browser network panel verify that session navigation loads a bounded `/api/sessions` response, with no request to `/api/dashboard` or `/api/usage`. Stop demo mode before testing agent installations.

## Installed sources

Start `npm start` from the checkout. Run the commands below from a second terminal in the same Fedora user session. Real-agent calls are optional for any missing account. Mark skipped or blocked cases and the reason.

- **Codex CLI**. Run `codex --version`. Use an existing session from a disposable workspace or record a short session there using your approved account. Run `npm run diagnose -- --agent codex` and refresh after the record is written. Verify session detection, optional model attribution, measured counts where present, and optional quota snapshots. Set `CODEX_HOME` before starting the monitor when the rollout root differs. Compare only with the provider UI or your local records, and record pass/fail.
- **Hermes Agent**. Run `hermes --version` if available. Record one approved scratch session in the profile under test. Set `HERMES_HOME` to the profile containing `state.db`, then run `npm run diagnose -- --agent hermes`. Verify session detection and coverage, and record unsupported schemas as such. Close Hermes and compare the database hash locally before and after repeated monitor scans to check the main database is unchanged. For a separate test with Hermes still running, check that the monitor can read a committed session through WAL when present. If the profile already has an explicit link to a measured Codex thread, confirm the possible-overlap indicator independently of token totals. Do not upload the database, its digest, or sidecars. [Hermes session storage](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/developer-guide/session-storage.md)
- **Claude Code**. Run `claude --version` if available. In the scratch workspace, complete one approved session and run `npm run diagnose -- --agent claude`. Set `CLAUDE_CONFIG_DIR` when necessary. Confirm session and model rows when exposed, that refreshing without new output does not inflate totals, and that a subsequent assistant response changes counters when reported. Record whether cache counters were present, with no raw JSONL.
- **First-run and source states**. With the monitor stopped, point all three supported sources at separate empty temporary locations and restart. Confirm the per-agent setup instructions and unavailable totals. On the real sources, compare the stale status with the configured stale-alert age and the last observed timestamp. If all records are recent, use a dated synthetic fixture to exercise the UI. Report schema incompatibility as seen or not observed. Avoid changing a real database to force it.

The diagnostic command emits allowlisted version, detection, state and coverage counts. Confirm its output before sharing and prefer the summary template below. Agent executable detection and log availability are separate.

## Antigravity status line prototype

First check the synthetic contract.

```sh
printf '%s\n' '{"product":"antigravity","quota":{"gemini-weekly":{"remaining_fraction":0.75,"reset_time":"2027-01-01T00:00:00Z"}}}' \
  | node scripts/antigravity-statusline.js --inspect
```

For real verification, use a disposable Fedora account or VM with your authorized Antigravity CLI setup. Leave your usual status line and configuration alone. In the disposable account, follow Google's status line documentation and set its `statusLine.command` to the absolute path of Node and of the prototype, for example:

```json
{
  "statusLine": {
    "type": "command",
    "command": "/usr/bin/node '/absolute/path/to/scripts/antigravity-statusline.js' --status-line",
    "enabled": true
  }
}
```

Keep other test-account settings intact and restore just the previous status line value after the check. Start the CLI, observe the prototype string, and use a disposable session if it is needed to populate quotas. Record whether the callback ran and whether documented fields were observed, unavailable, or rejected. The status line deliberately outputs only the observation state. Do not log, tee, print, or export its raw stdin. The prototype is offline, writes no files, and is separate from the dashboard. The dashboard uses manual Antigravity quotas during validation. [Google Antigravity CLI status line](https://antigravity.google/docs/cli/statusline/)

## Telegram

Use a dedicated bot and two controlled private test accounts. Work in a scratch agent session or isolated synthetic adapter fixtures presented through normal local mode. Make an owner-only `telegram.local.json` in `AUM_CONFIG_HOME` using [the sidecar instructions](docs/notifications.md); keep the token and numeric IDs out of shell arguments, terminal logs and evidence. Run `chmod 600 "$AUM_CONFIG_HOME/telegram.local.json"` and `npm run telegram -- --check`. Confirm the offline check accepts the valid file and rejects a temporary synthetic config with wider permissions.

With the monitor serving in local mode, run `npm run telegram` in a second terminal with the same `AUM_CONFIG_HOME` and `PORT`. From the allowlisted account, check `/status`, `/usage`, `/quotas`, and `/projects`. Verify no response from the other private account or from a group. Enable one disposable alert, check one delivery during the sidecar process lifetime, then stop it and remove the test bot credentials. Record pass/fail only. Telegram is a network-connected opt-in; messages are sent to Telegram when enabled.

## Performance and collection

Obtain and extract the [v0.4.1 portable ZIP](https://github.com/itsgabs7/agent-usage-monitor/releases/tag/v0.4.1) into a scratch directory. Verify it with `sha256sum -c SHA256SUMS.txt` first, keeping the ZIP and checksum in the same directory. Benchmark the current branch using the extracted folder as the baseline:

```sh
npm run benchmark -- --baseline "$scratch/agent-usage-monitor-v0.4.1"
node --test test/cache.test.js test/hermes.test.js
```

For actual collection timing, start the local server against the disposable or approved agent roots, with no dashboard tab auto-refreshing. Record cold and five warm times. Restart the server for another cold run. Measure one more request after recording a new test session and check that it appears.

```sh
for run in 1 2 3 4 5 6; do
  curl -fsS -o /dev/null -w 'seconds=%{time_total} bytes=%{size_download}\n' \
    "http://127.0.0.1:$PORT/api/overview"
done
```

Keep actual session data local. Time and output length are adequate for the collection report. The synthetic benchmark isolates HTTP serialization and filtering overhead with a pre-generated in-memory dataset and reports a different measurement.

## Offline CLI package lifecycle

Run from the candidate checkout with the same scratch directory. These commands use only local tarballs and an isolated npm prefix.

```sh
mkdir "$scratch/pack" "$scratch/npm-prefix" "$scratch/update"
npm pack --offline --ignore-scripts --pack-destination "$scratch/pack"
base_tgz="$scratch/pack/itsgabs7-agent-usage-monitor-0.5.0-beta.0.tgz"
npm install -g --prefix "$scratch/npm-prefix" --offline --ignore-scripts --no-audit --no-fund "$base_tgz"
cli="$scratch/npm-prefix/bin/agent-usage-monitor"
"$cli" --version
"$cli" --help
"$cli" --demo
```

Open the dashboard at `127.0.0.1:4177` and stop it before upgrading. For a throwaway update, extract the candidate tarball into the scratch folder and create a new version there. Leave the checkout version untouched.

```sh
tar -xzf "$base_tgz" -C "$scratch/update"
(cd "$scratch/update/package" && npm version 0.5.0-beta.1 --no-git-tag-version --ignore-scripts \
  && npm pack --offline --ignore-scripts --pack-destination "$scratch/pack")
npm install -g --prefix "$scratch/npm-prefix" --offline --ignore-scripts --no-audit --no-fund \
  "$scratch/pack/itsgabs7-agent-usage-monitor-0.5.0-beta.1.tgz"
test "$("$cli" --version)" = '0.5.0-beta.1'
npm uninstall -g --prefix "$scratch/npm-prefix" --offline --ignore-scripts @itsgabs7/agent-usage-monitor
test ! -e "$cli"
test -d "$AUM_CONFIG_HOME"
```

## Local security and evidence

- Check `ss -ltn "sport = :$PORT"` on the running monitor. Expect only `127.0.0.1` for its listener. Confirm the normal health request succeeds and a request with `Origin: https://example.invalid` is rejected locally with 403.
- With Telegram stopped, examine established connections for the monitor PID locally using `ss -tpn`. Verify that the monitor works with the disposable VM disconnected from external networking after agent records have been written. The agent's own network behavior is outside this check.
- Inspect actual HTTP responses on the test machine for absence of raw messages, prompts, paths, and credentials. Share the result of the check only. Use the synthetic demo for any screenshot.
- Keep private config readable by the tester only. Stop all test processes, remove the scratch artifacts you created (including the temporary token file), and keep only your sanitized report.

Report the candidate short SHA, Fedora version and architecture, Node/npm and provider versions, dataset type (synthetic or real), result (pass/fail/skipped), diagnostic source state, broad observations, timing/size summaries and any reproduction using synthetic data. Omit account identifiers, credential values, filesystem paths, session and project identifiers, databases, logs, and raw API/status line responses. A real-provider pass requires a compatible installed provider with an observed result. Keep v0.5.0 unreleased until the real environment checks are reviewed.
