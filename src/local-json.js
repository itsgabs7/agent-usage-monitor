import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';

export async function readLocalJson(file, { maxBytes, privateFile = false }) {
  const allowed = stats => stats.isFile() && stats.size <= maxBytes
    && (!privateFile || process.platform === 'win32' || ((stats.mode & 0o077) === 0 && stats.uid === process.getuid()));
  const invalid = () => new Error(privateFile ? 'Configuration requires a private file.'
    : 'Configuration requires a regular file within the size limit.');
  const identity = await lstat(file);
  if (!allowed(identity)) throw invalid();
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const current = await handle.stat();
    if (!allowed(current) || current.ino !== identity.ino || current.dev !== identity.dev
      || current.birthtimeMs !== identity.birthtimeMs) throw invalid();
    const buffer = Buffer.allocUnsafe(maxBytes + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length > maxBytes) throw invalid();
    return JSON.parse(buffer.toString('utf8', 0, length));
  } finally {
    await handle.close();
  }
}
