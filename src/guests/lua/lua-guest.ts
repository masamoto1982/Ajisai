// Lua as Layout Eq's guest language (spec/gui-semantics.md, Sheet): the
// four calls `src/layout-eq/guest-language.ts` asks of any language,
// answered by Lua 5.4 itself, compiled to WebAssembly by wasmoon. A formula
// is a Lua expression (`price * qty`) or a chunk that returns its value.
//
// Lua's own code and wasmoon's are under the MIT License; their notices
// ship in `public/vendor/wasmoon/LICENSE` and THIRD-PARTY-LICENSES.md.

import type { LuaEngine } from 'wasmoon';
import type { GuestLanguage, GuestValue } from '../../layout-eq/guest-language';
import { KEYWORDS, luaReferences, luaTokens } from './lua-lexer';
import { RUNTIME, SAFE_GLOBALS, SAFE_LIBRARIES } from './lua-runtime';

/** Every name a formula may not give a shape, upper-cased: Lua's keywords and what a formula's environment holds. */
const RESERVED = new Set([...KEYWORDS, ...SAFE_GLOBALS, ...SAFE_LIBRARIES, '_ENV', '_G'].map((name) => name.toUpperCase()));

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

/** A string as a Lua literal: printable ASCII as itself, anything else by its code point. */
const stringLiteral = (text: string): string => {
    let out = '"';
    for (const char of text) {
        const code = char.codePointAt(0)!;
        if (char === '"' || char === '\\') out += `\\${char}`;
        else if (code >= 0x20 && code < 0x7f) out += char;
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
        case 'record':
            return `{${value.entries.filter(([key]) => key.t !== 'nil').map(([key, item]) => `[${luaLiteral(key)}] = ${luaLiteral(item)}`).join(', ')}}`;
    }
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

/** The guest, over an engine the runtime is already loaded into. */
export const luaGuestOf = (engine: LuaEngine, credit?: GuestLanguage['credit']): GuestLanguage => {
    const check = engine.global.get('layout_eq_check') as (code: string) => string;
    const run = engine.global.get('layout_eq_run') as (code: string, values: string) => string;
    return {
        name: 'Lua',
        ...(credit ? { credit } : {}),
        read: (text) => {
            const tokens = luaTokens(text);
            const plain = tokens.length > 0 && tokens.every((token) => token.kind === 'name');
            // Plain words are read as words even where they are not Lua (`Unit cost`).
            const problem = plain ? '' : check(text);
            if (problem !== '') return { error: problem };
            const names = new Map<string, string>();
            for (const { head, field } of luaReferences(tokens)) {
                const add = (name: string): void => {
                    if (!names.has(name.toUpperCase())) names.set(name.toUpperCase(), name);
                };
                add(head.text);
                if (field) add(`${head.text}.${field.text}`);
            }
            return { names: [...names.values()], plain };
        },
        evaluate: (text, values) => {
            const source = `{${Object.entries(values).map(([name, value]) => `[${stringLiteral(name)}] = ${luaLiteral(value)}`).join(', ')}}`;
            const written = run(text, source);
            if (written.startsWith('!')) return { error: written.slice(1) };
            return fromWritten(JSON.parse(written));
        },
        rename: (text, from, to, sheets = []) => {
            const sheetNames = new Set(sheets.map((name) => name.toUpperCase()));
            const target = from.toUpperCase();
            const edits: { start: number; end: number }[] = [];
            for (const { head, field } of luaReferences(luaTokens(text))) {
                if (head.text.toUpperCase() === target) edits.push(head);
                // In `Sheet1.price`, the shape's name is the part after the sheet's.
                if (field && field.text.toUpperCase() === target && sheetNames.has(head.text.toUpperCase())) edits.push(field);
            }
            let out = text;
            for (const { start, end } of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, start) + to + out.slice(end);
            return out;
        },
        reserved: (name) => RESERVED.has(name.toUpperCase())
    };
};

/** Starts Lua, fetching its WebAssembly from `wasmUrl` (left to wasmoon when not given), with the runtime loaded. */
export const loadLuaGuest = async (wasmUrl?: string, credit?: GuestLanguage['credit']): Promise<GuestLanguage> => {
    const { LuaFactory } = await import('wasmoon');
    const engine = await new LuaFactory(wasmUrl).createEngine({ openStandardLibs: true, injectObjects: false, enableProxy: false });
    engine.doStringSync(RUNTIME);
    return luaGuestOf(engine, credit);
};
