// How Rikyu Builder writes a shape's value (src/rikyu-builder/SPECIFICATION.md), the
// same whatever language worked it out. The text is either exactly the
// value or starts with `≈`: a number whose denominator has no prime factor
// but 2 and 5 is written as its decimal in full while that takes at most
// fifteen significant digits, and every other number is rounded to ten, a
// tie away from zero (`1/3` is `≈0.3333333333`), or to fewer where the shape
// is too narrow for ten. A binary float is written as its language writes
// it, the shortest decimal that reads back as that float, while that takes
// at most fifteen significant digits; else rounded to fifteen and marked
// (`≈518.4` for 518.4000000000001). Lists, records, NIL and truth values
// are written in Rikyu Builder's own notation (RIKYU_BUILDER_NOTATION), the
// same in a sheet of any language, as the specification says; a value
// written into a formula is written in that formula's language. Nothing
// here is part of the value: what a formula reads is the value itself.

import type { GuestValue, Notation } from './guest-language';
import { timeText } from './time-values';

const SIGNIFICANT = 10;
const EXACT_DIGITS = 15;
const MIN_EXPONENT = -6;
const MAX_EXPONENT = 14;
/** How far below one a number's first digit is looked for before it is written `≈0`. */
const SMALLEST_EXPONENT = -400;

const abs = (n: bigint): bigint => (n < 0n ? -n : n);
const pow10 = (k: number): bigint => 10n ** BigInt(k);

/** Whether `n / d` ≥ 10^e, for positive `n` and `d`. */
const atLeast = (n: bigint, d: bigint, e: number): boolean =>
    e >= 0 ? n >= d * pow10(e) : n * pow10(-e) >= d;

/** `⌊log10 (n / d)⌋` for positive `n` and `d`, or null below the smallest exponent looked at. */
const exponentOf = (n: bigint, d: bigint): number | null => {
    let e = n.toString().length - d.toString().length;
    while (!atLeast(n, d, e)) e -= 1;
    while (atLeast(n, d, e + 1)) e += 1;
    return e < SMALLEST_EXPONENT ? null : e;
};

/** The first `count` digits of `n / d` (positive) whose exponent is `e`, cut. */
const leadingDigits = (n: bigint, d: bigint, e: number, count: number): string => {
    const shift = count - 1 - e;
    const cut = shift >= 0 ? (n * pow10(shift)) / d : n / (d * pow10(-shift));
    return cut.toString();
};

const trimZeros = (text: string): string =>
    text.includes('.') ? text.replace(/0+$/u, '').replace(/\.$/u, '') : text;

/** `n / 10^places` in decimal, at least one digit before the point. */
const spell = (n: bigint, places: number): string => {
    const digits = n.toString().padStart(places + 1, '0');
    return places === 0 ? digits : `${digits.slice(0, -places)}.${digits.slice(-places)}`;
};

/** The first `count` of `digits` as a number, rounded by the digit after it (away from zero). */
const roundDigits = (digits: string, count: number): bigint => {
    const kept = BigInt(digits.slice(0, count).padEnd(count, '0') || '0');
    return Number(digits[count] ?? '0') >= 5 ? kept + 1n : kept;
};

/**
 * A number given by its sign, exponent and leading digits (at least
 * seventeen, cut), rounded and marked: ten significant digits, fixed while
 * the exponent is from -6 to 14, else scientific (`≈1.2676506e30`).
 */
const approximate = (sign: string, exponent: number | null, digits: string, significant = SIGNIFICANT): string => {
    if (exponent === null) return '≈0';
    if (exponent >= MIN_EXPONENT && exponent <= MAX_EXPONENT) {
        const places = Math.max(0, significant - 1 - exponent);
        const kept = roundDigits(digits, exponent + 1 + places);
        return `≈${sign}${trimZeros(spell(kept, places))}`;
    }
    let mantissa = roundDigits(digits, significant);
    let e = exponent;
    if (mantissa >= pow10(significant)) {
        mantissa /= 10n;
        e += 1;
    }
    return `≈${sign}${trimZeros(spell(mantissa, significant - 1))}e${e}`;
};

