# Product readiness review

The best next step is a small, opt-in beta for people who already use Codex, Claude Code, or Hermes and want a local overview of sessions, quota availability, and resets. Stabilize first-run installation and validate real integrations before building additional desktop packages. This review concerns v0.4.0 and the local fixes described below. No release, public package, or launch announcement was created.

## Technical findings

| Impact | Finding and evidence | Disposition |
| --- | --- | --- |
| High integrity | Two settings stores writing to the same directory both accepted revision 0 in a controlled reproduction. Both writes succeeded, and the final file retained only one provider. The previous per-store queue could not coordinate separate processes. | Fixed. Saves take an exclusive file lock before reading the revision and replacing the file. A competing writer gets HTTP 409 and can retry after reloading. |
| High availability within the local filesystem | The settings reader accepted oversized JSON and followed links. An unexpected nonregular or continuously producing file could keep configuration-dependent requests from completing. Telegram checked path metadata before reading rather than checking the opened object. | Fixed. A shared reader accepts only regular files, checks the opened file identity and bounds actual bytes read. Settings allow up to 64 KiB and Telegram up to 4 KiB. On POSIX the Telegram check also verifies owner and private permissions. Invalid settings stay intact. |
| Medium UX | Leaving Settings silently discarded unsaved edits, even though the form preserved drafts while switching between providers. | Fixed. The page uses the browser's unsaved-changes prompt for both forms and clears it after their respective saves. |
| Medium performance | Dashboard and usage endpoints return entire session histories. A local fixture of 20,000 synthetic sessions produced a 7,327,353-byte `/api/usage` response. The browser renders every comparison group and offers history pagination only after downloading the full history. | Preserve the current API. Add an opt-in bounded history query and aggregate-only response if larger-beta workloads warrant it. |
| Medium performance | SQLite reads are synchronous when Hermes data changes. A slow or large database can temporarily stall all endpoints in the Node process. Separate refresh endpoints can also cause successive scans when their requests miss the shared in-flight scan. | Benchmark on a real Fedora installation. Consider a worker or reusing an explicit snapshot only if measured responsiveness warrants it. |
| Medium accounting | An explicit Hermes-to-Codex binding can flag overlap, but duplicates can remain where the sources have no common ID. Codex/Claude metrics and cached Hermes readings also inherit format and timestamp limits. | Keep provenance and the overlap warning. Avoid deduplication based on similar times, project names, or counters. Verify resumed, forked, and multi-model histories in beta. |
| Medium onboarding | A cold start, a missing source, a stale source, and an incompatible source have different remedies. The empty state provides basic setup, but users still have to find the right path override and diagnostic command. Settings reports errors in a page-level alert without field focus. | Prioritize a short per-agent help link and an installation troubleshooting path. |
| Accessibility | The dashboard and settings lack a skip link. The chart has a native keyboard-select alternative. Usage filters are transient, so a view cannot be shared as a deep link. | Add skip links and focus behavior before a broader launch. Treat persistent filters as optional. |
| Scope boundary | The loopback API rejects foreign Host and Origin values and checks browser fetch metadata. Local processes can still read data and update settings. Telegram uses a separate, explicitly started process with numeric private-chat allowlisting and a plaintext local token. Windows file ACLs are the user's responsibility. | Keep local-only transport and document the trusted-device boundary. Avoid exposing the service through tunnels or proxies. Do not expand the API's authorization model without a demonstrated deployment requirement. |

Relevant implementation points include `src/settings.js` for revisions, `src/local-json.js` for file policy, `src/server.js` for loopback and request policy, `src/telegram.js` for the allowed command and recipient boundary, and `public/dashboard.js` for comparison rendering. A forced termination can leave an exclusive settings lock. Recovery is documented without automatic lock stealing. Current adapters retain the read-only Hermes approach and process-local JSONL cache.

### Evidence and scope

- The Windows suite passed with 39 automated tests, including regression tests for concurrent writes and oversized settings. Browser checks covered demo navigation, first-run onboarding, recoverable dashboard errors, mobile widths of 320 and 390 px, and the draft guard for both forms.
- A locally packed npm tarball installed offline into an isolated project and passed the included HTTP smoke test. The shipped package shape has no `bin` field. This was an artifact test, with no registry publication.
- The prior v0.4.0 release CI covered Windows, Ubuntu, and macOS. Those results predate the local readiness fixes. A Fedora Workstation test, real Hermes and Claude Code sessions, a live Telegram bot, and an installed Antigravity status callback remain unvalidated in this review.
- Telegram tests continued to use a mocked transport. The audit did not log real tokens, inspect private provider endpoints, or run third-party packages.

## Competitive review

The comparison uses first-party repositories and documentation. It covers published features and positioning, and does not infer adoption or feature quality from repository activity.

