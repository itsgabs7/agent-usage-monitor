const args = process.argv.slice(2);
if (args.length !== 1 || !['--inspect', '--status-line'].includes(args[0])) {
  console.error('Usage: pipe status line JSON into this script with --inspect or --status-line.');
  process.exitCode = 2;
} else {
  const statusLine = args[0] === '--status-line';
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of process.stdin) {
      size += chunk.length;
      if (size > 65_536) throw new Error('Input limit exceeded');
      chunks.push(chunk);
    }
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (payload?.product !== 'antigravity') throw new Error('Unsupported product');
    // Accept only the bucket ID shown in Google's documented example and typed fields.
    const weekly = payload.quota?.['gemini-weekly'];
    const fraction = weekly?.remaining_fraction;
    const remainingFraction = Number.isFinite(fraction) && fraction >= 0 && fraction <= 1 ? fraction : null;
    const reset = weekly?.reset_time;
    const time = typeof reset === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(reset)
      ? Date.parse(reset) : NaN;
    const resetsAt = Number.isFinite(time) && new Date(time).toISOString().slice(0, 19) === reset.slice(0, 19)
      ? new Date(time).toISOString() : null;
    const disabled = typeof weekly?.disabled === 'boolean' ? weekly.disabled : null;
    const available = disabled !== true && (remainingFraction !== null || resetsAt !== null);
    if (statusLine) {
      console.log('AUM prototype | Weekly quota fields ' + (available ? 'observed' : 'unavailable'));
    } else {
      console.log(JSON.stringify({
        prototype: true, source: 'antigravity-status-line', state: disabled ? 'disabled' : available ? 'observed' : 'unavailable',
        quota: available ? { id: 'gemini-weekly', remainingFraction, resetsAt } : null,
      }));
    }
  } catch {
    console.log('AUM prototype | Invalid or unsupported status line input');
    if (!statusLine) process.exitCode = 1;
  }
}
