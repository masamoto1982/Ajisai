// Lua as Rikyu Builder's guest language (src/rikyu-builder/SPECIFICATION.md): the
// four calls `src/rikyu-builder/guest-language.ts` asks of any language,
// answered by Lua 5.4 itself, compiled to WebAssembly by wasmoon. A formula
// is a Lua expression (`price * qty`) or a chunk that returns its value.
//
// Lua's own code and wasmoon's are under the MIT License; their notices
// ship in `public/vendor/wasmoon/LICENSE` and THIRD-PARTY-LICENSES.md.

import type { LuaEngine } from 'wasmoon';
import type { ChartCode, GuestLanguage, GuestValue, Notation } from '../../rikyu-builder/guest-language';
import { KEYWORDS, luaDeclared, luaReferences, luaTokens } from './lua-lexer';
import { COMMON_FUNCTIONS, RUNTIME, SAFE_GLOBALS, SAFE_LIBRARIES } from './lua-runtime';
import charts from './charts.lua?raw';

/** The chart code as Lua functions, each defined by `function name(` or `name =`, outside a field. */
export const LUA_CHART_CODE: ChartCode = {
    code: charts,
    names: ['nice_step', 'bar_chart', 'line_chart', 'meter'],
    definedIn: (library) => LUA_CHART_CODE.names.filter((name) => new RegExp(`(?:^|[^\\w.:])${name}\\s*=(?!=)|\\bfunction\\s+${name}\\s*\\(`, 'mu').test(library))
};

/** Every name a formula may not give a shape, upper-cased: Lua's keywords and what a formula's environment holds, Rikyu Builder's common functions among it. */
const RESERVED = new Set([...KEYWORDS, ...SAFE_GLOBALS, ...SAFE_LIBRARIES, ...COMMON_FUNCTIONS, '_ENV', '_G'].map((name) => name.toUpperCase()));

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

/** A float as a Lua numeral that reads back as the very same float. */
const floatLiteral = (value: number): string => {
    if (Number.isNaN(value)) return '(0/0)';
    if (value === Infinity) return '1e999';
    if (value === -Infinity) return '-1e999';
    // Seventeen significant digits name every double; the exponent keeps it a float.
    return value.toExponential(16);
};

/**
 * A string as a Lua literal: printable characters as themselves (Japanese
 * among them, as UTF-8 in the source, which Lua reads byte for byte), a
 * control character by its code point.
 */
const stringLiteral = (text: string): string => {
    let out = '"';
    for (const char of text) {
        const code = char.codePointAt(0)!;
        if (char === '"' || char === '\\') out += `\\${char}`;
        else if ((code >= 0x20 && code < 0x7f) || code >= 0xa0) out += char;
        else out += `\\u{${code.toString(16)}}`;
    }
    return `${out}"`;
};

/** A value as Lua source that makes it; a number Lua cannot hold exactly becomes the nearest float. */
export const luaLiteral = (value: GuestValue): string => {
    switch (value.t) {
        case 'nil':
            return 'nil';
        case 'bool':
            return value.v ? 'true' : 'false';
        case 'str':
        case 'sym':
            return stringLiteral(value.v);
        case 'float':
            return floatLiteral(value.v);
        case 'num': {
            const n = BigInt(value.n);
            const d = BigInt(value.d);
            if (d === 1n && n >= INT64_MIN && n <= INT64_MAX) return n === INT64_MIN ? '(-9223372036854775807-1)' : `(${n})`;
            if (d === 0n) return n === 0n ? '(0/0)' : n > 0n ? '1e999' : '-1e999';
            return floatLiteral(Number(value.n) / Number(value.d));
        }
        case 'real': {
            if (value.exponent === null) return '0.0';
            return floatLiteral(Number(`${value.sign}0.${value.digits}e${value.exponent + 1}`));
        }
        case 'list':
            return `{${value.items.map(luaLiteral).join(', ')}}`;
        case 'record': {
            // A Record keeps its keys' order: `pairs` walks it as the shape shows it (V-11).
            const entries = value.entries.filter(([key]) => key.t !== 'nil');
            const table = `{${entries.map(([key, item]) => `[${luaLiteral(key)}] = ${luaLiteral(item)}`).join(', ')}}`;
            return entries.length < 2 ? table : `ordered(${table}, {${entries.map(([key]) => luaLiteral(key)).join(', ')}})`;
        }
    }
};

