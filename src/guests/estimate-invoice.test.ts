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
import { isGuestError, type GuestLanguage, type GuestValue } from '../rikyu-builder/guest-language';
import { isPlainText, SheetEngine, type ShapeResult } from '../rikyu-builder/sheet-engine';
import { showValue } from '../rikyu-builder/value-display';
import {
    engineShapes,
    isSeed,
    namesReach,
    namesTrigger,
    NEXT_EXTRA,
    plainValue,
    readSavedBook,
    saveBook,
    setCardText,
    TRIGGER,
    type Card,
    type NameRules,
    type Sheet
} from '../rikyu-builder/card-model';
import { ajisaiGuest } from './ajisai/ajisai-guest';
import { loadLuaGuest } from './lua/lua-guest';

wasm.initSync({ module: readFileSync(new URL('../wasm/generated/ajisai_core_bg.wasm', import.meta.url)) });

const fixture = (language: string): unknown =>
    JSON.parse(readFileSync(new URL(`./fixtures/見積請求_空_${language}.json`, import.meta.url), 'utf8')) as unknown;

/**
 * A workbook used as the canvas uses it (`card-canvas.ts`): text typed into
 * a shape decided once as text or a formula, an input used moving on every
 * state whose Next value reads it (or TRIGGER on its sheet), each from the
 * values as they stood after the use.
 */
class Workbook {
    sheets: Sheet[];
    readonly engine: SheetEngine;
    private ids = 0;
    private trigger: string | null = null;
    private results = new Map<string, ShapeResult>();
    private extras = new Map<string, ReadonlyMap<string, ShapeResult>>();

    constructor(saved: unknown, private readonly guest: GuestLanguage) {
        const rules: NameRules = {
            references: (text) => {
                const read = guest.read(text);
                return isGuestError(read) ? null : read.names;
            },
            rename: (text, replacements) => guest.rename(text, replacements),
            reserved: (name) => guest.reserved(name),
            isPlainText: (text, names) => isPlainText(text, names, guest)
        };
        this.sheets = readSavedBook(saved, () => `card-${(this.ids += 1)}`, rules).sheets;
        this.engine = new SheetEngine(guest);
        this.work();
    }

    private work(): void {
        const globals: Record<string, GuestValue> = { [TRIGGER]: this.trigger === null ? { t: 'nil' } : { t: 'str', v: this.trigger } };
        const worked = this.engine.update(engineShapes(this.sheets), globals);
        this.results = worked.results;
        this.extras = worked.extras;
    }

    private find(at: string): { sheet: Sheet; card: Card } {
        const [sheetName, name] = at.split('.') as [string, string];
        const sheet = this.sheets.find((each) => each.name === sheetName)!;
        const card = sheet.cards.find((each) => each.name === name);
        if (!card) throw new Error(`no shape ${at}`);
        return { sheet, card };
    }

    /** Types `text` into a value shape, as the formula bar does. */
    type(at: string, text: string): void {
        const { sheet, card } = this.find(at);
        const names = new Set(sheet.cards.map((each) => each.name.toUpperCase()));
        setCardText(card, text, isPlainText(text, names, this.guest) ? 'text' : 'formula');
        this.work();
    }

    press(at: string): void {
        const { card } = this.find(at);
        const cell = card.cell!;
        card.cell = { ...cell, presses: (cell.presses ?? 0) + 1 };
        this.used(card);
    }

    /** Chooses a dropdown's option, counted from 0. */
    choose(at: string, index: number): void {
        const { card } = this.find(at);
        const options = this.extras.get(card.id)?.get('options')?.value;
        if (options?.t !== 'list') throw new Error(`${at} offers no options`);
        card.cell = { ...card.cell!, choice: plainValue(options.items[index]!) };
        this.used(card);
    }

    private used(input: Card): void {
        this.trigger = input.name;
        this.work();
        const home = this.sheets.find((sheet) => sheet.cards.includes(input))!;
        for (const reader of this.sheets) for (const card of reader.cards) {
            const cell = card.cell;
            if (cell?.kind !== 'state' || !card.next) continue;
            const read = this.guest.read(card.next);
            if (isGuestError(read)) continue;
            if (!namesReach(read.names, input, home, reader) && !(reader === home && namesTrigger(read.names, reader))) continue;
            const result = this.extras.get(card.id)?.get(NEXT_EXTRA);
            if (!result || result.error !== undefined) throw new Error(`${card.name}'s Next value: ${result?.error ?? 'not worked out'}`);
            card.cell = { ...cell, held: plainValue(result.value), ...(isSeed(result.seed) ? { seed: result.seed } : {}) };
        }
        this.work();
    }

    /** What every shape shows, by `Sheet.name`: its value as Rikyu Builder writes it, or its error. */
    shown(): Record<string, string> {
        const shown: Record<string, string> = {};
        for (const sheet of this.sheets) for (const card of sheet.cards) {
            if (card.line) continue;
            const result = this.results.get(card.id)!;
            shown[`${sheet.name}.${card.name}`] = result.error !== undefined ? `error: ${result.error}` : showValue(result.value);
        }
        return shown;
    }

    /** The workbook as saved, read back into a new session. */
    reopened(): Workbook {
        return new Workbook(JSON.parse(JSON.stringify(saveBook(this.sheets, 0))), this.guest);
    }
}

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
