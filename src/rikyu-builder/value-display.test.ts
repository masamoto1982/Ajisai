// How a shape writes its value: exactly, or marked `≈`, the same whatever
// language worked it out.

import { describe, expect, it } from 'vitest';
import type { GuestValue } from './guest-language';
import { RIKYU_BUILDER_NOTATION, exactText, groupDigits, overZero, rationalOfFloat, showFixed, showRational, shortValue, showValue } from './value-display';

const num = (n: bigint | number, d: bigint | number = 1): GuestValue => ({ t: 'num', n: String(n), d: String(d) });

describe('a number is written exactly or marked approximate', () => {
    it('writes a finite decimal in full and rounds anything else to ten digits', () => {
        expect(showRational(1n, 3n)).toBe('≈0.3333333333');
        expect(showRational(-2n, 3n)).toBe('≈-0.6666666667');
        expect(showRational(1n, 1024n)).toBe('0.0009765625');
        expect(showRational(1433n, 20n)).toBe('71.65');
        expect(showRational(0n, 5n)).toBe('0');
        expect(showRational(6n, 3n)).toBe('2');
        expect(showRational(2n ** 100n, 1n)).toBe('≈1.2676506e30');
        expect(showRational(1n, 3n * 10n ** 20n)).toBe('≈3.333333333e-21');
        // 10 - 1/(3·10^11) rounds up to 10.
        expect(showRational(10n * 3n * 10n ** 11n - 1n, 3n * 10n ** 11n)).toBe('≈10');
        // (3/2)^50, past 64 bits.
        expect(showRational(3n ** 50n, 2n ** 50n)).toBe('≈637621500.2');
        // A finite decimal too long for a shape is rounded too.
        expect(showRational(1n, 2n ** 30n)).toBe('≈9.313225746e-10');
        expect(showRational(123456789012345678n, 1n)).toBe('≈1.23456789e17');
        // A tie is rounded away from zero.
        expect(showRational(-123456789050000000000n, 1n)).toBe('≈-1.234567891e20');
    });

    it('writes the two points over zero as they are', () => {
        expect(showRational(1n, 0n)).toBe('1/0');
        expect(showRational(-7n, 0n)).toBe('1/0');
        expect(showRational(0n, 0n)).toBe('0/0');
    });

    it('rounds an irrational from its leading digits', () => {
        const root: GuestValue = { t: 'real', sign: '', exponent: 0, digits: '14142135623730950', exact: 'sqrt(2)' };
        expect(showValue(root)).toBe('≈1.414213562');
        expect(exactText(root)).toBe('sqrt(2)');
        expect(showValue({ t: 'real', sign: '-', exponent: -3, digits: '14142135623730950' })).toBe('≈-0.001414213562');
        expect(showValue({ t: 'real', sign: '', exponent: 20, digits: '99999999999999999' })).toBe('≈1e21');
        expect(showValue({ t: 'real', sign: '', exponent: null, digits: '' })).toBe('≈0');
    });

    it('writes a float as its shortest decimal, marked only when that is cut to fifteen digits', () => {
        expect(rationalOfFloat(0.5)).toEqual([1n, 2n]);
        expect(rationalOfFloat(-3)).toEqual([-3n, 1n]);
        expect(rationalOfFloat(0.1)).toEqual([3602879701896397n, 36028797018963968n]);
        expect(rationalOfFloat(Number.NaN)).toEqual([0n, 0n]);
        expect(rationalOfFloat(-Infinity)).toEqual([1n, 0n]);
        expect(showValue({ t: 'float', v: 0.1 })).toBe('0.1');
        expect(showValue({ t: 'float', v: 388.8 })).toBe('388.8');
        expect(showValue({ t: 'float', v: 0.25 })).toBe('0.25');
        expect(showValue({ t: 'float', v: 0.1 + 0.2 })).toBe('≈0.3');
        expect(showValue({ t: 'float', v: 480 * 1.08 })).toBe('≈518.4');
        expect(exactText({ t: 'float', v: 480 * 1.08 })).toBe('518.4000000000001');
        expect(showValue({ t: 'float', v: 120 / 7 })).toBe('≈17.14285714');
        expect(showValue({ t: 'float', v: 120 / 7 }, { significant: 4 })).toBe('≈17.14');
        expect(showValue({ t: 'float', v: 5e-324 })).toBe('≈5e-324');
        expect(showRational(1n, 10n ** 401n)).toBe('≈0');
    });

});

