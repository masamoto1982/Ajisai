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

/** What `guest_evaluate` answers: a value or an error, with the number a value is kept by and those of the values sent that are now kept. */
type Answer = (GuestValue | { error: string } | IntegerGrid) & { held?: number; took?: Record<string, number> };

/** A rectangular List of integers as it crosses (A-3): its shape, outermost first, and its numbers in order. */
interface IntegerGrid {
    readonly t: 'list';
    readonly shape: readonly number[];
    readonly ints: readonly number[];
}

/** The List in the shared form that `grid` stands for, each number as a `num` in lowest terms. */
const fromGrid = (grid: IntegerGrid): GuestValue => {
    let at = 0;
    const level = (depth: number): GuestValue => {
        const items: GuestValue[] = new Array(grid.shape[depth]);
        for (let index = 0; index < items.length; index += 1) {
            items[index] = depth + 1 < grid.shape.length ? level(depth + 1) : { t: 'num', n: String(grid.ints[at++]), d: '1' };
        }
        return { t: 'list', items };
    };
    return level(0);
};

/**
 * Values cross by number once Ajisai keeps them (V-05): a List or a Record a
 * formula made is kept by the interpreter, and one made here (a table's) is
 * sent whole once and kept, so every formula after that reads it by its
 * number instead of as JSON to be read afresh. A kept value is let go when
 * Rikyu Builder lets go of it (the garbage collector finalizes its object),
 * and its lossless form and Ajisai's writing of it are asked for only when
 * read (`own`, `exact`).
 */
const keeper = (interpreter: AjisaiInterpreter) => {
    const numbers = new WeakMap<object, number>();
    const finalizer = typeof FinalizationRegistry === 'function'
        ? new FinalizationRegistry<number>((id) => interpreter.guest_release(id))
        : null;
    const keep = (value: object, id: number): void => {
        numbers.set(value, id);
        finalizer?.register(value, id);
    };
    /** `values` as sent: each kept one by its number, each List or Record not yet kept whole and asked to be kept. */
    const sent = (values: Readonly<Record<string, GuestValue>>): string => {
        const out: Record<string, unknown> = {};
        for (const [name, value] of Object.entries(values)) {
            const id = numbers.get(value);
            out[name] = id !== undefined ? { held: id } : (value.t === 'list' || value.t === 'record') && finalizer ? { ...value, keep: true } : value;
        }
        return JSON.stringify(out);
    };
    /** `answer` as Rikyu Builder takes it: what it sent and is now kept noted, a kept value's `own` and `exact` asked for when read. */
    const taken = (answer: Answer, values: Readonly<Record<string, GuestValue>>): GuestValue | { error: string } => {
        const { held, took, ...rest } = answer;
        for (const [name, id] of Object.entries(took ?? {})) {
            const value = values[name];
            if (value) keep(value, id);
            else interpreter.guest_release(id);
        }
        if (held === undefined) return rest as GuestValue | { error: string };
        const value = 'ints' in rest ? fromGrid(rest) : (rest as GuestValue);
        let own: string | undefined;
        let exact: string | undefined;
        Object.defineProperties(value, {
            own: { enumerable: true, get: () => (own ??= interpreter.guest_held_own(held)) },
            exact: { enumerable: true, get: () => (exact ??= interpreter.guest_held_exact(held)) }
        });
        if (finalizer) keep(value, held);
        else {
            // Without finalizers nothing could say when to let go: written out now, and let go.
            void value.own;
            void value.exact;
            interpreter.guest_release(held);
        }
        return value;
    };
    return { sent, taken };
};

/** The Words `code` defines by `'NAME' DEF`, but those it keeps to itself (`_NT_ONE`). */
export const definedWords = (code: string): string[] =>
    [...code.matchAll(/'([^'\s]+)'\s+DEF(?=\s|$)/gu)].map((match) => match[1]!).filter((name) => !name.startsWith('_'));

export const ajisaiGuest = (interpreter: AjisaiInterpreter): GuestLanguage => {
    // Every formula has the common functions, whether or not the workbook
    // has shared code.
    interpreter.guest_set_library(RIKYU_BUILDER_WORDS, '');
    const kept = keeper(interpreter);
    let core: string[] | null = null;
    let shared: string[] = [];
    return {
        name: 'Ajisai',
        read: (text) => interpreter.guest_read(text),
        evaluate: (text, values) => kept.taken(interpreter.guest_evaluate(text, kept.sent(values)) as Answer, values),
        rename: (text, replacements) => replacements.size === 0 ? text : interpreter.guest_rename(text, JSON.stringify(Object.fromEntries(replacements))),
        reserved: (name) => interpreter.guest_reserved(name),
        words: () => {
            core ??= interpreter.collect_core_words_info().map(([name]) => name);
            return [...new Set([...core, ...definedWords(RIKYU_BUILDER_WORDS), ...shared])];
        },
        // The workbook's shared code holds the Words its formulas call, so a
        // workbook works out the same wherever it is opened.
        setLibrary: (code) => {
            shared = definedWords(code);
            return interpreter.guest_set_library(RIKYU_BUILDER_WORDS, code) ?? null;
        },
        chartCode: AJISAI_CHART_CODE
    };
};