/** A number to be written rounded: its sign, its exponent (null below the smallest looked at) and its first seventeen digits, cut. */
export interface Approximation {
    readonly sign: '' | '-';
    readonly exponent: number | null;
    readonly digits: string;
}

const strip = (n: bigint, factor: bigint): [number, bigint] => {
    let count = 0;
    let rest = n;
    while (rest % factor === 0n) {
        rest /= factor;
        count += 1;
    }
    return [count, rest];
};

/** `n / d`'s decimal in full, when `d` has no prime factor but 2 and 5. */
const decimalSpelling = (n: bigint, d: bigint): string | null => {
    const [twos, afterTwos] = strip(d, 2n);
    const [fives, rest] = strip(afterTwos, 5n);
    if (rest !== 1n) return null;
    const places = Math.max(twos, fives);
    const scaled = (abs(n) * pow10(places)) / d;
    return `${n < 0n ? '-' : ''}${trimZeros(spell(scaled, places))}`;
};

const significantDigits = (text: string): number => text.replace(/[^0-9]/gu, '').replace(/^0+/u, '').length;

const gcd = (a: bigint, b: bigint): bigint => {
    let [x, y] = [abs(a), abs(b)];
    while (y !== 0n) [x, y] = [y, x % y];
    return x;
};

/**
 * The greatest denominator a number written exactly as a decimal can have
 * in lowest terms: at most fifteen significant digits and an exponent of
 * -6 or more leave at most twenty digits after the point, so 10^20.
 */
const EXACT_DENOMINATOR = pow10(EXACT_DIGITS - 1 - MIN_EXPONENT);

/** The sign, exponent and first seventeen digits (cut) of `n / d`, any signs, `d` not 0. */
const partsOf = (numerator: bigint, denominator: bigint): Approximation => {
    const n = abs(numerator);
    const d = abs(denominator);
    const exponent = n === 0n ? null : exponentOf(n, d);
    return {
        sign: numerator < 0n !== denominator < 0n && n !== 0n ? '-' : '',
        exponent,
        digits: exponent === null ? '' : leadingDigits(n, d, exponent, 17)
    };
};

/**
 * A number `n / d` as Rikyu Builder writes it, an approximation to
 * `significant` digits. A denominator past 10^20 is taken to be in lowest
 * terms, as every number crossing from a guest is (`GuestData`), so such a
 * number is rounded at once: it cannot be a decimal of fifteen digits, and
 * reducing a fraction of many thousand digits would take seconds.
 */
export const showRational = (numerator: bigint, denominator: bigint, significant = SIGNIFICANT): string => {
    if (denominator === 0n) return `${numerator === 0n ? 0 : 1}/0`;
    if (numerator === 0n) return '0';
    if (abs(denominator) > EXACT_DENOMINATOR) {
        const parts = partsOf(numerator, denominator);
        return approximate(parts.sign, parts.exponent, parts.digits, significant);
    }
    const divisor = gcd(numerator, denominator);
    const sign = numerator < 0n !== denominator < 0n ? -1n : 1n;
    const n = (abs(numerator) / divisor) * sign;
    const d = abs(denominator) / divisor;
    const exponent = exponentOf(abs(n), d);
    const exact = decimalSpelling(n, d);
    if (exact !== null && significantDigits(exact) <= EXACT_DIGITS
        && exponent !== null && exponent >= MIN_EXPONENT && exponent <= MAX_EXPONENT) {
        return exact;
    }
    return approximate(n < 0n ? '-' : '', exponent, exponent === null ? '' : leadingDigits(abs(n), d, exponent, 17), significant);
};

/** A decimal numeral (`518.4`, `1e+21`, `-2.5e-7`) as the rational it names. */
const rationalOfDecimal = (text: string): [bigint, bigint] => {
    const [mantissa = '0', power = '0'] = text.toLowerCase().split('e');
    const [whole = '0', part = ''] = mantissa.split('.');
    const n = BigInt(`${whole}${part}`.replace(/^(-?)$/u, '$10'));
    const e = Number(power) - part.length;
    return e >= 0 ? [n * pow10(e), 1n] : [n, pow10(-e)];
};