/** Standard Lua a formula cannot reach: what would read the world outside the shapes, or change from one working out to the next. */
const OUTSIDE = new Set([
    'os', 'io', 'debug', 'package', 'require', 'load', 'loadfile', 'dofile', 'loadstring', 'collectgarbage',
    'print', 'coroutine', 'setmetatable', 'getmetatable'
]);
const OUTSIDE_FIELDS = new Set(['random', 'randomseed']);
const OUTSIDE_WHY = 'a formula reads only shapes and gives the same value every time, so it has no clock, files, printing or random numbers';

/**
 * Lua's own message as a shape says it: the chunk's name left out (a
 * formula's line said only when it has more than one), and a name that is
 * missing because a formula may not use it said to be so.
 */
export const luaMessage = (message: string, text: string): string => {
    const missing = /attempt to (?:index|call) a nil value \((global|field|method) '([A-Za-z_][A-Za-z0-9_]*)'\)/u.exec(message);
    if (missing && ((missing[1] === 'global' && OUTSIDE.has(missing[2]!)) || (missing[1] !== 'global' && OUTSIDE_FIELDS.has(missing[2]!)))) {
        const name = missing[1] === 'global' ? missing[2]! : `math.${missing[2]!}`;
        return `${name} is not available in Rikyu Builder: ${OUTSIDE_WHY}`;
    }
    return message
        // Lua names a byte beyond ASCII by its number (`near '<\230>'`).
        .replace(/near '<\\[0-9]+>'/u, 'near a character Lua reads only inside quotes')
        .replace(/^formula:([0-9]+): /u, (_whole, line: string) => (text.includes('\n') ? `Line ${line}: ` : ''))
        .replace(/(?:Shared code: )?shared:([0-9]+): /gu, (_whole, line: string) => `Shared code line ${line}: `);
};

/** A value as the runtime wrote it, its floats made numbers again. */
const fromWritten = (written: unknown): GuestValue => {
    const value = written as { t: string; v?: unknown; items?: unknown[]; entries?: [unknown, unknown][] };
    if (value.t === 'float') {
        const text = String(value.v);
        const v = /nan/u.test(text) ? NaN : text === 'inf' ? Infinity : text === '-inf' ? -Infinity : Number(text);
        return { t: 'float', v };
    }
    if (value.t === 'list') return { t: 'list', items: value.items!.map(fromWritten) };
    if (value.t === 'record') return { t: 'record', entries: value.entries!.map(([key, item]) => [fromWritten(key), fromWritten(item)] as const) };
    return value as GuestValue;
};

/** How Lua writes a table, nil and the truth values: a shape shows a Lua value as Lua code makes it. */
const LUA_NOTATION: Notation = {
    nil: 'nil',
    true: 'true',
    false: 'false',
    list: (items) => (items.length === 0 ? '{}' : `{${items.join(', ')}}`),
    // A key written bare is a name; any other (a quoted string, a number, a truth value) goes in brackets.
    record: (entries) => `{${entries.map(([key, item]) => `${/^[A-Za-z_][A-Za-z0-9_]*$/u.test(key) && !KEYWORDS.has(key) ? key : `[${key}]`}\u00a0=\u00a0${item}`).join(', ')}}`,
    quote: (text) => stringLiteral(text),
    bareKey: (text) => /^[A-Za-z_][A-Za-z0-9_]*$/u.test(text) && !KEYWORDS.has(text)
};

/** The guest, over an engine the runtime is already loaded into. */
/** The functions `code` defines (`function f(…)`, `f = function(…)`), by the names a formula calls them by. */
export const definedFunctions = (code: string): string[] => [
    ...[...code.matchAll(/\bfunction\s+([A-Za-z_][\w.]*)/gu)].map((match) => match[1]!),
    ...[...code.matchAll(/^[ \t]*(?:local[ \t]+)?([A-Za-z_]\w*)[ \t]*=[ \t]*function\b/gmu)].map((match) => match[1]!)
];

/** What a formula may call before any shared code: Lua's keywords, the globals and libraries it is given, and the common functions. */
const WORDS = [...KEYWORDS, ...SAFE_GLOBALS.filter((name) => name !== '_VERSION'), ...SAFE_LIBRARIES, ...COMMON_FUNCTIONS];

