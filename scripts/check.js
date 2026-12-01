import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

let count = 0;
for (const folder of ['bin', 'src', 'public', 'scripts', 'test']) {
  for (const file of readdirSync(folder, { recursive: true }).filter(name => name.endsWith('.js'))) {
    const path = join(folder, file);
    const result = spawnSync(process.execPath, ['--check', path], { stdio: 'inherit' });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exitCode = 1;
    if (/[ \t]+$/m.test(readFileSync(path, 'utf8').replaceAll('\r\n', '\n'))) {
      console.error(path + ': trailing whitespace');
      process.exitCode = 1;
    }
    count++;
  }
}
if (!process.exitCode) console.log('Syntax and whitespace checks passed for ' + count + ' JavaScript files.');