const FLOAT_DIGITS = 15;

/**
 * A finite float as Rikyu Builder writes it: the shortest decimal that reads
 * back as it, while that has at most fifteen significant digits; any other
 * float is rounded as a number that is no decimal is, and marked.
 */
const showFloat = (v: number, significant: number): string => {
    const [n, d] = Number(v.toPrecision(FLOAT_DIGITS)) === v ? rationalOfDecimal(String(v)) : rationalOfFloat(v);
    return showRational(n, d, significant);
};

/** The exact rational a binary float is; NaN is `0/0` and either infinity `1/0`. */
export const rationalOfFloat = (v: number): [bigint, bigint] => {
    if (Number.isNaN(v)) return [0n, 0n];
    if (!Number.isFinite(v)) return [1n, 0n];
    if (v === 0) return [0n, 1n];
    const view = new DataView(new ArrayBuffer(8));
    view.setFloat64(0, v);
    const bits = view.getBigUint64(0);
    const negative = bits >> 63n === 1n;
    const biased = Number((bits >> 52n) & 0x7ffn);
    const fraction = bits & ((1n << 52n) - 1n);
    const [mantissa, exponent] = biased === 0 ? [fraction, -1074] : [fraction | (1n << 52n), biased - 1075];
    const signed = negative ? -mantissa : mantissa;
    if (exponent >= 0) return [signed << BigInt(exponent), 1n];
    // In lowest terms: the denominator is a power of two.
    let [n, shift] = [signed, -exponent];
    while (shift > 0 && (n & 1n) === 0n) {
        n >>= 1n;
        shift -= 1;
    }
    return [n, 1n << BigInt(shift)];
};

/**
 * `n / d` with exactly `places` digits after the point, a tie away from
 * zero, marked `≈` unless that is the number exactly (`1/3` at two places
 * is `≈0.33`, `1/4` is `0.25`). The two points over zero have no decimal
 * and are written as themselves.
 */
export const showFixed = (numerator: bigint, denominator: bigint, places: number): string => {
    if (denominator === 0n) return showRational(numerator, denominator);
    const negative = numerator < 0n !== denominator < 0n;
    const scaled = abs(numerator) * pow10(places);
    const d = abs(denominator);
    let kept = scaled / d;
    const rest = scaled % d;
    if (rest * 2n >= d) kept += 1n;
    const sign = negative && kept !== 0n ? '-' : '';
    return `${rest === 0n ? '' : '≈'}${sign}${spell(kept, places)}`;
};

/** An exact irrational, given by its sign, exponent and leading digits, at `places` digits after the point. */
const fixedReal = (sign: string, exponent: number | null, digits: string, places: number): string => {
    const count = exponent === null ? 0 : exponent + 1 + places;
    const kept = count <= 0 ? (count === 0 && Number(digits[0] ?? '0') >= 5 ? 1n : 0n) : roundDigits(digits, count);
    return `≈${kept === 0n ? '' : sign}${spell(kept, places)}`;
};

const showNumberAt = (value: GuestValue, places: number): string | null => {
    switch (value.t) {
        case 'num':
            return showFixed(BigInt(value.n), BigInt(value.d), places);
        case 'float': {
            const [n, d] = Number.isFinite(value.v) && Number(value.v.toPrecision(FLOAT_DIGITS)) === value.v
                ? rationalOfDecimal(String(value.v))
                : rationalOfFloat(value.v);
            return showFixed(n, d, places);
        }
        case 'real':
            return fixedReal(value.sign, value.exponent, value.digits, places);
        default:
            return null;
    }
};

const showNumber = (value: GuestValue, significant: number): string | null => {
    switch (value.t) {
        case 'num':
            return showRational(BigInt(value.n), BigInt(value.d), significant);
        case 'float': {
            if (Number.isFinite(value.v)) return showFloat(value.v, significant);
            const [n, d] = rationalOfFloat(value.v);
            return showRational(n, d, significant);
        }
        case 'real':
            return approximate(value.sign, value.exponent, value.digits, significant);
        default:
            return null;
    }
};

