// A number of many thousand digits is written as quickly as a short one
// (試験 4 A-1): a denominator past 10^20 is in lowest terms and cannot be a
// decimal of fifteen digits, so it is rounded at once, and what is written
// is the same as before, which reduced every fraction first.

import { describe, expect, it } from 'vitest';
import { approximationOf, rationalOfFloat, shortExact, showApproximation, showRational, showValue } from './value-display';

// The writing as it was before (main 4cea540), kept here to compare against.
const SIGNIFICANT = 10;
const EXACT_DIGITS = 15;
const MIN_EXPONENT = -6;
const MAX_EXPONENT = 14;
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

/** A number `n / d` as Rikyu Builder writes it, an approximation to `significant` digits. */
const oldShowRational = (numerator: bigint, denominator: bigint, significant = SIGNIFICANT): string => {
    if (denominator === 0n) return `${numerator === 0n ? 0 : 1}/0`;
    const divisor = gcd(numerator, denominator);
    const sign = numerator < 0n !== denominator < 0n ? -1n : 1n;
    const n = (abs(numerator) / divisor) * sign;
    const d = abs(denominator) / divisor;
    if (n === 0n) return '0';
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
const oldShowFloat = (v: number): string => {
    const [n, d] = Number(v.toPrecision(FLOAT_DIGITS)) === v ? rationalOfDecimal(String(v)) : rationalOfFloat(v);
    return oldShowRational(n, d);
};

/** A small deterministic generator (MINSTD), so a failure can be run again. */
const generator = (seed: number): (() => number) => {
    let s = seed;
    return () => (s = (s * 48271) % 2147483647);
};
const bigOf = (next: () => number, digits: number): bigint => {
    let text = String(1 + (next() % 9));
    while (text.length < digits) text += String(next() % 10);
    return BigInt(text);
};
const lowest = (n: bigint, d: bigint): [bigint, bigint] => {
    const g = gcd(n, d);
    return [n / g, d / g];
};

describe('a long number is written as it was, at once', () => {
    it('writes every reduced fraction as before', () => {
        const next = generator(20261225);
        const cases: [bigint, bigint][] = [[0n, 1n], [1n, 0n], [-1n, 0n], [0n, 0n], [1n, 10n ** 20n], [1n, 10n ** 20n + 1n], [-7n, 2n ** 67n],
            [1n, 2n ** 66n], [3n, 5n ** 29n], [10n ** 30n + 1n, 10n ** 20n + 3n], [1n, 10n ** 401n + 7n], [-1n, 3n * 10n ** 500n], [5n ** 40n, 2n ** 70n]];
        for (let i = 0; i < 80000; i += 1) {
            const kind = i % 4;
            const n = bigOf(next, 1 + (next() % (kind === 0 ? 12 : 60))) * (next() % 2 === 0 ? -1n : 1n);
            const d = kind === 1
                ? 2n ** BigInt(next() % 80) * 5n ** BigInt(next() % 40)
                : bigOf(next, 1 + (next() % (kind === 2 ? 25 : 70)));
            cases.push(lowest(n, d));
        }
        const differing = cases.filter(([n, d]) => showRational(n, d) !== oldShowRational(n, d));
        expect(differing.map(([n, d]) => `${n}/${d}`).slice(0, 5)).toEqual([]);
        for (const [n, d] of cases.slice(0, 2000)) {
            for (const significant of [3, 6, 9]) expect(showRational(n, d, significant)).toBe(oldShowRational(n, d, significant));
        }
    });
    it('writes every float as before', () => {
        const next = generator(4);
        const view = new DataView(new ArrayBuffer(8));
        let checked = 0;
        for (let i = 0; i < 30000; i += 1) {
            view.setUint32(0, next() * 2 + (next() % 2));
            view.setUint32(4, next() * 2 + (next() % 2));
            const random = view.getFloat64(0);
            const v = i % 3 === 0 ? Number((next() / 1000).toFixed(next() % 8)) * (i % 2 === 0 ? 1 : -1) : random;
            if (!Number.isFinite(v)) continue;
            checked += 1;
            expect(showValue({ t: 'float', v })).toBe(oldShowFloat(v));
        }
        expect(checked).toBeGreaterThan(25000);
    });
    it('writes a fraction of 118,000 bits quickly', () => {
        const next = generator(7);
        // 3d + 1 and d have no common factor, so this is in lowest terms: 3 and a little more.
        const d = bigOf(next, 35600);
        const n = 3n * d + 1n;
        const start = performance.now();
        const text = showRational(n, d);
        const took = performance.now() - start;
        expect(text).toBe('≈3');
        expect(showRational(-n, d * 1000n + 1n)).toBe('≈-0.003');
        // About 6 ms here; it took some 2.6 s before.
        expect(took).toBeLessThan(500);
    });
    it('rounds again from parts read once, as a narrow shape does', () => {
        for (const value of [{ t: 'num', n: '1', d: '3' }, { t: 'num', n: '-2', d: '7' }, { t: 'float', v: 0.1 + 0.2 },
            { t: 'real', sign: '', exponent: 0, digits: '14142135623730950' }, { t: 'num', n: String(2n ** 100n), d: '1' }] as const) {
            const parts = approximationOf(value)!;
            for (let significant = 9; significant >= 3; significant -= 1) expect(showApproximation(parts, significant)).toBe(showValue(value, { significant }));
        }
        expect(approximationOf({ t: 'str', v: '1' })).toBeNull();
    });
    it('shortens a long exact value for a title', () => {
        expect(shortExact('123')).toBe('123');
        const long = '7'.repeat(247113);
        expect(shortExact(long)).toBe(`${'7'.repeat(200)}… (247,113 characters)`);
    });
});
