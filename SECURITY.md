# Security policy

The latest tagged release is the supported version.

Report suspected vulnerabilities privately using [GitHub private vulnerability reporting](https://github.com/itsgabs7/agent-usage-monitor/security/advisories/new). Include the affected version, the behavior you observed, and steps using synthetic data. Avoid sending credentials, raw rollouts, conversation content, or personal paths.

The server binds to IPv4 loopback and has no authentication. Local processes on the same machine can access the API and change settings. Keep it on loopback and avoid publishing it through a tunnel or reverse proxy. The app sends no telemetry or usage records to external services. It stores manual settings in an app-owned local JSON file. Enter plan labels and quota values only. The collector never persists transcript data.
