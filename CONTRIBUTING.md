# Contributing

Contributions to the dashboard, documentation, and local data adapters are welcome. Open an issue for a new integration so its data source and privacy implications can be reviewed.

1. Fork the repository and create a branch from `main`.
2. Use Node.js 22 or newer. Run `npm ci`, `npm test`, `npm run check`, and `node scripts/smoke.js`.
3. Verify dashboard updates with `npm run demo` at desktop and mobile widths.
4. Open a pull request explaining the change, how you verified it, and any source or platform limitations.

Build tests with synthetic metadata and counts. Keep real logs, prompts, responses, credentials, and personal paths out of commits, issues, and screenshots. Follow the [adapter contract](docs/adapters.md). Keep unavailable metrics explicit and prefer changes that preserve a dependency-free runtime.

Report security vulnerabilities privately using the [security policy](SECURITY.md).

## Develop an adapter

Identify a documented source and its platform-specific discovery rules. Register the adapter in `src/monitor.js` and map only the required fields to the normalized contract. Test platform path differences, missing data, restart and growing histories, schema incompatibility, and credential exclusion with synthetic data. JSONL adapters can reuse the bounded incremental reader. Include a support-safe diagnostic state and mark unverified real installations in your PR. [Adapter contract](docs/adapters.md) · [Safe diagnosis procedure](docs/diagnostics.md)

Follow the project's [Code of Conduct](CODE_OF_CONDUCT.md).
