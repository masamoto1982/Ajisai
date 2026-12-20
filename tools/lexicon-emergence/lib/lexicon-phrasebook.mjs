// A generation's inherited lexicon as a phrasebook file, so route B subjects
// reach it through the MCP server's `words` argument instead of pasting its
// definitions into every call.
//
// The pilot's H5 counterexample came from that pasting: a Word was audited by
// expanding its body by hand, and the expansion was not the program that ran.
// Through `words`, the server defines the Words itself and every result's
// `prelude` names each one with the definition that ran, so the grader can
// check that what a subject ran is, by content, the Word the lexicon holds.

import { writeFileSync } from 'node:fs';
import { closure, norm } from './source.mjs';

/**
 * Write `lexicon.entries` to `path` in the phrasebook format — dependencies
 * first, one `DEF` line per Word — and return `{ definitions, names }`: each
 * Word's `DEF` line, checked to define cleanly, and the names in the order
 * written.
 */
export async function writeLexiconPhrasebook(ajisai, lexicon, path) {
  const byName = new Map(lexicon.entries.map((entry) => [norm(entry.name), entry]));
  const ordered = closure(lexicon.entries.map((entry) => entry.name), byName);
  const defs = ordered.map(({ name, body }) => `[ ${body} ] '${name}' DEF`);
  const result = ordered.length ? await ajisai.compute(defs.join('\n')) : { status: 'ok' };
  if (result.status !== 'ok') throw new Error(`the lexicon does not define cleanly: ${result.message}`);
  const definitions = new Map(ordered.map(({ name }, i) => [norm(name), defs[i]]));
  const lines = ['# Inherited lexicon, written by tools/lexicon-emergence for the MCP server\'s `words`.', ...defs];
  writeFileSync(path, `${lines.join('\n')}\n`);
  return { definitions, names: ordered.map(({ name }) => name) };
}

/**
 * Whether a result's `prelude` is the lexicon by content: every Word it names
 * carries the definition the lexicon file holds for it.
 */
export function preludeMatches(prelude, definitions) {
  return (prelude ?? []).every(({ name, definition }) => definitions.get(norm(name)) === definition);
}
