import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';

const chunkSize = 64 * 1024;

async function fingerprint(handle, size) {
  const length = Math.min(size, 256);
  const buffer = Buffer.alloc(length * 2);
  await handle.read(buffer, 0, length, 0);
  await handle.read(buffer, length, length, size - length);
  return createHash('sha256').update(buffer).digest('hex');
}

function statKey(stats) {
  return [stats.dev, stats.ino, stats.birthtimeMs].join(':');
}

export function createJsonlCache({ maxLineBytes = 4 * 1024 * 1024 } = {}) {
  const entries = new Map();

  async function read(path, create, consume, finish) {
    const file = await lstat(path);
    if (!file.isFile()) throw Object.assign(new Error('Source is not a regular file.'), { code: 'EINVAL' });
    const previous = entries.get(path);
    if (previous?.identity === statKey(file) && file.size === previous.size
      && file.mtimeMs === previous.mtimeMs && file.ctimeMs === previous.ctimeMs) return previous.result;
    const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const stats = await handle.stat();
      const identity = statKey(stats);
      if (!stats.isFile() || identity !== statKey(file)) {
        throw Object.assign(new Error('Source changed while opening.'), { code: 'EAGAIN' });
      }
      const same = previous?.identity === identity;
      const { size, mtimeMs, ctimeMs } = stats;
      if (same && size === previous.size && mtimeMs === previous.mtimeMs && ctimeMs === previous.ctimeMs) {
        return previous.result;
      }

      const appended = same && size > previous.size && await fingerprint(handle, previous.size) === previous.signature;
      const state = appended ? previous.state : create();
      let offset = appended ? previous.offset : 0;
      let discard = appended && previous.discard;
      let oversized = appended ? previous.oversized : 0;
      let fragments = [];
      let lineBytes = 0;

      const consumeLine = (segment, ended) => {
        if (!discard && lineBytes + segment.length > maxLineBytes) {
          oversized++;
          discard = true;
          fragments = [];
          lineBytes = 0;
        }
        if (!discard && segment.length) {
          fragments.push(segment);
          lineBytes += segment.length;
        }
        if (!ended) return;
        if (!discard && lineBytes) consume(state, Buffer.concat(fragments, lineBytes).toString('utf8').trimEnd());
        fragments = [];
        lineBytes = 0;
        discard = false;
      };

      for (let position = offset; position < size;) {
        const buffer = Buffer.allocUnsafe(Math.min(chunkSize, size - position));
        const { bytesRead } = await handle.read(buffer, 0, buffer.length, position);
        if (!bytesRead) throw Object.assign(new Error('Source was truncated while reading.'), { code: 'EAGAIN' });
        const data = buffer.subarray(0, bytesRead);
        let start = 0;
        for (let end = data.indexOf(10); end >= 0; end = data.indexOf(10, start)) {
          consumeLine(data.subarray(start, end), true);
          start = end + 1;
          offset = position + start;
        }
        consumeLine(data.subarray(start), false);
        position += bytesRead;
      }

      // Inspect an unterminated final line without committing it. Future writes can
      // complete that same record, and the cached byte offset must still precede it.
      let view = state;
      if (lineBytes) {
        view = structuredClone(state);
        consume(view, Buffer.concat(fragments, lineBytes).toString('utf8').trimEnd());
      }
      if (discard) offset = size;
      const result = finish(view, oversized);
      const signature = await fingerprint(handle, size);
      entries.set(path, { identity, size, mtimeMs, ctimeMs, state, offset, discard, oversized, result, signature });
      return result;
    } catch (error) {
      entries.delete(path);
      throw error;
    } finally {
      await handle.close();
    }
  }

  function retain(paths) {
    for (const path of entries.keys()) if (!paths.has(path)) entries.delete(path);
  }

  return { read, retain };
}
