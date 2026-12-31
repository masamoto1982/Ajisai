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
import lists from './lists.ajisai?raw';
import charts from './charts.ajisai?raw';

/**
 * Rikyu Builder's common functions as Ajisai Words, the same names and
 * meanings every guest language is given, each counting from 0 as Ajisai
 * does; then its dates and times: `{ timestamp: s }`, `{ datetime: s }`,
 * `{ date: n }` and `{ time: s }`, none holding a time zone, and a time zone
 * a value of its own, read from a shape (`src/rikyu-builder/time-values.ts`).
 * Seconds stay exact.
 */
export const RIKYU_BUILDER_WORDS = `${common}\n${time}\n${lists}`;

/** The chart code as Ajisai Words, each defined by `'NAME' DEF`. */
export const AJISAI_CHART_CODE: ChartCode = {
    code: charts,
    names: ['NICE-STEP', '_CHART-AXES', 'BAR-CHART', 'LINE-CHART', 'METER'],
    definedIn: (library) => AJISAI_CHART_CODE.names.filter((name) => new RegExp(`'${name}'\\s+DEF(?![\\w-])`, 'iu').test(library))
};

/** What `guest_evaluate` answers: a value or an error, with the number a value is kept by and those of the values sent that are now kept. */
type Answer = (GuestValue | { error: string } | NumberGrid) & { held?: number; took?: Record<string, number> };

/**
 * A rectangular List of numbers as it crosses: its shape, outermost first,
 * and its numbers in order, integers as `ints` (A-3), else each as its
 * numerator in `nums` over its denominator in `dens`, already in lowest terms.
 */
type NumberGrid = { readonly t: 'list'; readonly shape: readonly number[] } & (
    | { readonly ints: readonly number[] }
    | { readonly nums: readonly number[]; readonly dens: readonly number[] }
);

const isGrid = (answer: object): answer is NumberGrid => 'shape' in answer;

/** The List in the shared form that `grid` stands for, each number as a `num` in lowest terms. */
const fromGrid = (grid: NumberGrid): GuestValue => {
    let at = 0;
    const number: () => GuestValue = 'ints' in grid
        ? () => ({ t: 'num', n: String(grid.ints[at++]), d: '1' })
        : () => {
            const value: GuestValue = { t: 'num', n: String(grid.nums[at]), d: String(grid.dens[at]) };
            at += 1;
            return value;
        };
    const level = (depth: number): GuestValue => {
        const items: GuestValue[] = new Array(grid.shape[depth]);
        for (let index = 0; index < items.length; index += 1) {
            items[index] = depth + 1 < grid.shape.length ? level(depth + 1) : number();
        }
        return { t: 'list', items };
    };
    return level(0);
};

/**
 * `value` as it is sent, with every List of `num`s (none carrying Ajisai's
 * own form) written as its numerators and denominators, `{ t: 'list', nums,
 * dens }`, and every List of `str`s as `{ t: 'list', strs }`: the same List,
 * read by Ajisai into a column with no tagged object per element to write
 * and read (a table a Lua sheet made). Anything else is sent as it is.
 */
