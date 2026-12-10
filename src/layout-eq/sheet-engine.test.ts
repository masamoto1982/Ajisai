// How Layout Eq works a workbook out, whatever the language: references
// by name, in the order they need, circular references and errors passed
// on, labels decided once. The guest here is a toy postfix language that
// knows `ADD` and `MUL` and integers, so nothing below depends on Ajisai.

import { describe, expect, it } from 'vitest';
import type { GuestLanguage, GuestValue } from './guest-language';
import { evaluateShapes, isPlainText, type EngineShape } from './sheet-engine';

const WORDS = new Set(['ADD', 'MUL']);
const words = (text: string): string[] => text.trim().split(/\s+/u).filter((word) => word !== '');

const toy: GuestLanguage = {
    name: 'Toy',
    read: (text) => {
        if (text.includes('(')) return { error: 'Toy has no parentheses' };
        const all = words(text);
        const names = all.filter((word) => !/^-?[0-9]+$/u.test(word) && !WORDS.has(word.toUpperCase()));
        return { names: [...new Set(names)], plain: all.length > 0 && names.length === all.length };
    },
    evaluate: (text, values) => {
        const stack: bigint[] = [];
        for (const word of words(text)) {
            if (/^-?[0-9]+$/u.test(word)) stack.push(BigInt(word));
            else if (WORDS.has(word.toUpperCase())) {
                const b = stack.pop();
                const a = stack.pop();
                if (a === undefined || b === undefined) return { error: `${word} needs two numbers` };
                stack.push(word.toUpperCase() === 'ADD' ? a + b : a * b);
            } else {
                const value = values[word];
                if (value?.t !== 'num') return { error: `Unknown word: ${word}` };
                stack.push(BigInt(value.n));
            }
        }
        if (stack.length !== 1) return { error: `leaves ${stack.length}` };
        return { t: 'num', n: String(stack[0]), d: '1' };
    },
    rename: (text) => text,
    reserved: (name) => WORDS.has(name.toUpperCase())
};

let ids = 0;
const shape = (name: string, text: string | null, kind: 'formula' | 'text' = 'formula', sheet = 'Sheet1'): EngineShape => ({
    id: `s${(ids += 1)}`,
    name,
    sheet,
    cell: text === null ? null : { kind, text }
});

const shown = (shapes: EngineShape[]): Record<string, string | undefined> => {
    const results = evaluateShapes(shapes, toy);
    return Object.fromEntries(shapes.map((each) => {
        const result = results.get(each.id)!;
        const value: GuestValue | undefined = result.value;
        return [each.name, result.error ?? (value?.t === 'num' ? value.n : value?.t === 'str' ? value.v : value?.t)];
    }));
};

describe('working a workbook out', () => {
    it('reads shapes by name, in the order their references need', () => {
        expect(shown([
            shape('total', 'price qty MUL'),
            shape('price', '120'),
            shape('qty', '3'),
            shape('more', 'TOTAL 1 add')
        ])).toEqual({ total: '360', price: '120', qty: '3', more: '361' });
    });

    it('reads a shape through its sheet, and only through the sheet it stands on', () => {
        expect(shown([
            shape('price', '120', 'formula', 'Data'),
            shape('a', 'Data.price 2 MUL', 'formula', 'Sheet1'),
            shape('b', 'Sheet1.price', 'formula', 'Sheet1')
        ])).toEqual({ price: '120', a: '240', b: "Sheet1 has no shape named 'price'" });
    });

    it('passes an error on, and finds a circular reference', () => {
        expect(shown([
            shape('bad', '1 ADD'),
            shape('reader', 'bad 1 ADD'),
            shape('a', 'b 1 ADD'),
            shape('b', 'a 1 ADD'),
            shape('self', 'self'),
            shape('unknown', 'nothing 1 ADD'),
            shape('odd', '(1)')
        ])).toEqual({
            bad: 'ADD needs two numbers',
            reader: 'Refers to bad, which has an error',
            a: 'Circular reference',
            b: 'Circular reference',
            self: 'Circular reference',
            unknown: 'Unknown word: nothing',
            odd: 'Toy has no parentheses'
        });
    });

    it('holds text as typed, an empty shape as NIL, and refuses a name the language uses', () => {
        expect(shown([
            shape('label', ' Unit price ', 'text'),
            shape('empty', null),
            shape('reads', 'empty'),
            shape('Mul', '3')
        ])).toEqual({ label: 'Unit price', empty: 'nil', reads: 'Unknown word: empty', Mul: "'Mul' already means something in Toy; rename this shape" });
    });
});

describe('telling text from a formula', () => {
    it('is text when the language reads plain words, none a shape\'s name, or cannot read it', () => {
        const names = new Set(['PRICE']);
        expect(isPlainText('Unit cost', names, toy)).toBe(true);
        expect(isPlainText('Unit price', names, toy)).toBe(false);
        expect(isPlainText('price 2 MUL', names, toy)).toBe(false);
        expect(isPlainText('42', names, toy)).toBe(false);
        expect(isPlainText('(a note)', names, toy)).toBe(true);
    });
});
