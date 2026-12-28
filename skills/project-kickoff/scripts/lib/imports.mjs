// Scripts that import a file which is not there: one that the project does without can be one that another script
// needs, and that script then cannot even start.
import path from 'node:path';

const SCRIPT = /\.[cm]?js$/;
/** At the start of a line, where every script here has it; an import inside a test's sample stands further in. */
const IMPORT = /^(?:import\s+|(?:import|export)\s[\w$*\s{},]*?\sfrom\s+)(['"])(\.{1,2}\/[^'"\n]+)\1/gm;

/** `[{ file, needs }]` for each relative import that leads nowhere. `textOf(file)` may be null; `has(file)` says what is there. */
export function missingImports(files, { textOf, has }) {
  const imports = files
    .filter((file) => SCRIPT.test(file))
    .flatMap((file) =>
      [...(textOf(file) ?? '').matchAll(IMPORT)].map(([, , name]) => ({
        file,
        needs: path.posix.join(path.posix.dirname(file), name),
      })),
    );
  return imports.filter(({ needs }) => !has(needs));
}
