#!/usr/bin/env node
import { startMonitor } from '../src/server.js';
import packageInfo from '../package.json' with { type: 'json' };

const args = process.argv.slice(2);
if (args.length === 0 || (args.length === 1 && args[0] === '--demo')) startMonitor(args);
else if (args.length === 1 && ['--version', '-v'].includes(args[0])) console.log(packageInfo.version);
else if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
  console.log('Usage: agent-usage-monitor [--demo | --version | --help]\nPORT selects the local port (default 4177).');
} else {
  console.error('Unknown argument. Run agent-usage-monitor --help.');
  process.exitCode = 2;
}
