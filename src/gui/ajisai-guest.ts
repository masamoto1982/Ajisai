// Ajisai as Rikyu Builder's guest language (spec/gui-semantics.md, Sheet): the
// four calls `src/rikyu-builder/guest-language.ts` asks of any language, and
// the workbook's shared code,
// answered by the interpreter (`rust/src/interpreter/guest.rs`). This is
// the one place Rikyu Builder and Ajisai meet; Rikyu Builder imports nothing of
// Ajisai's.

import type { GuestLanguage, GuestValue } from '../rikyu-builder/guest-language';
import type { AjisaiInterpreter } from '../wasm-interpreter-types';

export const ajisaiGuest = (interpreter: AjisaiInterpreter): GuestLanguage => ({
    name: 'Ajisai',
    read: (text) => interpreter.guest_read(text),
    evaluate: (text, values) => interpreter.guest_evaluate(text, JSON.stringify(values)) as GuestValue | { error: string },
    rename: (text, replacements) => replacements.size === 0 ? text : interpreter.guest_rename(text, JSON.stringify(Object.fromEntries(replacements))),
    reserved: (name) => interpreter.guest_reserved(name),
    // The workbook's shared code holds the Words its formulas call, so a
    // workbook works out the same wherever it is opened.
    setLibrary: (code) => interpreter.guest_set_library(code) ?? null
});
