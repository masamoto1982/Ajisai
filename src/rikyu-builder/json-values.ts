// JSON typed into a shape (src/rikyu-builder/SPECIFICATION.md): text that is
// one JSON object or array is that value, as text that names a date is that
// date, whatever language the formulas are in. Rikyu Builder carries JSON in
// for every guest, so no guest needs a Word or a function of its own for it.
// A number is the exact rational it spells (`0.1` is 1/10, never a float), an
// object a Record keyed by its member names in order, an array a List, a
// string a String, `true`/`false` truth values and `null` NIL, except as an
// object member, which a `null` leaves out (a key with nothing under it is
// no key, in Ajisai's Records as in Lua's tables).

import type { GuestValue } from './guest-language';

/** The deepest a JSON value typed into a shape may nest. */
const MAX_DEPTH = 256;

const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
const SPACE = /[ \t\n\r]*/y;

class NotJson extends Error {}

const gcd = (a: bigint, b: bigint): bigint => {
    let [x, y] = [a < 0n ? -a : a, b];
    while (y !== 0n) [x, y] = [y, x % y];
    return x;
};

/** A JSON number's text as the exact rational it spells, in lowest terms. */
const exactNumber = (text: string): GuestValue => {
    const [mantissa = '0', power = '0'] = text.toLowerCase().split('e');
    const [whole = '0', part = ''] = mantissa.split('.');
    const n = BigInt(`${whole}${part}`);
    const e = Number(power) - part.length;
    if (!Number.isSafeInteger(e) || Math.abs(e) > 4096) throw new NotJson();
    let [num, den] = e >= 0 ? [n * 10n ** BigInt(e), 1n] : [n, 10n ** BigInt(-e)];
    const divisor = gcd(num, den);
    if (divisor > 1n) [num, den] = [num / divisor, den / divisor];
    return { t: 'num', n: num.toString(), d: den.toString() };
};

const parse = (text: string): GuestValue => {
    let at = 0;
    const space = (): void => {
        SPACE.lastIndex = at;
        SPACE.exec(text);
        at = SPACE.lastIndex;
    };
    const expect = (char: string): void => {
        if (text[at] !== char) throw new NotJson();
        at += 1;
    };
    const string = (): string => {
        expect('"');
        let out = '';
        for (;;) {
            const char = text[at];
            if (char === undefined || char < ' ') throw new NotJson();
            at += 1;
            if (char === '"') return out;
            if (char !== '\\') {
                out += char;
                continue;
            }
            const escape = text[at];
            at += 1;
            const simple: Readonly<Record<string, string>> = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
            if (escape !== undefined && escape in simple) out += simple[escape];
            else if (escape === 'u' && /^[0-9a-fA-F]{4}$/u.test(text.slice(at, at + 4))) {
                out += String.fromCharCode(parseInt(text.slice(at, at + 4), 16));
                at += 4;
            } else throw new NotJson();
        }
    };
    const value = (depth: number): GuestValue => {
        if (depth > MAX_DEPTH) throw new NotJson();
        space();
        const char = text[at];
        if (char === '{') {
            at += 1;
            const entries: (readonly [GuestValue, GuestValue])[] = [];
            const seen = new Set<string>();
            space();
            if (text[at] === '}') {
                at += 1;
                return { t: 'record', entries };
            }
            for (;;) {
                space();
                const key = string();
                if (seen.has(key)) throw new NotJson();
                seen.add(key);
                space();
                expect(':');
                const member = value(depth + 1);
                if (member.t !== 'nil') entries.push([{ t: 'str', v: key }, member]);
                space();
                if (text[at] === ',') {
                    at += 1;
                    continue;
                }
                expect('}');
                return { t: 'record', entries };
            }
        }
        if (char === '[') {
            at += 1;
            const items: GuestValue[] = [];
            space();
            if (text[at] === ']') {
                at += 1;
                return { t: 'list', items };
            }
            for (;;) {
                items.push(value(depth + 1));
                space();
                if (text[at] === ',') {
                    at += 1;
                    continue;
                }
                expect(']');
                return { t: 'list', items };
            }
        }
        if (char === '"') return { t: 'str', v: string() };
        for (const [word, literal] of [['true', { t: 'bool', v: true }], ['false', { t: 'bool', v: false }], ['null', { t: 'nil' }]] as const) {
            if (text.startsWith(word, at)) {
                at += word.length;
                return literal;
            }
        }
        NUMBER.lastIndex = at;
        const number = NUMBER.exec(text);
        if (!number) throw new NotJson();
        at = NUMBER.lastIndex;
        return exactNumber(number[0]);
    };
    const result = value(0);
    space();
    if (at !== text.length) throw new NotJson();
    return result;
};

/**
 * The value `text` names when it is one JSON object or array, or null. A
 * bare number, string or truth value is left to the formula's language,
 * which writes those itself.
 */
export const jsonLiteral = (text: string): GuestValue | null => {
    const trimmed = text.trim();
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) return null;
    try {
        return parse(trimmed);
    } catch (error) {
        if (error instanceof NotJson || error instanceof SyntaxError || error instanceof RangeError) return null;
        throw error;
    }
};
