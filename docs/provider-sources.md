# Provider sources

## Codex CLI · implemented

The adapter reads active and archived rollout JSONL. It keeps the latest usable cumulative token snapshot per session and groups by hashed working directory. A named model is attributable only when the recorded model context supports a single model. It also reads local rate-limit snapshots from `token_count` events. The default Codex bucket's 300-minute and 10,080-minute windows populate remaining percentage and reset timestamp when supplied. These are snapshots recorded in local logs, with no account verification, live refresh, or redemption. An ordinary credit balance is distinct from reset credits. [Codex rate-limit display source](https://github.com/openai/codex/blob/main/codex-rs/tui/src/status/rate_limits.rs)

## Claude Code · session adapter implemented

Claude Code stores transcripts in `$CLAUDE_CONFIG_DIR/projects/<project>/<session>.jsonl`, with `~/.claude` as the default config home. The adapter reads top-level UUID-named session files within each project, deduplicates assistant message IDs within a session, and uses the reported usage fields. It excludes subagent transcripts and sidechains. Input includes recorded uncached input, cache reads, and cache writes. Forked transcripts and version differences can affect coverage. [Claude Code session docs](https://code.claude.com/docs/en/how-claude-code-works) · [Configuration docs](https://code.claude.com/docs/en/settings) · [Prompt cache accounting](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)

Claude Code documents an opt-in status line JSON source for rate limits when those fields are available. A future integration could capture only those fields after the user configures a local callback. This release leaves Claude quotas editable manually and leaves the user's Claude configuration untouched. [Claude Code status line](https://code.claude.com/docs/en/statusline#rate-limit-usage)

## Antigravity · research only

Google documents a local status-line callback with model, workspace, transcript path, token counters, and quota buckets. It also documents headless JSON/NDJSON output with usage for a new run, which would run an agent and use its normal authentication. The status-line callback is the better candidate for opt-in capture in a future adapter. The CLI has a built-in `/usage` view for checking values to enter manually. [Status-line schema](https://antigravity.google/docs/cli/statusline/) · [Headless output](https://antigravity.google/docs/cli/headless/) · [Antigravity commands](https://antigravity.google/docs/getting-started?tab=cli)

The Windows validation host had Antigravity state and conversation directories, including `~/.gemini/antigravity/conversations` and `~/.gemini/antigravity-cli/conversations`. Only directory existence was checked. A stable, versioned on-disk usage schema was not established. Reading internal storage or connecting to undocumented daemon endpoints is outside this release.

## Hermes Agent · research only

The documented session database is `state.db` under `HERMES_HOME`, typically `~/.hermes` on macOS/Linux and `%LOCALAPPDATA%/hermes` on Windows. Its `sessions` table exposes timestamps, model, and token counters. The database also contains conversation content and account-related metadata. A viable adapter would use read-only SQLite and explicitly select only usage columns. It needs fixtures for schema versions, profiles, and WAL access. No local Hermes database was present on the validation host. Hermes can route to different upstream providers, so account quotas need provider-specific sources. [Hermes session storage](https://hermes-agent.nousresearch.com/docs/developer-guide/session-storage)
