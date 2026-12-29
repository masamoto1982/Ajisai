// Scheme as Rikyu Builder's guest language (src/rikyu-builder/SPECIFICATION.md):
// the four calls `src/rikyu-builder/guest-language.ts` asks of any language,
// answered by Chibi-Scheme, an R7RS-small Scheme, compiled to WebAssembly
// with Emscripten (scripts/build-scheme-wasm.sh). A formula is Scheme
// expressions, read as a body: definitions first if any, its value the last
// expression's (`(* price qty)`).
//
// Scheme keeps numbers exact as Ajisai does: an exact number crosses as
// itself (1/3 stays 1/3, 2^100 stays whole), an inexact one as a float.
//
// Chibi-Scheme is under a BSD-style license, Emscripten's runtime and musl
// under the MIT License; their notices ship in
// `public/vendor/chibi-scheme/LICENSE.txt` and THIRD-PARTY-LICENSES.md.

import type { ChartCode, GuestLanguage, GuestValue, Notation } from '../../rikyu-builder/guest-language';
import { rationalOfFloat } from '../../rikyu-builder/value-display';
import { SCHEME_KEYWORDS, schemeData, schemeDefinitions, schemeReferences, schemeTokens } from './scheme-lexer';
import builderLibrary from './builder.sld?raw';
import builderBody from './builder.scm?raw';
import driver from './driver.scm?raw';
import charts from './charts.scm?raw';

/** How many steps (Chibi-Scheme VM instructions, finer than Lua's) a formula may take: about as long a run as a Lua formula's ten million. */
export const LIMIT = 100_000_000;

/** The environment the guest's own code runs in: the libraries it reads with, and (rikyu builder)'s own names. */
const DRIVER_ENVIRONMENT = "(mutable-environment '(scheme base) '(scheme read) '(scheme write) '(scheme eval) '(scheme cxr) " +
    "'(only (srfi 1) delete-duplicates append-map filter) '(srfi 69) " +
    "'(only (chibi) make-immutable! env-exports env-parent) '(only (chibi ast) env-cell) " +
    "'(only (rikyu builder) nil record %export %set-random!))";

/** The engine the guest runs on: Chibi-Scheme, with the guest's own code loaded. */
export interface SchemeEngine {
    /** Evaluates `code` in the guest's own environment, `steps` VM steps at most (0: no limit): its value's text, or `!` and why not. */
    run(code: string, steps: number): string;
    /** Sets where `random` draws from while a state's Next value is worked out; undefined elsewhere. */
    setRandom(random: (() => number) | undefined): void;
}

/** The chart code as Scheme procedures, each defined by `(define (name …`. */
export const SCHEME_CHART_CODE: ChartCode = {
    code: charts,
    names: ['nice-step', 'bar-chart', 'line-chart', 'meter'],
    definedIn: (library) => SCHEME_CHART_CODE.names.filter((name) => schemeDefinitions(library).includes(name))
};

/** A string as a Scheme literal: printable characters as themselves, a control character by its code point. */
export const stringLiteral = (text: string): string => {
    let out = '"';
    for (const char of text) {
        const code = char.codePointAt(0)!;
        if (char === '"' || char === '\\') out += `\\${char}`;
        else if (code < 0x20 || code === 0x7f) out += `\\x${code.toString(16)};`;
        else out += char;
    }
    return `${out}"`;
};

/**
 * A float as Scheme source that makes the very same float: the exact
 * binary fraction it is, made inexact (a decimal numeral would be rounded
 * a second time by the reader).
 */
const floatLiteral = (value: number): string => {
    if (Number.isNaN(value)) return '+nan.0';
    if (value === Infinity) return '+inf.0';
    if (value === -Infinity) return '-inf.0';
    if (Object.is(value, -0)) return '-0.';
    const [n, d] = rationalOfFloat(value);
    return `(inexact ${d === 1n ? n : `${n}/${d}`})`;
};