/**
 * The parts `value` is rounded from when Rikyu Builder writes it with a
 * `≈`, worked out once so a shape too narrow for ten digits can try fewer
 * (`showApproximation`) without reading a long number again; null for a
 * value that is no number.
 */
export const approximationOf = (value: GuestValue): Approximation | null => {
    switch (value.t) {
        case 'num': {
            const d = BigInt(value.d);
            return d === 0n ? null : partsOf(BigInt(value.n), d);
        }
        case 'float': {
            if (!Number.isFinite(value.v)) return null;
            const [n, d] = Number(value.v.toPrecision(FLOAT_DIGITS)) === value.v ? rationalOfDecimal(String(value.v)) : rationalOfFloat(value.v);
            return partsOf(n, d);
        }
        case 'real':
            return { sign: value.sign, exponent: value.exponent, digits: value.digits };
        default:
            return null;
    }
};

/** A number given by `approximationOf`, rounded to `significant` digits and marked, as `showValue` writes it. */
export const showApproximation = (parts: Approximation, significant: number): string =>
    approximate(parts.sign, parts.exponent, parts.digits, significant);

/**
 * Rikyu Builder's own notation, in which every shape shows its value whatever
 * language its formulas are in: `[ 1 2 ]`, `{ key: value }`, NIL, TRUE.
 * It is also how Ajisai writes a value, so what a shape shows can be
 * written back into an Ajisai formula as it stands.
 */
