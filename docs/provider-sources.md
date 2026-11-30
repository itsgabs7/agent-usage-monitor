# Provider sources

## Codex CLI · implemented

The adapter reads active and archived rollout JSONL. It keeps the latest usable cumulative token snapshot per session and groups by hashed working directory. A named model is attributable only when the recorded model context supports a single model. It also reads local rate-limit snapshots from `token_count` events. The default Codex bucket's 300-minute and 10,080-minute windows populate remaining percentage and reset timestamp when supplied. These are snapshots recorded in local logs, with no account verification, live refresh, or redemption. An ordinary credit balance is distinct from reset credits. [Codex rate-limit display source](https://github.com/openai/codex/blob/main/codex-rs/tui/src/status/rate_limits.rs)

## Claude Code · session adapter implemented

Claude Code stores transcripts in `$CLAUDE_CONFIG_DIR/projects/<project>/<session>.jsonl`, with `~/.claude` as the default config home. The adapter reads top-level UUID-named session files, groups streamed records by assistant message ID, merges reported cumulative fields, and calculates the normalized total once per message. It excludes subagent transcripts and sidechains. Input includes recorded uncached input, cache reads, and cache writes. Forked transcripts and version differences can affect coverage. Sparse and repeated streamed records were verified with synthetic fixtures. [Claude Code session docs](https://code.claude.com/docs/en/how-claude-code-works) · [Configuration docs](https://code.claude.com/docs/en/settings) · [Prompt cache accounting](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)

Claude Code documents an opt-in status line JSON source for rate limits when those fields are available. A future integration could capture only those fields after the user configures a local callback. This release leaves Claude quotas editable manually and leaves the user's Claude configuration untouched. [Claude Code status line](https://code.claude.com/docs/en/statusline#rate-limit-usage)

## Antigravity · research only

Google documents a local status-line callback with model, workspace, transcript path, token counters, and quota buckets. It also documents headless JSON/NDJSON output with usage for a new run, which would run an agent and use its normal authentication. The status-line callback is the better candidate for opt-in capture in a future adapter. The CLI has a built-in `/usage` view for checking values to enter manually. [Status-line schema](https://antigravity.google/docs/cli/statusline/) · [Headless output](https://antigravity.google/docs/cli/headless/) · [Antigravity commands](https://antigravity.google/docs/getting-started?tab=cli)

The Windows validation host had Antigravity state and conversation directories, including `~/.gemini/antigravity/conversations` and `~/.gemini/antigravity-cli/conversations`. Only directory existence was checked. A stable, versioned on-disk usage schema was not established. The documented status line also includes personal fields such as email and transcript paths. A future opt-in callback should project only usage counters, model labels, timestamps, and recognized quota fields before keeping any records.

## Hermes Agent · compatible SQLite session adapter implemented

The adapter opens one profile's `state.db` with Node's read-only SQLite option, disables trusted schema features and loadable extensions, and selects allowlisted columns from ordinary tables. It reads `sessions` and, when compatible, `session_model_usage`. It derives totals from reported uncached input, cache reads and writes, and output, without adding reasoning twice. Session rows that contain only default zero counters and no recorded API calls have unavailable usage.

Windows validation used synthetic rows in a database built from the current upstream DDL. Automated tests also covered a legacy column subset, live WAL reads, incompatible schemas, and unchanged database bytes. No installed Hermes database was present. The adapter scans one selected profile and does not query underlying billing providers for quotas. [Hermes session storage](https://hermes-agent.nousresearch.com/docs/developer-guide/session-storage) · [Upstream SQLite schema](https://github.com/NousResearch/hermes-agent/blob/main/persistence/sqlite/_schema_ddl.py) · [Upstream usage normalization](https://github.com/NousResearch/hermes-agent/blob/main/agent/usage_pricing.py)