/** A value as Scheme source that makes it. A number over zero (1/0, 0/0), which Scheme has no exact form of, becomes an infinity or a NaN. */
export const schemeLiteral = (value: GuestValue): string => {
    switch (value.t) {
        case 'nil':
            return 'nil';
        case 'bool':
            return value.v ? '#t' : '#f';
        case 'str':
        case 'sym':
            return stringLiteral(value.v);
        case 'float':
            return floatLiteral(value.v);
        case 'num': {
            const n = BigInt(value.n);
            const d = BigInt(value.d);
            if (d === 0n) return n === 0n ? '+nan.0' : n > 0n ? '+inf.0' : '-inf.0';
            return d === 1n ? String(n) : `${n}/${d}`;
        }
        case 'real':
            if (value.exponent === null) return '0.';
            return floatLiteral(Number(`${value.sign}0.${value.digits}e${value.exponent + 1}`));
        case 'list':
            return value.items.length === 0 ? "'()" : `(list ${value.items.map(schemeLiteral).join(' ')})`;
        case 'record':
            return `(record ${value.entries.filter(([key]) => key.t !== 'nil').map(([key, item]) => `${schemeLiteral(key)} ${schemeLiteral(item)}`).join(' ')})`;
    }
};

/**
 * A value as a datum the guest's own code reads back into it (driver.scm,
 * %import): numbers, strings and truth values as themselves, a List as a
 * list, `#(n)` for NIL, `#(f n/d)` for a float, `#(r key value …)` for a
 * Record. Read, not compiled, so handing values over costs little.
 */
export const schemeDatum = (value: GuestValue): string => {
    switch (value.t) {
        case 'nil':
            return '#(n)';
        case 'bool':
            return value.v ? '#t' : '#f';
        case 'str':
        case 'sym':
            return stringLiteral(value.v);
        case 'float': {
            if (Number.isNaN(value.v)) return '+nan.0';
            if (!Number.isFinite(value.v)) return value.v > 0 ? '+inf.0' : '-inf.0';
            if (Object.is(value.v, -0)) return '-0.';
            const [n, d] = rationalOfFloat(value.v);
            return `#(f ${d === 1n ? n : `${n}/${d}`})`;
        }
        case 'num': {
            if (value.d === '0') return value.n === '0' ? '+nan.0' : value.n.startsWith('-') ? '-inf.0' : '+inf.0';
            return value.d === '1' ? value.n : `${value.n}/${value.d}`;
        }
        case 'real':
            return schemeDatum({ t: 'float', v: value.exponent === null ? 0 : Number(`${value.sign}0.${value.digits}e${value.exponent + 1}`) });
        case 'list':
            return `(${value.items.map(schemeDatum).join(' ')})`;
        case 'record':
            return `#(r ${value.entries.filter(([key]) => key.t !== 'nil').map(([key, item]) => `${schemeDatum(key)} ${schemeDatum(item)}`).join(' ')})`;
    }
};

/** What Scheme cannot reach from a formula: what would read the world outside the shapes, or change from one working out to the next. */
const OUTSIDE = new Set([
    'display', 'write', 'write-string', 'write-char', 'write-u8', 'newline', 'read', 'read-char', 'read-line', 'read-string', 'peek-char',
    'open-input-file', 'open-output-file', 'with-input-from-file', 'with-output-to-file', 'call-with-input-file', 'call-with-output-file',
    'file-exists?', 'delete-file', 'load', 'eval', 'environment', 'interaction-environment', 'exit', 'emergency-exit',
    'current-second', 'current-jiffy', 'jiffies-per-second', 'current-input-port', 'current-output-port', 'current-error-port',
    'command-line', 'get-environment-variable', 'get-environment-variables', 'flush-output-port'
]);
const OUTSIDE_WHY = 'a formula reads only shapes and gives the same value every time, so it has no clock, files, printing or eval';

/** Chibi-Scheme's own message as a shape says it. */
export const schemeMessage = (message: string): string => {
    if (message === '\u0001too-long') return `This formula ran too long (more than ${LIMIT} steps)`;
    if (message.startsWith('out of stack space')) return 'This formula calls itself too deeply (out of stack space): make the call a tail call, or use a loop such as a named let';
    if (message.startsWith('out of memory')) return 'This formula made a value too large to hold (out of memory)';
    const undefinedName = /^undefined variable: (\S+)$/u.exec(message);
    if (undefinedName) {
        const name = undefinedName[1]!;
        return OUTSIDE.has(name) ? `${name} is not available in Rikyu Builder: ${OUTSIDE_WHY}` : `${name} is not defined: no shape, shared code or Scheme procedure has that name`;
    }
    const immutable = /^immutable binding: (\S+)$/u.exec(message);
    if (immutable) return `${immutable[1]!} is Scheme's own and cannot be set!: define a name of your own instead`;
    return message;
};

