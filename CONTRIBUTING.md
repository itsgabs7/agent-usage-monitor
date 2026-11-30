# Contributing

Contributions to the dashboard, documentation, and local data adapters are welcome. Open an issue for a new integration so its data source and privacy implications can be reviewed.

1. Fork the repository and create a branch from `main`.
2. Use Node.js 22 or newer. Run `npm ci`, `npm test`, and `npm run check`.
3. Verify dashboard updates with `npm run demo` at desktop and mobile widths.
4. Open a pull request explaining the change, how you verified it, and any source or platform limitations.

Build tests with synthetic metadata and counts. Keep real logs, prompts, responses, credentials, and personal paths out of commits, issues, and screenshots. Follow the [adapter contract](docs/adapters.md). Keep unavailable metrics explicit and prefer changes that preserve a dependency-free runtime.

Report security vulnerabilities privately using the [security policy](SECURITY.md).
