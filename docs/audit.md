# v0.4 technical audit

## Security and privacy

- The Node server binds to IPv4 loopback and validates Host, Origin, and browser fetch metadata. Static files and API routes use allowlists. The API assumes a trusted local user, so other processes on the device can read data or change settings.
- The Windows launcher uses a proxy-free, non-redirecting loopback client. It starts Node only when needed, checks service identity and mode, and stops only the server it started. Start-at-sign-in is a per-user opt-in.
- Telegram runs as a separately started process. It accepts four read-only commands from configured user IDs in matching private chats. It reads only its dedicated credential file, keeps the token out of dashboard routes, and refuses HTTP redirects. Polling and outbound messages use only the official Bot API. Native delivery stays local.
- The SQLite adapter uses read-only mode, disables extensions and trusted schema, and selects allowlisted data only. For correlation, SQLite extracts the single documented Codex thread ID from Hermes model metadata. The adapter hashes it immediately and the dashboard omits the binding itself.
- Settings updates use revision checks and atomic replacement. The deployment model remains one writable monitor per settings directory.

## Performance and reliability

- JSONL histories keep a process-local cache of sanitized folding state and byte offsets. Unchanged files require only file metadata checks. Appends are read after the last completed record and checked against bounded prefix and tail fingerprints. Truncations, replacements, or detected edits trigger a full read of the affected file. Removed files are evicted.
- The reader uses bounded byte chunks and a 4 MiB per-record limit. It skips oversized records, resumes at the next newline, and rechecks an incomplete tail on future appends. Compatible records still contribute if another record lacks understood metadata.
- Hermes reuses normalized results while the database and WAL metadata are unchanged. It reads allowlisted rows again when either changes. It uses synchronous built-in SQLite and can be slower on a very large database.
- The server shares in-flight scans across local clients. Cache entries live in memory and are rebuilt after restart. An in-place edit to an older middle segment followed by an append, with both fingerprints unchanged, can evade append detection. Restart the monitor after externally rewriting a history.
- Alert deduplication lasts for the lifetime of the Windows launcher or Telegram process. Restarts can repeat a still-active alert.

## Cross-agent accounting

Hermes can run the Codex app server and store its thread ID. When an explicit binding matches a measured Codex rollout and both sides have totals, the dashboard flags potential overlap. It preserves each source's totals because a thread binding cannot prove that every Hermes token belongs to the same Codex thread. Imported history and independent subprocess delegation may have no supported binding. Models, working directories, and similar token totals are insufficient to deduplicate. Use source filters when comparing potentially shared histories. [Hermes Codex runtime](https://github.com/NousResearch/hermes-agent/blob/main/agent/codex_runtime.py) · [Hermes session docs](https://hermes-agent.nousresearch.com/docs/user-guide/sessions)

## Validation scope

GitHub Actions runs synthetic tests and CLI smoke checks on Windows, Linux, and macOS. SQLite fixtures check live WAL, schema compatibility, overlap, and unchanged database content. JSONL fixtures cover appends, partial records, large records, and removals. Telegram uses mocked transport with fake configuration. The validation machine had real Codex logs. Claude Code and Hermes require an installation-side check for real data, and the diagnostic procedure below prepares a shareable report. [Integration diagnostics](diagnostics.md)