/** A value as the engine wrote it, its floats made numbers again. */
const fromWritten = (written: unknown): GuestValue => {
    const value = written as { t: string; v?: unknown; items?: unknown[]; entries?: [unknown, unknown][] };
    if (value.t === 'float') {
        const text = String(value.v);
        const v = /nan/u.test(text) ? NaN : text === '+inf.0' ? Infinity : text === '-inf.0' ? -Infinity : Number(text);
        return { t: 'float', v };
    }
    if (value.t === 'list') return { t: 'list', items: value.items!.map(fromWritten) };
    if (value.t === 'record') return { t: 'record', entries: value.entries!.map(([key, item]) => [fromWritten(key), fromWritten(item)] as const) };
    return value as GuestValue;
};

/** An identifier a key can be written as, quoted (`'price`), rather than a string. */
const BARE = /^[A-Za-z_][A-Za-z0-9_-]*$/u;

/** How Scheme writes a List, a Record, NIL and the truth values: as code that makes them. */
const SCHEME_NOTATION: Notation = {
    nil: 'nil',
    true: '#t',
    false: '#f',
    list: (items) => (items.length === 0 ? "'()" : `(list ${items.join(' ')})`),
    // A key written bare is a symbol, quoted; any other (a string, a number, a truth value) as itself.
    record: (entries) => `(record ${entries.map(([key, item]) => `${BARE.test(key) && key !== 'nil' ? `'${key}` : key} ${item}`).join(' ')})`,
    quote: (text) => stringLiteral(text),
    bareKey: (text) => BARE.test(text) && text !== 'nil'
};

/**
 * What shared code says of each procedure it defines: the `;` comment lines
 * just above its definition, else its parameters, in order.
 */
