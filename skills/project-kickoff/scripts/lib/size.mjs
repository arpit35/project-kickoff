// How much a run adds to a project, so that its owner hears it before they say yes.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { countLines, isBinary } from './files.mjs';

/** The folders that hold the process; what lies outside them stands among the owner's own files. */
const OF_THE_PROCESS = /^(research|\.claude)\//;

const linesIn = (buffer) => (isBinary(buffer) ? 0 : countLines(buffer.toString('utf8')));

/** `{ files, lines, outside: { files, lines } }` for `[{ path, content }]`: new files, and what is new in the others. */
export function sizeOf(target, written) {
  const size = { files: 0, lines: 0, outside: { files: 0, lines: 0 } };
  for (const { path: file, content } of written) {
    const place = path.join(target, file);
    const isNew = !existsSync(place);
    const lines = linesIn(content) - (isNew ? 0 : linesIn(readFileSync(place)));
    for (const sum of OF_THE_PROCESS.test(file) ? [size] : [size, size.outside]) {
      sum.files += isNew ? 1 : 0;
      sum.lines += lines;
    }
  }
  return size;
}
