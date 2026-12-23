// The schedule (Gantt) trial's finding on a name typed alone (S-11), from
// its reproduction steps, in both languages.

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../wasm/generated/ajisai_core.js';
import type { AjisaiInterpreter } from '../wasm-interpreter-types';
import type { GuestLanguage } from '../rikyu-builder/guest-language';
import { readableNames } from '../rikyu-builder/card-model';
import { ajisaiGuest } from './ajisai/ajisai-guest';
import { loadLuaGuest } from './lua/lua-guest';
import { Workbook } from './workbook-driver';

wasm.initSync({ module: readFileSync(new URL('../wasm/generated/ajisai_core_bg.wasm', import.meta.url)) });

let guests: Record<'Ajisai' | 'Lua', GuestLanguage>;
beforeAll(async () => {
    guests = { Ajisai: ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter), Lua: await loadLuaGuest() };
});

const shape = (name: string, text: string, kind = 'formula'): unknown => ({
    name, x: 16, y: 16, rows: 4, columns: 12, corners: 4, align: { across: 'center', down: 'middle' }, style: {}, cell: { kind, text }
});
const book = (language: string): unknown => ({
    grid: 8,
    sheets: [
        { name: 'Sheet1', orientation: 'landscape', language, cards: [shape('span', '35')] },
        { name: 'Sheet3', orientation: 'landscape', language, cards: [shape('month', '3'), shape('copy', '')] }
    ]
});

describe('S-11: a shape of another sheet named alone', () => {
    for (const language of ['Ajisai', 'Lua'] as const) {
        it(`reads it in ${language}`, () => {
            const sheet = new Workbook(book(language), guests[language]);
            sheet.type('Sheet3.copy', 'Sheet1.span');
            expect(sheet.shown()['Sheet3.copy']).toBe('35');
            // Ajisai reads a name no shape has as words; Lua, as before, a field of a sheet that has none.
            sheet.type('Sheet3.copy', 'Sheet1.nothing');
            expect(sheet.shown()['Sheet3.copy']).toBe(language === 'Ajisai' ? 'Sheet1.nothing' : "error: Sheet1 has no shape named 'nothing'");
            sheet.type('Sheet3.copy', 'month');
            expect(sheet.shown()['Sheet3.copy']).toBe('3');
        });
    }
    it('keeps text saved as text when the workbook is opened', () => {
        const saved = book('Ajisai') as { sheets: { cards: unknown[] }[] };
        saved.sheets[1]!.cards.push(shape('kept', 'Sheet1.span', 'text'));
        expect(new Workbook(saved, guests.Ajisai).shown()['Sheet3.kept']).toBe('Sheet1.span');
    });
    it('names every shape of every sheet through its sheet, and the home sheet\'s alone', () => {
        const sheets = [
            { id: 's1', name: 'Sheet1', orientation: 'landscape' as const, cards: [{ name: 'span' }] },
            { id: 's3', name: 'Sheet3', orientation: 'landscape' as const, cards: [{ name: 'month' }] }
        ] as unknown as Parameters<typeof readableNames>[0];
        expect([...readableNames(sheets, sheets[1]!)].sort()).toEqual(['MONTH', 'SHEET1.SPAN', 'SHEET3.MONTH']);
    });
});
