# Diagnose an integration safely

The diagnostic command reports static source names, compatibility state, command detection, and counts of sessions, files, and read issues. It omits paths, timestamps, token totals, account names, credentials, and transcript content.

```sh
npm run diagnose -- --agent hermes
npm run diagnose -- --agent claude
npm run diagnose
```

In Windows PowerShell use `npm.cmd` in place of `npm`. Run the monitor and the agent in the same environment. In particular, run inside WSL if the agent writes there.

## Hermes Agent

1. In an existing Hermes installation, choose a profile with a recorded session. The monitor defaults to `%LOCALAPPDATA%\hermes` on Windows or `~/.hermes` on Linux and macOS. Set `HERMES_HOME` for another profile.
2. Use a Node release with built-in read-only SQLite. Run the Hermes diagnostic and open the dashboard's **Agent sources** section.
3. Compare the recorded session count and sample usage with the agent's own local history or insights. Models and counters can differ by installed Hermes schema.
4. To evaluate potential Hermes/Codex overlap, run the diagnostic without an agent filter. It reports only the number of explicit matched bindings.

## Claude Code

1. Use an installation with a recorded local session and run the command in the same environment. Set `CLAUDE_CONFIG_DIR` if Claude uses a custom directory.
2. If the source is present but totals are unavailable, confirm the history is saved in top-level project JSONL and the session recorded at least one assistant response with usage.
3. Compare a session with your local view before sharing any result. Subagent or remote sessions can fall outside the supported transcript scope.

## Share a compatibility report

Use the compatibility issue template. Include the diagnostic output, OS, agent version, and a small synthetic sample recreating the shape where possible. Inspect the report before sharing. Keep transcripts, SQLite files and sidecars, exact timestamps, project paths, credentials, and screenshots of real activity private. Report security vulnerabilities through the private channel. [Security policy](../SECURITY.md)

## Recover a settings save

If another monitor is saving, wait and retry. Reload Settings after an obsolete revision. If the lock persists after a forced shutdown, first stop every monitor that uses the same configuration directory. Remove only `.settings.lock` from that directory, then restart and try again. The lock is separate from `settings.json`, which contains your saved settings.

Settings must be a regular JSON file no larger than 64 KiB. If the file itself is invalid, back it up and inspect it locally before replacing it. The monitor leaves it untouched for recovery.
