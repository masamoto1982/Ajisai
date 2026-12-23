// The schedule (Gantt) trial's findings on drawings and boards (S-07 …
// S-10, S-16), each from its reproduction steps.

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../wasm/generated/ajisai_core.js';
import type { AjisaiInterpreter } from '../wasm-interpreter-types';
import { isGuestError, type GuestLanguage, type GuestValue } from '../rikyu-builder/guest-language';
import { readDrawing } from '../rikyu-builder/draw-items';
import { boardGrid, cssColor } from '../rikyu-builder/card-model';
import { showValue } from '../rikyu-builder/value-display';
import { ajisaiGuest } from './ajisai/ajisai-guest';
import { loadLuaGuest } from './lua/lua-guest';

wasm.initSync({ module: readFileSync(new URL('../wasm/generated/ajisai_core_bg.wasm', import.meta.url)) });

let guests: Record<'Ajisai' | 'Lua', GuestLanguage>;
beforeAll(async () => {
    guests = { Ajisai: ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter), Lua: await loadLuaGuest() };
});

const show = (value: GuestValue): string => showValue(value);
const value = (language: 'Ajisai' | 'Lua', formula: string): GuestValue => {
    const got = guests[language].evaluate(formula, {});
    if (isGuestError(got)) throw new Error(got.error);
    return got;
};
const BOUND = "[ 0 40 ] 'xs' BIND [ 2 20 ] 'ys' BIND [ 30 20 ] 'ws' BIND ";

describe('S-07: names written inside [ ] in a rect', () => {
    it('says the name is a Symbol and how to write it so its value is used', () => {
        const drawing = readDrawing(value('Ajisai', `${BOUND}{ rect: [ xs ys ws 16 ] }`), show)!;
        expect(drawing.problems).toEqual(['Item 1: xs is a name inside [ ]; write { xs ys ws 16 } to use its value']);
    });
    it('draws as before written in { }', () => {
        const drawing = readDrawing(value('Ajisai', `${BOUND}{ rect: { xs ys ws 16 } }`), show)!;
        expect(drawing.problems).toEqual([]);
        expect(drawing.items).toHaveLength(2);
    });
});

describe('S-08: a key a drawing or a board does not read', () => {
    it('is said with the keys a drawing reads, the rest still drawn', () => {
        const drawing = readDrawing(value('Ajisai', "{ rect: [ 0 0 10 10 ] stroke: 'red' }"), show)!;
        expect(drawing.problems).toHaveLength(1);
        expect(drawing.problems[0]).toMatch(/^Item 1: stroke is not a key a drawing reads; it reads .*\bline\b/u);
        expect(drawing.items).toHaveLength(1);
    });
    it('is said on a board, which also takes colour for color', () => {
        const grid = boardGrid(value('Ajisai', "{ text: '4' colour: 'grey-3' } { text: '5' stroke: 1 } 2 COLLECT 1 COLLECT"), show)!;
        expect(grid.squares[0]![0]!.color).toBe('grey-3');
        expect(grid.problems).toEqual(['Row 1, column 2: stroke is not a key a square reads; it reads fill, text and color (or colour)']);
    });
});

describe('S-09: a board reads colours as a drawing does', () => {
    it('fills a square with #9ecae1', () => {
        const grid = boardGrid(value('Ajisai', "{ text: '4' fill: '#9ecae1' } 1 COLLECT"), show)!;
        expect(grid.squares[0]![0]).toMatchObject({ fill: '#9ecae1', text: '4' });
        expect(cssColor(grid.squares[0]![0]!.fill!)).toBe('#9ecae1');
        expect(grid.problems).toEqual([]);
    });
    it('says the names it can use for one it cannot read', () => {
        const grid = boardGrid(value('Lua', "{ { text = '4', fill = 'lightblue' } }"), show)!;
        expect(grid.problems[0]).toMatch(/^Row 1, column 1: fill is not a colour: lightblue; use a palette name \(blue-1 to blue-4/u);
        const drawing = readDrawing(value('Lua', "{ rect = {0, 0, 4, 4}, fill = 'lightblue' }"), show)!;
        expect(drawing.problems[0]).toMatch(/fill is not a colour: lightblue; use a palette name \(blue-1 to blue-4/u);
    });
    it('still writes a String written in a square as text', () => {
        const grid = boardGrid(value('Ajisai', "[ '#9ecae1' 'lightblue' ]"), show)!;
        expect(grid.squares[0]!.map((square) => [square.fill, square.text])).toEqual([[null, '#9ecae1'], [null, 'lightblue']]);
    });
});

describe('S-16: a drawing clipped to a box', () => {
    it('keeps the clip with each thing drawn, and draws as before without one', () => {
        const clipped = readDrawing(value('Ajisai', '{ rect: [ -20 0 60 10 ] clip: [ 0 0 100 50 ] }'), show)!;
        expect(clipped.items[0]).toMatchObject({ kind: 'rect', clip: [0, 0, 100, 50] });
        const plain = readDrawing(value('Ajisai', '{ rect: [ -20 0 60 10 ] }'), show)!;
        expect(plain.items[0]).not.toHaveProperty('clip');
        const bad = readDrawing(value('Ajisai', '{ rect: [ 0 0 6 6 ] clip: [ 0 0 ] }'), show)!;
        expect(bad.problems[0]).toMatch(/clip is \[ x y width height \]/u);
    });
});