const packed = (value: GuestValue): unknown => {
    if (value.own !== undefined) return value;
    if (value.t === 'record') {
        return { t: 'record', entries: value.entries.map(([key, entry]) => [packed(key), packed(entry)]) };
    }
    if (value.t !== 'list' || value.items.length === 0) return value;
    const items = value.items;
    if (items.every((item) => item.t === 'num' && item.own === undefined)) {
        const numbers = items as readonly Extract<GuestValue, { t: 'num' }>[];
        return { t: 'list', nums: numbers.map((item) => item.n), dens: numbers.map((item) => item.d) };
    }
    if (items.every((item) => item.t === 'str' && item.own === undefined)) {
        return { t: 'list', strs: (items as readonly Extract<GuestValue, { t: 'str' }>[]).map((item) => item.v) };
    }
    return { t: 'list', items: items.map(packed) };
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
            if (id !== undefined) out[name] = { held: id };
            else if (value.t === 'list' || value.t === 'record') out[name] = finalizer ? { ...(packed(value) as object), keep: true } : packed(value);
            else out[name] = value;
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
        const value = isGrid(rest) ? fromGrid(rest) : (rest as GuestValue);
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

/** Each word of `code`, with the line it starts on, as Ajisai reads them: `#` comments left out, a String one word. */
const sourceWords = (code: string): { readonly text: string; readonly line: number; readonly quoted: boolean }[] => {
    const words: { text: string; line: number; quoted: boolean }[] = [];
    const space = /\s/u;
    let at = 0;
    let line = 1;
    while (at < code.length) {
        const c = code[at]!;
        if (c === '\n') {
            line += 1;
            at += 1;
        } else if (space.test(c)) at += 1;
        else if (c === '#') {
            while (at < code.length && code[at] !== '\n') at += 1;
        } else {
            let end = at + 1;
            const quoted = c === "'";
            // A String runs to the first quote followed by whitespace or the end (rust/src/tokenizer.rs).
            if (quoted) while (end < code.length && !(code[end] === "'" && (end + 1 >= code.length || space.test(code[end + 1]!)))) end += 1;
            if (quoted) end += 1;
            while (!quoted && end < code.length && !space.test(code[end]!)) end += 1;
            const text = code.slice(at, end);
            words.push({ text, line, quoted });
            line += text.split('\n').length - 1;
            at = end;
        }
    }
    return words;
};

/** The line of the `[` left open in `code`, or of a `]` closing none; null when its brackets pair up. */
export const bracketLine = (code: string): number | null => {
    const open: number[] = [];
    for (const word of sourceWords(code)) {
        if (word.quoted) continue;
        if (word.text === '[') open.push(word.line);
        else if (word.text === ']' && open.pop() === undefined) return word.line;
    }
    return open.at(-1) ?? null;
};

/** `problem` (why shared code cannot be read) with the line it is on, where it is a bracket's. */
const withLine = (problem: string, code: string): string => {
    if (!/Unclosed '\['|Unexpected '\]'/u.test(problem)) return problem;
    const line = bracketLine(code);
    return line === null ? problem : problem.replace(/^(Shared code: )?/u, (lead) => `${lead}Line ${line}: `);
};

/**
 * The words the shared code's Words call that Ajisai does not know, with
 * the line of the first and a likely spelling (W-03), as `agent check`
 * finds them without running anything; null when there are none.
 */
export const unknownInLibrary = (check: (source: string) => string, code: string): string | null => {
    let report: { status?: string; error?: { category?: string; word?: string } | null; message?: string | null };
    try {
        report = JSON.parse(check(`${RIKYU_BUILDER_WORDS}\n${code}`)) as typeof report;
    } catch {
        return null;
    }
    if (report.status !== 'error' || report.error?.category !== 'unknownWord') return null;
    const word = report.error.word?.toUpperCase();
    const line = sourceWords(code).find((each) => !each.quoted && each.text.toUpperCase() === word)?.line;
    const message = (report.message ?? `Unknown words: ${word}`).replace(/^Unknown words:/u, 'Unknown words in the shared code:');
    return line === undefined ? message : `Line ${line}: ${message}`;
};

/**
 * The Words shared code calls that Rikyu Builder gives and Ajisai alone does
 * not (W-12): `LATEST`, `CELL`, the dates and times. Shared code that calls
 * one runs in Rikyu Builder and stops with an Unknown Word anywhere else,
 * such as the Ajisai editor. A Word the code defines itself is its own.
 */
export const builderOnlyWords = (code: string): string[] => {
    const builder = new Set(definedWords(RIKYU_BUILDER_WORDS).map((name) => name.toUpperCase()));
    const own = new Set(definedWords(code).map((name) => name.toUpperCase()));
    const found: string[] = [];
    for (const each of sourceWords(code)) {
        const name = each.text.toUpperCase();
        if (!each.quoted && builder.has(name) && !own.has(name) && !found.includes(name)) found.push(name);
    }
    return found;
};

/**
 * A Word named `name` that works out `body` with `params` bound from the
 * values its caller leaves, in order (W-04): one by `'p' BIND`, several by
 * `n COLLECT [ 'p' 'q' ] BIND`, as the chart code binds its own. Its closing
 * bracket stands on a line of its own, so a comment ending the body never
 * swallows it.
 */
export const wordDefinition = (body: string, name: string, params: readonly string[]): string => {
    const binding = params.length === 0 ? ''
        : params.length === 1 ? ` '${params[0]}' BIND`
            : ` ${params.length} COLLECT [ ${params.map((each) => `'${each}'`).join(' ')} ] BIND`;
    const lines = body.trim().split('\n').map((line) => `  ${line}`).join('\n');
    return `[${binding}\n${lines}\n] '${name}' DEF`;
};

/**
 * What shared code says of each Word it defines, by its name upper-cased
 * (W-06): the `#` comment lines just above the definition, else, for a Word
 * that binds what it is given (`[ 2 COLLECT [ 'price' 'qty' ] BIND`), those
 * names in order, as `price qty →`.
 */
export const wordNotes = (code: string): Map<string, string> => {
    const notes = new Map<string, string>();
    let comment: string[] = [];
    let body: string[] = [];
    for (const line of code.split('\n')) {
        const trimmed = line.trim();
        if (body.length === 0 && trimmed.startsWith('#')) {
            comment.push(trimmed.replace(/^#+\s?/u, ''));
            continue;
        }
        if (body.length === 0 && trimmed === '') continue;
        body.push(trimmed);
        const defined = [...line.matchAll(/'([^'\s]+)'\s+DEF(?=\s|$)/gu)].map((match) => match[1]!);
        if (defined.length === 0) continue;
        const text = body.join(' ');
        const bound = /^\[\s+(?:\d+\s+COLLECT\s+\[((?:\s+'[^'\s]+')+)\s+\]|('[^'\s]+'))\s+BIND\b/u.exec(text);
        const given = bound ? (bound[1] ?? bound[2] ?? '').trim().split(/\s+/u).map((each) => each.replace(/'/gu, '')) : [];
        const note = comment.join(' ').trim() || (given.length > 0 ? `${given.join(' ')} →` : '');
        for (const name of defined) if (note !== '' && !name.startsWith('_')) notes.set(name.toUpperCase(), note);
        comment = [];
        body = [];
    }
    return notes;
};

/** `check`, when given, is Ajisai's `agent check` (`agent_check`), with which shared code is looked over when applied. */
export const ajisaiGuest = (interpreter: AjisaiInterpreter, check?: (source: string) => string): GuestLanguage => {
    // Every formula has the common functions, whether or not the workbook
    // has shared code.
    interpreter.guest_set_library(RIKYU_BUILDER_WORDS, '');
    const kept = keeper(interpreter);
    let core: string[] | null = null;
    let shared: string[] = [];
    let notes = new Map<string, string>();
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
            notes = wordNotes(code);
            const problem = interpreter.guest_set_library(RIKYU_BUILDER_WORDS, code) ?? null;
            return problem === null ? null : withLine(problem, code);
        },
        ...(check ? { checkLibrary: (code: string) => unknownInLibrary(check, code) } : {}),
        describe: (name) => notes.get(name.toUpperCase()),
        wordOf: (body, name, params) => ({ code: wordDefinition(body, name, params), call: (args) => [...args, name].join(' ') }),
        chartCode: AJISAI_CHART_CODE
    };
};
