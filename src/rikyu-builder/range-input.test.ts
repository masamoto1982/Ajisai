// Sliders and knobs: a range read from its formula's value, and the value
// at a notch, exact from exact bounds.

import { describe, expect, it } from 'vitest';
import type { GuestValue } from './guest-language';
import { clampNotch, decimalOf, defaultNotch, fractionOf, notchAt, padValue, rangeStep, rangeValue, readPadRange, readRange, type Range } from './range-input';

const n = (num: number | string, d: number | string = 1): GuestValue => ({ t: 'num', n: String(num), d: String(d) });
const f = (v: number): GuestValue => ({ t: 'float', v });
const list = (...items: GuestValue[]): { value: GuestValue } => ({ value: { t: 'list', items } });
const read = (result?: { value?: GuestValue; error?: string }): Range => {
    const range = readRange(result);
    if ('problem' in range) throw new Error(range.problem);
    return range;
};

describe('slider and knob ranges', () => {
    it('is 0 to 100 by 1 with no formula', () => {
        const range = read();
        expect(range.steps).toBe(100);
        expect(rangeValue(range, 0)).toEqual(n(0));
        expect(rangeValue(range, 37)).toEqual(n(37));
    });

    it('works a step of 1/100 out exactly, never drifting', () => {
        const range = read(list(n(0), n(1), n(1, 100)));
        expect(range.steps).toBe(100);
        expect(rangeValue(range, 30)).toEqual(n(3, 10));
        expect(rangeValue(range, 100)).toEqual(n(1));
        expect(rangeStep(range)).toEqual(n(1, 100));
    });

    it('counts only whole steps, and keeps a notch within them', () => {
        const range = read(list(n(-1), n(2), n(2, 3)));
        expect(range.steps).toBe(4);
        expect(rangeValue(range, 4)).toEqual(n(5, 3));
        expect(rangeValue(range, 99)).toEqual(n(5, 3));
        expect(rangeValue(range, -3)).toEqual(n(-1));
        expect(clampNotch(range, 2.6)).toBe(3);
    });

    it('works in floating point when a bound is a float, landing on the greatest value', () => {
        const range = read(list(f(0), f(1), f(0.1)));
        expect(range.steps).toBe(10);
        expect(rangeValue(range, 10)).toEqual(f(1));
    });

    it('finds the notch nearest a place along it, and where a notch stands', () => {
        const range = read(list(n(0), n(10)));
        expect(notchAt(range, 0.34)).toBe(3);
        expect(notchAt(range, 2)).toBe(10);
        expect(fractionOf(range, 5)).toBe(0.5);
        expect(fractionOf(read(list(n(3), n(3))), 0)).toBe(0);
    });

    it('says what is wrong with a range it cannot take', () => {
        expect(readRange({ error: 'boom' })).toEqual({ problem: 'The range formula has an error: boom' });
        expect(readRange(list(n(1)))).toHaveProperty('problem');
        expect(readRange({ value: { t: 'str', v: 'x' } })).toHaveProperty('problem');
        expect(readRange(list(n(0), n(1), n(0)))).toEqual({ problem: 'The step must be more than 0' });
        expect(readRange(list(n(5), n(1)))).toEqual({ problem: 'The greatest value must not be less than the least' });
        expect(readRange(list(n(0), n(10_000_000)))).toHaveProperty('problem');
    });

    it('keeps a whole number from 0 to 100 where it stands when a value is made a slider', () => {
        expect(defaultNotch(n(42))).toBe(42);
        expect(defaultNotch(n(1, 2))).toBe(0);
        expect(defaultNotch(n(101))).toBe(0);
        expect(defaultNotch(null)).toBe(0);
    });
});

describe('XY pad ranges', () => {
    it('gives both ways one range, or each its own, and its value as {x, y, held}', () => {
        const one = readPadRange(list(n(0), n(10)));
        if ('problem' in one) throw new Error(one.problem);
        expect(one.x).toEqual(one.y);
        const two = readPadRange(list({ t: 'list', items: [n(20), n(8000), n(10)] }, { t: 'list', items: [n(0), n(1), n(1, 100)] }));
        if ('problem' in two) throw new Error(two.problem);
        expect(padValue(two, 3, 50, true)).toEqual({
            t: 'record',
            entries: [[{ t: 'str', v: 'x' }, n(50)], [{ t: 'str', v: 'y' }, n(1, 2)], [{ t: 'str', v: 'held' }, { t: 'bool', v: true }]]
        });
        const empty = readPadRange();
        if ('problem' in empty) throw new Error(empty.problem);
        expect(empty.x.steps).toBe(100);
    });

    it('says which way a range is wrong', () => {
        expect(readPadRange(list({ t: 'list', items: [n(0), n(1)] }, { t: 'list', items: [n(1), n(0)] }))).toEqual({ problem: 'Up: The greatest value must not be less than the least' });
        expect(readPadRange({ value: { t: 'str', v: 'x' } })).toHaveProperty('problem');
    });
});

describe('float ranges written as short decimals (G-01)', () => {
    const all = (range: Range): number[] => Array.from({ length: range.steps + 1 }, (_, k) => {
        const value = rangeValue(range, k);
        if (value.t !== 'float') throw new Error('not a float');
        return value.v;
    });

    it('steps {0, 2, 0.01} as the decimals they are, every one of its 201 values the float that decimal names', () => {
        const range = read(list(f(0), f(2), f(0.01)));
        expect(range.steps).toBe(200);
        all(range).forEach((v, k) => expect(String(v)).toBe(String(Number((k / 100).toFixed(2)))));
        expect(rangeValue(range, 70)).toEqual(f(0.7));
    });

    it('steps {0, 10, 0.001} to 10 without drifting', () => {
        const range = read(list(f(0), f(10), f(0.001)));
        expect(range.steps).toBe(10000);
        all(range).forEach((v, k) => expect(v).toBe(Number((k / 1000).toFixed(3))));
    });

    it('keeps a float of many digits, as 1/3, in floating point, so its greatest value is still 1', () => {
        const range = read(list(f(0), f(1), f(1 / 3)));
        expect(range.steps).toBe(3);
        expect(rangeValue(range, 3)).toEqual(f(1));
        expect(decimalOf(1 / 3)).toBeNull();
        expect(decimalOf(0.7)).toEqual({ n: 7n, d: 10n });
        expect(decimalOf(1e-7)).toEqual({ n: 1n, d: 10000000n });
        expect(decimalOf(-2.5)).toEqual({ n: -5n, d: 2n });
    });

    it('steps an XY pad\'s decimal ranges the same way', () => {
        const pad = readPadRange(list(f(0), f(2), f(0.01)));
        if ('problem' in pad) throw new Error(pad.problem);
        expect(padValue(pad, 57, 35, false)).toMatchObject({ entries: [[{ t: 'str', v: 'x' }, f(0.57)], [{ t: 'str', v: 'y' }, f(0.35)], expect.anything()] });
    });
});

