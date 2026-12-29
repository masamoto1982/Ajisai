import { describe, expect, it } from 'vitest';
import { completionAt, nameContext } from './suggestions';

const names = ['price', 'Sheet2.price', 'unit-price', 'MAP', 'MUL', 'math', 'number_text'];

describe('completions while a formula is typed', () => {
    it('offers names from the second character, letter case aside', () => {
        expect(completionAt('p', 1, names)).toBeNull();
        expect(completionAt('pr', 2, names)).toEqual({ start: 0, items: ['price'] });
        expect(completionAt('3 mu', 4, names)).toEqual({ start: 2, items: ['MUL'] });
        expect(completionAt('ma', 2, names)).toEqual({ start: 0, items: ['MAP', 'math'] });
    });
    it('completes a name after an operator or inside brackets', () => {
        expect(completionAt('qty*pri', 7, names)).toEqual({ start: 4, items: ['price'] });
        expect(completionAt('[ pr', 4, names)).toEqual({ start: 2, items: ['price'] });
        expect(completionAt('f(pri', 5, names)).toEqual({ start: 2, items: ['price'] });
    });
    it('keeps a name joined by a hyphen or a dot whole where one starts so', () => {
        expect(completionAt('unit-pr', 7, names)).toEqual({ start: 0, items: ['unit-price'] });
        expect(completionAt('Sheet2.pr', 9, names)).toEqual({ start: 0, items: ['Sheet2.price'] });
    });
    it('never starts inside a name, and offers nothing a name already spells out', () => {
        expect(completionAt('xprice', 6, ['price', 'rice'])).toBeNull();
        expect(completionAt('price', 5, ['price'])).toBeNull();
    });
    it('offers ten at most, in the order given', () => {
        const many = Array.from({ length: 15 }, (_, index) => `a${String(index).padStart(2, '0')}`);
        expect(completionAt('a0', 2, many)?.items).toHaveLength(10);
    });
});

describe('the context of a name typed (U-11)', () => {
    it('knows a name inside quotes and what stands before the quote', () => {
        expect(nameContext("items 'co", 9)).toEqual({ quoted: true, before: 'items ' });
        expect(nameContext('items co', 8)).toEqual({ quoted: false, before: 'items ' });
        expect(nameContext("Stock.moves \"qt", 15)).toEqual({ quoted: true, before: 'Stock.moves ' });
    });
});
