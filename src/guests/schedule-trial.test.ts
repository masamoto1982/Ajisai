// The findings of the schedule (Gantt) trial, each from its reproduction
// steps, in the languages it was found in (S-01 …).

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../wasm/generated/ajisai_core.js';
import type { AjisaiInterpreter } from '../wasm-interpreter-types';
import type { GuestLanguage } from '../rikyu-builder/guest-language';
import { ajisaiGuest } from './ajisai/ajisai-guest';
import { loadLuaGuest } from './lua/lua-guest';
import { Workbook } from './workbook-driver';

wasm.initSync({ module: readFileSync(new URL('../wasm/generated/ajisai_core_bg.wasm', import.meta.url)) });

let guests: Record<'Ajisai' | 'Lua', GuestLanguage>;
beforeAll(async () => {
    guests = { Ajisai: ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter), Lua: await loadLuaGuest() };
});

/** A one-sheet book of formula shapes, each `[name, formula]`, in `language`. */
export const shapes = (language: string, ...cells: [string, string][]): unknown => ({
    grid: 8,
    sheets: [{
        name: 'Sheet1',
        orientation: 'landscape',
        language,
        cards: cells.map(([name, text], index) => ({
            name, x: 16, y: 16 + index * 48, rows: 4, columns: 12, corners: 4,
            align: { across: 'center', down: 'middle' }, style: {}, cell: { kind: 'formula', text }
        }))
    }]
});

describe('S-01: a List of truth values read from another shape', () => {
    const read = (written: string, formula: string): string | undefined =>
        new Workbook(shapes('Ajisai', ['early', written], ['reader', formula]), guests.Ajisai).shown()['Sheet1.reader']?.replace(/\s+/gu, ' ');

    it('is the List written, its length and elements', () => {
        expect(read('[ TRUE FALSE ]', 'early LENGTH')).toBe('2');
        expect(read('[ TRUE FALSE ]', 'early 0 GET')).toBe('TRUE');
    });
    it('keeps nested Lists and a NIL inside as written', () => {
        expect(read('[ [ TRUE FALSE ] [ FALSE TRUE ] ]', 'early 1 GET')).toBe('[ FALSE TRUE ]');
        expect(read('[ TRUE NIL FALSE ]', 'early 1 GET NIL?')).toBe('TRUE');
        expect(read('[ TRUE NIL FALSE ]', 'early LENGTH')).toBe('3');
        expect(read('[ 1 NIL 2 ]', 'early 1 GET NIL?')).toBe('TRUE');
        expect(read('[ TRUE ]', 'early LENGTH')).toBe('1');
        expect(read('[ ]', 'early LENGTH')).toBe('0');
    });
    it('masks GET and chooses with SELECT', () => {
        expect(read('[ TRUE FALSE ]', "[ 'a' 'b' ] early GET")).toBe("[ 'a' ]");
        expect(read('[ TRUE FALSE ]', 'early [ 1 2 ] [ 3 4 ] SELECT'))
            .toBe(read('[ TRUE FALSE ]', '[ TRUE FALSE ] [ 1 2 ] [ 3 4 ] SELECT'));
    });
});