| Open-source project | Product strength | Implication |
| --- | --- | --- |
| [ccusage](https://github.com/ccusage/ccusage) | Terminal-first token and cost reports, multiple sources, pricing controls, and a documented offline mode. | A better benchmark for command-line reporting. Agent Usage Monitor's stronger fit is a persistent dashboard that combines source diagnostics, quotas, and reset reminders. |
| [CodexBar](https://github.com/steipete/CodexBar) | Menubar and desktop/CLI surfaces with broad provider quota coverage and several source strategies. | Competing on breadth of live quotas is expensive. Some Antigravity strategies use internal protocols and are outside this project's integration policy. [CodexBar Antigravity notes](https://github.com/steipete/CodexBar/blob/main/docs/antigravity.md) |
| [TokenTelemetry](https://github.com/VasiHemanth/tokentelemetry) | Local dashboards with dedicated Hermes observability, budgets, plan limits, and event or trace details. | Hermes support and local operation are shared capabilities. Focus this project's interface on operational quota, reset schedules, and source confidence. |
| [Splitrail](https://github.com/Piebald-AI/splitrail) | Cross-platform binaries, a loopback web dashboard with filters, and optional cloud aggregation. | A direct benchmark for installation without Node. An easy download matters more than another chart in the next version. |

The defensible position is the **combination** of a diagnostic-oriented loopback dashboard, a lightweight Windows tray, a documented automation API, explicit provenance for recorded, manual, or estimated quota values, and an opt-in Telegram bridge. The base app has no third-party runtime dependency or built-in telemetry. It reads allowlisted metadata and avoids storing prompts and responses. This is a fit for independent developers who want understandable quota information with a small trust surface. Validate that positioning with external users before calling it a market advantage.

## Authorized Antigravity sources

| Source | What it supports | Decision |
| --- | --- | --- |
| Documented `statusLine` callback | Google pipes a JSON snapshot to a user-configured local command. The payload can contain model, context usage, quota buckets, timestamps, and user/project identifiers. | Best candidate for an explicit, read-only pilot. [Google status line documentation](https://antigravity.google/docs/cli/statusline/) |
| `/usage` | Official terminal view for quota consumption. | Use as the human reference and manual fallback. No stable unattended quota API was established in the reviewed docs. [Google usage command](https://antigravity.google/docs/cli/commands/usage) |
| Documented headless JSON/NDJSON | Machine-readable output for a user-triggered run, including usage. | Consider for deliberate imports later. A monitor should avoid launching prompts just to refresh metrics. [Google headless mode](https://antigravity.google/docs/cli/headless/) |
| Internal client/daemon storage and endpoints | Other projects describe strategies for these sources. | Outside the approved integration scope. Keep sandbox and network settings intact. |

Pilot only after testing the installed CLI with explicit permission. The user supplies the callback without overwriting an existing status-line setup. Filter at ingestion and retain only known bucket IDs, documented numeric fields, and the receipt time. Distinguish a missing value from a disabled bucket, preserve unknown units as unavailable, and keep reset times separate from verified reset events. Exclude email, project paths, raw payloads, transcript references, credentials, and content. Exercise missing, disabled, outdated, duplicated, and future-version snapshots before enabling the adapter. The audit did not configure or run the callback.

## Real installation validation

Use a private test workspace, a dedicated local configuration directory for the monitor, and an account already authorized to use the agent. Keep actual transcripts, database files, and identifiers on the machine. Use [safe integration diagnostics](diagnostics.md) for shareable output.

| Agent | Test procedure | Acceptance |
| --- | --- | --- |
| Hermes | Run `npm run diagnose -- --agent hermes` with the expected `HERMES_HOME`. Compare a new local session against `hermes sessions list` and its local usage view, then resume it and refresh while the live database is open. Try a second profile and the missing-source path. If the operator already uses the Codex runtime, compare with the Codex source and inspect the overlap warning. | Session appears, a second refresh preserves measured totals, the resume is reflected, and unsupported sources get a usable diagnostic. Check read-only behavior against a closed synthetic copy rather than comparing hashes while Hermes is writing to its live database. |
| Claude Code | Run `npm run diagnose -- --agent claude` from the same environment as the CLI. Record one approved short session in a disposable project. Refresh after the first response, resume with another response, and repeat with a custom `CLAUDE_CONFIG_DIR` or an additional model if available. Compare only to locally recorded usage for the same session. | Complete messages count once, repeated refreshes remain stable, and subagent or absent usage is reported within its documented coverage. Account quota displays are a separate metric. |

Record OS, Node and agent versions, supported cases, pass/fail, and a minimized synthetic reproduction for any defect. Keep exact local usage and private identifiers out of issue reports. An operator may skip sending a model request and use an existing approved session.

### Fedora plan

Use a clean Fedora Workstation VM or system with SELinux enforcing and the standard firewall policy. Start with Fedora 44 and its packaged Node.js 24, which has a verified Fedora package entry. Test the current supported release as a second target when capacity allows. Save the OS, architecture, Node version, browser and SELinux status in the test record. [Fedora Workstation](https://fedoraproject.org/workstation/download/) · [Fedora Node.js 24 package](https://packages.fedoraproject.org/pkgs/nodejs24/nodejs24/)

1. Install the distro Node runtime and npm in the VM. Check that `node --version`, `npm --version`, and `require('node:sqlite')` work in that environment.
2. Verify and extract the release ZIP into a home folder containing spaces. With the network disconnected after installation, run `npm ci --offline --ignore-scripts --no-audit --no-fund`, `npm test`, `npm run check`, and `node scripts/smoke.js`.
3. Start `npm start` as a normal user. Verify with `ss -ltn` that the listener is on `127.0.0.1`, and verify HTTP health and dashboard behavior in Firefox. Test no-source and port-in-use behavior.
4. Exercise the two real-agent procedures, locale switching, hidden-tab refresh, a restart, and settings write conflicts. Include a regular config file, a symbolic link, and Telegram permission rejection using a fake token. Try a source outside the default directory and a live Hermes WAL without weakening permissions.
5. Keep egress disabled for dashboard/demo checks. Treat a dedicated bot test as a separate, explicitly opted-in leaf test. Fedora support is pending until this record exists.

## Distribution and launch

| Channel | Proposed order | Validation gate |
| --- | --- | --- |
| GitHub ZIP with checksum | Start here. The existing ZIP has a checksum and the Windows launcher. Add a concise first-run guide and distinguish demo from real collection. | Use clean Windows and Fedora test accounts, instructions from scratch, and document Windows script-policy behavior. Evaluate signing separately. |
| npm | First candidate for a one-command launch when Node is installed. The unscoped registry name `agent-usage-monitor` already exists and does not point to this repository in the checked metadata. The scoped name `@itsgabs7/agent-usage-monitor` returned 404 at audit time. Confirm control of the corresponding npm namespace before relying on it. | Add a minimal `bin` entry and test the exact scoped package shape from a local tarball, including Windows shims, startup from another working directory, shutdown, upgrade and uninstall. Then evaluate trusted publishing and provenance. [Existing registry package](https://www.npmjs.com/package/agent-usage-monitor) · [npm bin configuration](https://docs.npmjs.com/cli/v11/configuring-npm/package-json/#bin) · [Trusted publishing](https://docs.npmjs.com/trusted-publishers/) |
| WinGet | Defer until the Windows launch path, Node dependency, and installer or portable entry point are stable. The release ZIP is a product artifact, with no validated WinGet manifest yet. | Pin URL and SHA-256. Test manifest validation, non-admin installation, launch, update, uninstall, and the tray's startup setting in a clean Windows VM. Submit only after those checks. [WinGet manifests](https://learn.microsoft.com/en-us/windows/package-manager/package/manifest) |
| Homebrew | Later, test a project tap with a formula around a verified CLI and source archive. The current macOS deliverable is the web app. A cask would make sense after a native app bundle exists. | Test the formula locally on macOS and verify a supported Node dependency, launch outside the repository, upgrade, uninstall, and retained user settings. [Homebrew tap guide](https://docs.brew.sh/How-to-Create-and-Maintain-a-Tap) |

### Public launch checklist

- [x] Document scope, trust boundaries, support paths, and the open-source comparison.
- [x] Production-critical configuration paths have regression tests.
- [ ] Collect real Hermes, Claude Code, and Fedora validation records with redacted evidence.
- [ ] Have a small opt-in group try a fresh install, find their first session, and identify one recorded or unavailable quota without assistance.
- [ ] Confirm download links, SHA-256, clean upgrade and rollback, browser keyboard access, and a clear recovery path for a port conflict or settings lock.
- [ ] Publish support guidance, a short demo with synthetic data, and a feature matrix that labels unvalidated integrations.
- [ ] Check outreach rules in each community before posting. Use project discussions and relevant self-hosted developer communities, with no automated unsolicited outreach.
- [ ] Review opt-in responses for installation completion, first useful observation, recurring use, and repeated failure categories. Treat these as feedback criteria, with no built-in tracking.

The first cohort should be independent developers who already switch between Codex, Claude Code, and Hermes, especially Windows or Linux users who value a small local install. Invite them to try a single task and submit the existing compatibility report. Start with private or opt-in feedback and widen outreach after repeated install blockers are resolved.

## Proposed scope for v0.5.0

1. **Prove the current integrations.** Complete the Fedora, Hermes and Claude Code runs. Fix reproductions and keep a documented support matrix.
2. **Make onboarding diagnosable.** Ship focused help for source detection, empty or outdated data, port errors, and recovery. Add keyboard skip links and validate settings errors on mobile.
3. **Test one easier install path.** Keep the ZIP as the default while testing a scoped npm CLI as a local tarball. Reassess after external installation trials. Defer WinGet and Homebrew submissions.
4. **Pilot Antigravity behind explicit opt-in.** Include it only if the documented status-line callback passes real tests, ignores sensitive fields, and falls back to manual quotas cleanly.
5. **Measure before expanding the architecture.** Use beta-sized histories to set a budget for startup time, response size, and UI responsiveness. Consider paging or aggregate endpoints first if the existing response size limits real usage.

Release criteria are passed regression and platform tests, real integration evidence, documented recovery and privacy boundaries, and a validated installation path. This review does not start the v0.5.0 feature branch or authorize package publication.
