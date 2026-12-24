// Ajisai as Rikyu Builder's guest language: the four calls
// `src/rikyu-builder/guest-language.ts` asks of any language, and the
// workbook's shared code, answered by the interpreter
// (`rust/src/interpreter/guest.rs`). Rikyu Builder's common functions and its
// dates and times are given to every formula as Words written in Ajisai
// (`common.ajisai`, `time.ajisai`), as the Lua adapter gives them as Lua
// functions: they are Rikyu Builder's, and Ajisai knows nothing of them. This
// is the one place Rikyu Builder and Ajisai meet; Rikyu Builder imports
// nothing of Ajisai's.

import type { ChartCode, GuestLanguage, GuestValue } from '../../rikyu-builder/guest-language';
import type { AjisaiInterpreter } from '../../wasm-interpreter-types';
import common from './common.ajisai?raw';
import time from './time.ajisai?raw';
import charts from './charts.ajisai?raw';

/**
 * Rikyu Builder's common functions as Ajisai Words, the same names and
 * meanings every guest language is given, each counting from 0 as Ajisai
 * does; then its dates and times: `{ timestamp: s }`, `{ datetime: s }`,
 * `{ date: n }` and `{ time: s }`, none holding a time zone, and a time zone
 * a value of its own, read from a shape (`src/rikyu-builder/time-values.ts`).
 * Seconds stay exact.
 */
export const RIKYU_BUILDER_WORDS = `${common}\n${time}`;

/** The chart code as Ajisai Words, each defined by `'NAME' DEF`. */
export const AJISAI_CHART_CODE: ChartCode = {
    code: charts,
    names: ['NICE-STEP', '_CHART-AXES', 'BAR-CHART', 'LINE-CHART', 'METER'],
    definedIn: (library) => AJISAI_CHART_CODE.names.filter((name) => new RegExp(`'${name}'\\s+DEF(?![\\w-])`, 'iu').test(library))
};

export const ajisaiGuest = (interpreter: AjisaiInterpreter): GuestLanguage => {
    // Every formula has the common functions, whether or not the workbook
    // has shared code.
    interpreter.guest_set_library(RIKYU_BUILDER_WORDS, '');
    return {
        name: 'Ajisai',
        read: (text) => interpreter.guest_read(text),
        evaluate: (text, values) => interpreter.guest_evaluate(text, JSON.stringify(values)) as GuestValue | { error: string },
        rename: (text, replacements) => replacements.size === 0 ? text : interpreter.guest_rename(text, JSON.stringify(Object.fromEntries(replacements))),
        reserved: (name) => interpreter.guest_reserved(name),
        // The workbook's shared code holds the Words its formulas call, so a
        // workbook works out the same wherever it is opened.
        setLibrary: (code) => interpreter.guest_set_library(RIKYU_BUILDER_WORDS, code) ?? null,
        chartCode: AJISAI_CHART_CODE
    };
};