const notesOf = (code: string): Map<string, string> => {
    const notes = new Map<string, string>();
    const lines = code.split('\n');
    lines.forEach((line, index) => {
        const defined = /^\s*\(define\s+\(\s*([^\s()]+)([^)]*)\)/u.exec(line) ?? /^\s*\(define\s+([^\s()]+)/u.exec(line);
        if (!defined) return;
        const comments: string[] = [];
        for (let at = index - 1; at >= 0 && /^\s*;/u.test(lines[at]!); at -= 1) comments.unshift(lines[at]!.replace(/^\s*;+\s?/u, ''));
        const params = (defined[2] ?? '').trim();
        const note = comments.join(' ').trim() || params;
        if (note !== '') notes.set(defined[1]!.toUpperCase(), note);
    });
    return notes;
};

/** The guest, over an engine with the guest's own code loaded. */
export const schemeGuestOf = (engine: SchemeEngine, credit?: GuestLanguage['credit']): GuestLanguage => {
    const builtIn = engine.run('(rikyu-words)', 0).split('\n').filter((name) => name !== '' && !name.startsWith('%'));
    const reservedNames = new Set([...builtIn, ...SCHEME_KEYWORDS].map((name) => name.toUpperCase()));
    const words = [...new Set([...SCHEME_KEYWORDS, ...builtIn])].sort();
    let shared: string[] = [];
    let notes = new Map<string, string>();
    const run = (code: string, steps: number): string => {
        try {
            return engine.run(code, steps);
        } catch (error) {
            return `!The Scheme engine stopped: ${error instanceof Error ? error.message : String(error)}`;
        }
    };
    return {
        name: 'Scheme',
        notation: SCHEME_NOTATION,
        examples: {
            above: (name, n) => `(> ${name} ${n})`,
            ticked: (name) => name,
            plus: (name, n) => `(+ ${name} ${n})`,
            sharedCode: `(define pieces (record 'K "♔" 'Q "♕"))\n(define (twice n) (* n 2))`,
            random: '(random)'
        },
        ...(credit ? { credit } : {}),
        read: (text) => {
            const tokens = schemeTokens(text);
            // A character beyond ASCII outside quotes and comments
            // (`株式会社山田`, `東京都港区1-2-3`) makes the text words, not
            // code; so do words alone (`Unit cost`). Their names are still
            // read, so text whose first word names a shape stays a formula.
            const foreign = tokens.some((token) => token.kind !== 'string' && /[^\u0000-\u007f]/u.test(token.text));
            const plain = tokens.length > 0 && (foreign || tokens.every((token) => token.kind === 'name'));
            if (!plain) {
                const problem = run(`(rikyu-check ${stringLiteral(text)})`, 0);
                if (problem !== '') return { error: schemeMessage(problem.replace(/^!/u, '')) };
            }
            const { references, bound } = schemeReferences(schemeData(tokens));
            const names = [...new Set(references.map(({ name }) => name.text))];
            return bound.size > 0 ? { names, bound: [...bound], plain } : { names, plain };
        },
        evaluate: (text, values, random) => {
            const given = `(${Object.entries(values).map(([name, value]) => `(|${name.replace(/[|\\]/gu, (c) => `\\${c}`)}| . ${schemeDatum(value)})`).join(' ')})`;
            engine.setRandom(random);
            let written: string;
            try {
                written = run(`(rikyu-run ${stringLiteral(text)} ${stringLiteral(given)} ${random ? '#t' : '#f'})`, LIMIT);
            } finally {
                engine.setRandom(undefined);
            }
            if (written.startsWith('!')) return { error: schemeMessage(written.slice(1)) };
            return fromWritten(JSON.parse(written));
        },
        rename: (text, replacements) => {
            if (replacements.size === 0) return text;
            const edits: { start: number; end: number; to: string }[] = [];
            for (const { name } of schemeReferences(schemeData(schemeTokens(text))).references) {
                const to = replacements.get(name.text.toUpperCase());
                if (to !== undefined) edits.push({ start: name.start, end: name.end, to });
            }
            let out = text;
            for (const { start, end, to } of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, start) + to + out.slice(end);
            return out;
        },
        reserved: (name) => reservedNames.has(name.toUpperCase()),
        words: () => [...new Set([...words, ...shared])],
        describe: (name) => notes.get(name.toUpperCase()),
        setLibrary: (code) => {
            shared = schemeDefinitions(code);
            notes = notesOf(code);
            const problem = run(`(rikyu-set-library ${stringLiteral(code)})`, 0);
            return problem === '' ? null : `Shared code: ${schemeMessage(problem.replace(/^!/u, ''))}`;
        },
        chartCode: SCHEME_CHART_CODE
    };
};

/** What Emscripten's module for Chibi-Scheme offers (src/guests/scheme/generated/chibi.mjs). */
interface ChibiModule {
    cwrap(name: string, returns: 'string', args: readonly string[]): (...args: (string | number)[]) => string;
    FS: { mkdir(path: string): void; writeFile(path: string, data: string): void };
    rikyuRandom?: () => number;
}

/** Starts Chibi-Scheme, fetching its WebAssembly from `wasmUrl` (beside its script when not given), with the guest's own code loaded. */
export const loadSchemeGuest = async (wasmUrl?: string, credit?: GuestLanguage['credit']): Promise<GuestLanguage> => {
    const { default: Chibi } = await import('./generated/chibi.mjs') as { default: (options: object) => Promise<ChibiModule> };
    const module = await Chibi(wasmUrl ? { locateFile: (path: string) => (path.endsWith('.wasm') ? wasmUrl : path) } : {});
    module.FS.mkdir('/lib/rikyu');
    module.FS.writeFile('/lib/rikyu/builder.sld', builderLibrary);
    module.FS.writeFile('/lib/rikyu/builder.scm', builderBody);
    const init = module.cwrap('rb_init', 'string', ['string']);
    const evaluate = module.cwrap('rb_eval', 'string', ['string', 'number']);
    const started = init(DRIVER_ENVIRONMENT);
    if (started !== '') throw new Error(`Scheme could not start: ${started.replace(/^!/u, '')}`);
    // The driver's last form is a definition, whose value is no string.
    const loaded = evaluate(`(begin ${driver}\n)`, 0);
    if (loaded.startsWith('!') && loaded !== '!not a string') throw new Error(`Scheme could not start: ${loaded.slice(1)}`);
    return schemeGuestOf({
        run: (code, steps) => evaluate(code, steps),
        setRandom: (random) => {
            module.rikyuRandom = random;
        }
    }, credit);
};
