// The estimate and invoice workbook (fixtures/見積請求_空_*.json), run in
// both languages the way a person uses it: a customer registered, an
// estimate issued, an invoice made from it, the workbook saved and opened
// again. Every shape must show the same in Ajisai and in Lua, and the
// estimate must come to the amounts below, so a change to how Rikyu Builder
// works a workbook out can be checked against what it did before.

import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import * as wasm from '../wasm/generated/ajisai_core.js';
import type { AjisaiInterpreter } from '../wasm-interpreter-types';
import type { GuestLanguage } from '../rikyu-builder/guest-language';
import { ajisaiGuest } from './ajisai/ajisai-guest';
import { loadLuaGuest } from './lua/lua-guest';
import { Workbook } from './workbook-driver';

wasm.initSync({ module: readFileSync(new URL('../wasm/generated/ajisai_core_bg.wasm', import.meta.url)) });

const fixture = (language: string): unknown =>
    JSON.parse(readFileSync(new URL(`./fixtures/見積請求_空_${language}.json`, import.meta.url), 'utf8')) as unknown;

let guests: Record<'Ajisai' | 'Lua', GuestLanguage>;
beforeAll(async () => {
    guests = { Ajisai: ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter), Lua: await loadLuaGuest() };
});

/** A name as a person types it into a value shape in each language. */
const typedName = (language: 'Ajisai' | 'Lua', name: string): string => (language === 'Lua' ? `"${name}"` : name);

/** The workbook in `language`, used from empty: two customers registered, an estimate issued for the second, an invoice made from it. */
const used = (language: 'Ajisai' | 'Lua'): Workbook => {
    const book = new Workbook(fixture(language), guests[language]);
    book.type('Clients.newName', typedName(language, '株式会社山田'));
    book.press('Clients.register');
    book.type('Clients.newName', typedName(language, '合同会社佐藤'));
    book.press('Clients.register');
    book.choose('Quote.customer', 1);
    book.press('Quote.issue');
    book.press('Invoice.fromQuote');
    return book;
};

describe('the estimate and invoice workbook', () => {
    for (const language of ['Ajisai', 'Lua'] as const) {
        it(`comes to the estimate's amounts in ${language}, rounding each down`, () => {
            const shown = used(language).shown();
            expect([shown['Quote.a1'], shown['Quote.a2'], shown['Quote.a3']]).toEqual(['115000', '1656', '-5000']);
            expect([shown['Quote.subtotal'], shown['Quote.tax'], shown['Quote.total']]).toEqual(['111656', '11132', '122788']);
            expect(shown['Clients.count']).toBe('2');
            expect(shown['Quote.quoteNo']).toBe('2');
            expect([shown['Invoice.invNo'], shown['Invoice.invCustomer'], shown['Invoice.invTax'], shown['Invoice.invTotal']])
                .toEqual(['1', '合同会社佐藤', '11132', '122788']);
        });

        it(`shows the same after being saved and opened again in ${language}`, () => {
            const book = used(language);
            expect(book.reopened().shown()).toEqual(book.shown());
        });
    }

    it('shows every shape the same in both languages, empty and in use', () => {
        expect(new Workbook(fixture('Lua'), guests.Lua).shown()).toEqual(new Workbook(fixture('Ajisai'), guests.Ajisai).shown());
        const lua = used('Lua').shown();
        const ajisai = used('Ajisai').shown();
        expect(Object.keys(lua)).toEqual(Object.keys(ajisai));
        expect(lua).toEqual(ajisai);
        expect(Object.values(ajisai).filter((text) => text.startsWith('error'))).toEqual([]);
    });
});