export const RIKYU_BUILDER_NOTATION: Notation = {
    nil: 'NIL',
    true: 'TRUE',
    false: 'FALSE',
    // The brackets stay with their first and last elements, so a narrow shape breaks a List between elements only.
    list: (items) => (items.length === 0 ? '[ ]' : `[\u00a0${items.join(' ')}\u00a0]`),
    record: (entries) => (entries.length === 0 ? '{ }' : `{\u00a0${entries.map(([key, item]) => `${key}: ${item}`).join(' ')}\u00a0}`),
    quote: (text) => `'${text}'`,
    bareKey: (text) => /^[^\s'[\]{}:.#][^\s'[\]{}:#]*$/u.test(text)
};

/** Ajisai's notation for writing a value into a formula: Rikyu Builder's own. */
export const AJISAI_NOTATION: Notation = RIKYU_BUILDER_NOTATION;

/**
 * How a value is written: its notation, the most significant digits an
 * approximation may have, and, given, how many digits a number has after
 * the point (a shape's Decimal places), in place of the rule above.
 */
export interface ShowOptions {
    readonly notation?: Notation;
    readonly significant?: number;
    readonly places?: number | null;
    readonly grouping?: boolean;
}

/**
 * `text`, a number as written above, with a comma between every three
 * digits before the point (`≈-1234567.5` → `≈-1,234,567.5`), as a shape
 * with Digit grouping writes it. The two points over zero, an exponent
 * and the digits after the point are left as they are.
 */
export const groupDigits = (text: string): string => {
    if (text.endsWith('/0')) return text;
    const match = /^(≈?-?)(\d+)(.*)$/su.exec(text);
    if (match === null) return text;
    const [, sign = '', whole = '', rest = ''] = match;
    return `${sign}${whole.replace(/\B(?=(\d{3})+$)/gu, ',')}${rest}`;
};

/** A value inside a List or Record: a String in quotes, as a program writes it. */
const showInside = (value: GuestValue, options: ShowOptions): string =>
    value.t === 'str' ? (options.notation ?? RIKYU_BUILDER_NOTATION).quote(value.v) : showValue(value, options);

/**
 * `value` as a shape shows it: a String as its text, a number by the rule
 * above, a List, a Record, NIL and a
 * truth value in Rikyu Builder's notation (`[ … ]`, `{ key: value … }`,
 * NIL, TRUE), whatever the formulas' language, a date, a time or a time
 * zone as ISO 8601 writes it (`time-values.ts`); `options.notation` is
 * for writing a value into a formula in that language instead.
 */
export const showValue = (value: GuestValue, options: ShowOptions = {}): string => {
    const notation = options.notation ?? RIKYU_BUILDER_NOTATION;
    if (value.t === 'record' && options.notation === undefined) {
        const time = timeText(value);
        if (time !== null) return time;
    }
    const number = options.places != null
        ? showNumberAt(value, options.places)
        : showNumber(value, options.significant ?? SIGNIFICANT);
    if (number !== null) return options.grouping === true ? groupDigits(number) : number;
    switch (value.t) {
        case 'str':
            return value.v;
        case 'bool':
            return value.v ? notation.true : notation.false;
        case 'nil':
            return notation.nil;
        case 'sym':
            return value.v;
        case 'list':
            return notation.list(value.items.map((item) => showInside(item, options)));
        case 'record':
            return notation.record(value.entries.map(([key, item]) => [
                key.t === 'str' && notation.bareKey(key.v) ? key.v : showInside(key, options),
                showInside(item, options)
            ] as const));
        default:
            return '';
    }
};

/**
 * Which of the two points over zero `value` is, if it is one: `1/0`, a
 * number divided by zero, or `0/0`, zero divided by zero (from a float,
 * an infinity or NaN). A shape marks them, as they read as numbers and
 * are not.
 */
export const overZero = (value: GuestValue): '1/0' | '0/0' | null => {
    if (value.t === 'num' && BigInt(value.d) === 0n) return BigInt(value.n) === 0n ? '0/0' : '1/0';
    if (value.t === 'float' && !Number.isFinite(value.v)) return Number.isNaN(value.v) ? '0/0' : '1/0';
    return null;
};

/** Whether `value` is a number of any kind. */
export const isNumber = (value: GuestValue): boolean => value.t === 'num' || value.t === 'float' || value.t === 'real';

/** `value` written exactly, as its language writes it where it says, else as shown. */
export const exactText = (value: GuestValue): string =>
    // A float's shortest decimal reads back as that very float.
    value.exact ?? (value.t === 'float' ? String(value.v) : showValue(value));

/** How many elements of a long List or Record a short writing shows. */
const SHORT_ITEMS = 8;

/** A List's size: `32 × 32` for a List of Lists all as long, else its length. */
const listSize = (items: readonly GuestValue[]): string => {
    const first = items[0];
    if (first?.t === 'list' && items.every((item) => item.t === 'list' && item.items.length === first.items.length)) {
        return `${items.length} × ${first.items.length}`;
    }
    return String(items.length);
};

/**
 * `value` written short, for a line that tells what a formula gives now (a
 * Next value, a rule, an effect): at most `room` characters, a long List or
 * Record cut after its first elements and its size added
 * (`[ [ 0 0 0 … (32 × 32)`), so a large value never fills the panel. Only
 * the first elements are written at all.
 */
export const shortValue = (value: GuestValue, room = 40): string => {
    const long = (value.t === 'list' && value.items.length > SHORT_ITEMS) || (value.t === 'record' && value.entries.length > SHORT_ITEMS);
    const shown = value.t === 'list' && long
        ? showValue({ t: 'list', items: value.items.slice(0, SHORT_ITEMS) })
        : value.t === 'record' && long ? showValue({ t: 'record', entries: value.entries.slice(0, SHORT_ITEMS) }) : showValue(value);
    const size = value.t === 'list' ? listSize(value.items) : value.t === 'record' ? `${value.entries.length} keys` : '';
    if (!long && shown.length <= room) return shown;
    const cut = shown.length > room ? shown.slice(0, room - 1) : shown.replace(/[\u00a0 ]*[\]}]$/u, ' ');
    return `${cut.trimEnd()} … (${size || `${shown.length} characters`})`;
};

/** The longest exact value written whole as a title; a longer one gives its start and its length. */
const EXACT_TITLE_LENGTH = 1000;

/** `text`, an exact value, short enough for a title: its first 200 characters and how long it is, when it is long (`… (247,113 characters)`). */
export const shortExact = (text: string): string =>
    text.length <= EXACT_TITLE_LENGTH ? text : `${text.slice(0, 200)}… (${text.length.toLocaleString('en-US')} characters)`;