export const luaGuestOf = (engine: LuaEngine, credit?: GuestLanguage['credit']): GuestLanguage => {
    let shared: string[] = [];
    const check = engine.global.get('rikyu_builder_check') as (code: string) => string;
    const run = engine.global.get('rikyu_builder_run') as (code: string, values: string, sheets: string) => string;
    const setLibrary = engine.global.get('rikyu_builder_set_library') as (code: string) => string;
    return {
        name: 'Lua',
        caseSensitive: true,
        notation: LUA_NOTATION,
        examples: {
            above: (name, n) => `${name} > ${n}`,
            ticked: (name) => `${name} == true`,
            plus: (name, n) => `${name} + ${n}`,
            sharedCode: `PIECES = {K = '♔', Q = '♕'}\nfunction twice(n) return n * 2 end`,
            random: 'math.random'
        },
        ...(credit ? { credit } : {}),
        read: (text) => {
            const tokens = luaTokens(text);
            // Outside its strings and comments Lua is written in ASCII alone: a
            // character beyond it there (`株式会社山田`, `東京都港区1-2-3`) makes
            // the text words, not code. Its names are still read, so text whose
            // first word names a shape (`price＊2`) stays a formula, in error.
            const foreign = tokens.some((token) => token.kind === 'symbol' && token.text.charCodeAt(0) > 0x7f);
            const plain = tokens.length > 0 && (foreign || tokens.every((token) => token.kind === 'name'));
            // Plain words are read as words even where they are not Lua (`Unit cost`).
            const problem = plain ? '' : check(text);
            if (problem !== '') return { error: luaMessage(problem, text) };
            // Every spelling is kept: Lua tells `g` from `G`, so each
            // spelling that names a shape is bound to its value.
            const names = new Set<string>();
            for (const { head, field } of luaReferences(tokens)) {
                const add = (name: string): void => {
                    names.add(name);
                };
                add(head.text);
                if (field) add(`${head.text}.${field.text}`);
            }
            const bound = [...luaDeclared(tokens)];
            return bound.length > 0 ? { names: [...names], bound, plain } : { names: [...names], plain };
        },
        evaluate: (text, values, random) => {
            const source = `{${Object.entries(values).map(([name, value]) => `[${stringLiteral(name)}] = ${luaLiteral(value)}`).join(', ')}}`;
            // The sheets read through (`Sheet2.price`), each made a table even when the shapes read there are all empty.
            const sheets = [...new Set(Object.keys(values).filter((name) => name.includes('.')).map((name) => name.slice(0, name.indexOf('.'))))].join(',');
            if (random) engine.global.set('rikyu_builder_random', random);
            let written: string;
            try {
                written = run(text, source, sheets);
            } finally {
                if (random) engine.global.set('rikyu_builder_random', undefined);
            }
            if (written.startsWith('!')) return { error: luaMessage(written.slice(1), text) };
            return fromWritten(JSON.parse(written));
        },
        rename: (text, replacements) => {
            if (replacements.size === 0) return text;
            const edits: { start: number; end: number; to: string }[] = [];
            for (const { head, field } of luaReferences(luaTokens(text))) {
                // `Sheet1.price` as a whole, else the name before any field.
                const whole = field ? replacements.get(`${head.text}.${field.text}`.toUpperCase()) : undefined;
                if (whole !== undefined && field) {
                    edits.push({ start: head.start, end: field.end, to: whole });
                    continue;
                }
                const named = replacements.get(head.text.toUpperCase());
                if (named !== undefined) edits.push({ start: head.start, end: head.end, to: named });
            }
            let out = text;
            for (const { start, end, to } of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, start) + to + out.slice(end);
            return out;
        },
        reserved: (name) => RESERVED.has(name.toUpperCase()),
        words: () => [...new Set([...WORDS, ...shared])],
        setLibrary: (code) => {
            shared = definedFunctions(code);
            const problem = setLibrary(code);
            return problem === '' ? null : luaMessage(problem, code);
        },
        chartCode: LUA_CHART_CODE
    };
};

/** Starts Lua, fetching its WebAssembly from `wasmUrl` (left to wasmoon when not given), with the runtime loaded. */
export const loadLuaGuest = async (wasmUrl?: string, credit?: GuestLanguage['credit']): Promise<GuestLanguage> => {
    const { LuaFactory } = await import('wasmoon');
    const engine = await new LuaFactory(wasmUrl).createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false });
    engine.doStringSync(RUNTIME);
    return luaGuestOf(engine, credit);
};