describe('a value is written as a shape shows it', () => {
    it('writes text bare at the top and quoted inside', () => {
        expect(showValue({ t: 'str', v: 'tea' })).toBe('tea');
        expect(showValue({ t: 'list', items: [num(1, 3), num(1433, 20), { t: 'str', v: 'tea' }, { t: 'nil' }] }))
            .toBe("[\u00a0≈0.3333333333 71.65 'tea' NIL\u00a0]");
        expect(showValue({ t: 'list', items: [] })).toBe('[ ]');
        expect(showValue({ t: 'bool', v: false })).toBe('FALSE');
        expect(showValue({ t: 'sym', v: 'MUL' })).toBe('MUL');
        expect(showValue({ t: 'record', entries: [[{ t: 'str', v: 'item' }, { t: 'str', v: 'tea' }], [{ t: 'str', v: 'price' }, num(1, 2)]] }))
            .toBe("{\u00a0item: 'tea' price: 0.5\u00a0}");
        expect(showValue({ t: 'record', entries: [] })).toBe('{ }');
        expect(exactText(num(1, 3))).toBe('≈0.3333333333');
    });
});

describe('the points over zero', () => {
    it('are values a shape marks: 1/0 and 0/0, from a fraction or a float', () => {
        expect(showValue(num(1, 0))).toBe('1/0');
        expect(overZero(num(-5, 0))).toBe('1/0');
        expect(overZero(num(0, 0))).toBe('0/0');
        expect(overZero({ t: 'float', v: Infinity })).toBe('1/0');
        expect(overZero({ t: 'float', v: Number.NaN })).toBe('0/0');
        expect(overZero(num(3))).toBeNull();
    });
});

describe('a shape\'s Decimal places', () => {
    it('writes a number with that many digits, a tie away from zero, marked unless exact', () => {
        expect(showFixed(1n, 3n, 2)).toBe('≈0.33');
        expect(showFixed(2n, 3n, 2)).toBe('≈0.67');
        expect(showFixed(1n, 4n, 2)).toBe('0.25');
        expect(showFixed(1n, 8n, 2)).toBe('≈0.13');
        expect(showFixed(-1n, 8n, 2)).toBe('≈-0.13');
        expect(showFixed(-1n, 1000n, 2)).toBe('≈0.00');
        expect(showFixed(5n, 2n, 0)).toBe('≈3');
        expect(showFixed(12345n, 1n, 2)).toBe('12345.00');
        expect(showFixed(1n, 0n, 2)).toBe('1/0');
        expect(showFixed(0n, 0n, 2)).toBe('0/0');
    });

    it('applies to floats, exact irrationals and the numbers inside a List, never to the value', () => {
        expect(showValue({ t: 'float', v: 0.1 }, { places: 3 })).toBe('0.100');
        expect(showValue({ t: 'real', sign: '', exponent: 0, digits: '14142135623730950' }, { places: 3 })).toBe('≈1.414');
        expect(showValue({ t: 'real', sign: '-', exponent: -3, digits: '12345678901234567' }, { places: 2 })).toBe('≈0.00');
        expect(showValue({ t: 'list', items: [num(1, 2), num(1, 3)] }, { places: 1 })).toBe(RIKYU_BUILDER_NOTATION.list(['0.5', '≈0.3']));
        expect(showValue(num(1, 3), { places: null })).toBe('≈0.3333333333');
    });
});

describe('digit grouping', () => {
    it('puts a comma between every three digits before the point, and nowhere else', () => {
        expect(showValue(num(1234567, 1), { grouping: true })).toBe('1,234,567');
        expect(showValue(num(-12345675, 10), { grouping: true })).toBe('-1,234,567.5');
        expect(showValue(num(1000000, 3), { grouping: true, places: 2 })).toBe('≈333,333.33');
        expect(showValue(num(999, 1), { grouping: true })).toBe('999');
        expect(showValue(num(1, 3), { grouping: true })).toBe('≈0.3333333333');
        expect(groupDigits('≈1.2676506e30')).toBe('≈1.2676506e30');
        expect(showValue(num(1, 0), { grouping: true })).toBe('1/0');
        expect(showValue({ t: 'list', items: [num(12000, 1), { t: 'str', v: '12000' }] }, { grouping: true }))
            .toBe(RIKYU_BUILDER_NOTATION.list(['12,000', "'12000'"]));
        expect(showValue({ t: 'str', v: '1234567' }, { grouping: true })).toBe('1234567');
        expect(showValue(num(1234567, 1))).toBe('1234567');
    });
});

describe('a value written short for a panel (試験 4 B-6)', () => {
    const grid = (n: number): GuestValue => ({ t: 'list', items: Array.from({ length: n }, () => ({ t: 'list', items: Array.from({ length: n }, () => num(0)) })) });
    it('cuts a large List and gives its size', () => {
        const text = shortValue(grid(128));
        expect(text.length).toBeLessThan(60);
        expect(text).toMatch(/^\[\u00a0\[\u00a00 0 0 .*… \(128 × 128\)$/u);
        expect(shortValue({ t: 'list', items: Array.from({ length: 20 }, (_, i) => num(i)) })).toBe('[\u00a00 1 2 3 4 5 6 7 … (20)');
    });
    it('writes a short value whole', () => {
        expect(shortValue(num(3))).toBe('3');
        expect(shortValue({ t: 'list', items: [num(1), num(2)] })).toBe('[\u00a01 2\u00a0]');
        expect(shortValue({ t: 'bool', v: true })).toBe('TRUE');
    });
});
