// A workbook used headless, as the canvas uses it (`card-canvas.ts`), for
// tests that run a whole workbook in a real guest language
// (`estimate-invoice.test.ts`).

import { isGuestError, type GuestLanguage, type GuestValue } from '../rikyu-builder/guest-language';
import { isPlainText, SheetEngine, type ShapeResult } from '../rikyu-builder/sheet-engine';
import { showValue } from '../rikyu-builder/value-display';
import {
    engineShapes,
    isSeed,
    movesByChange,
    namesReach,
    namesTrigger,
    reachedShapes,
    NEXT_EXTRA,
    plainValue,
    readSavedBook,
    sameValue,
    saveBook,
    setCardText,
    TRIGGER,
    type Card,
    type NameRules,
    type Sheet
} from '../rikyu-builder/card-model';

/**
 * A workbook used as the canvas uses it (`card-canvas.ts`): text typed into
 * a shape decided once as text or a formula, an input used moving on every
 * state whose Next value reaches it (or reads TRIGGER on its sheet), each
 * from the values as they stood after the use, and then, in waves, the
 * states that read a state that changed.
 */
export class Workbook {
    sheets: Sheet[];
    readonly engine: SheetEngine;
    private ids = 0;
    private trigger: string | null = null;
    private results = new Map<string, ShapeResult>();
    private extras = new Map<string, ReadonlyMap<string, ShapeResult>>();

    private readonly rules: NameRules;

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
        this.rules = rules;
        this.sheets = readSavedBook(saved, () => `card-${(this.ids += 1)}`, rules).sheets;
        this.engine = new SheetEngine(guest);
        this.work();
    }

    private work(next?: ReadonlySet<string>): void {
        const globals: Record<string, GuestValue> = { [TRIGGER]: this.trigger === null ? { t: 'nil' } : { t: 'str', v: this.trigger } };
        const worked = this.engine.update(engineShapes(this.sheets), globals, next);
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

    /** Ticks or unticks a checkbox, as a click on its box does. */
    toggle(at: string): void {
        const { card } = this.find(at);
        const cell = card.cell!;
        card.cell = { ...cell, checked: !cell.checked };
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

    /** The shapes `state`'s Next value reaches, directly or through formula shapes. */
    private reachOf(state: Card): Set<string> {
        const reader = this.sheets.find((sheet) => sheet.cards.includes(state))!;
        const names = this.rules.references(state.next!, reader);
        const reach = names ? reachedShapes(names, reader, this.sheets, (text, sheet) => this.rules.references(text, sheet)) : new Set<string>();
        for (const id of state.still ?? []) reach.delete(id);
        return reach;
    }

    /**
     * Moves states on after `input`'s use, as the canvas does: first those
     * whose Next value reads it (or TRIGGER on its sheet), then, wave by
     * wave, the states that read no input and have not moved yet whose Next
     * value reaches a shape that changed in the wave before; and, once the
     * waves run out, the states set to move after the others settle.
     */
    private used(input: Card): void {
        this.trigger = input.name;
        const home = this.sheets.find((sheet) => sheet.cards.includes(input))!;
        const sheetOf = (card: Card): Sheet => this.sheets.find((sheet) => sheet.cards.includes(card))!;
        const namesOf = (card: Card): readonly string[] => this.rules.references(card.next!, sheetOf(card)) ?? [];
        const states = this.sheets.flatMap((reader) => reader.cards.filter((card) => card.cell?.kind === 'state' && card.next));
        const byChange = (card: Card): boolean => movesByChange(namesOf(card), sheetOf(card), this.sheets, card.still);
        const changing = states.filter((card) => !card.settles && byChange(card));
        const settling = states.filter((card) => card.settles);
        const firstMovers = states.filter((card) => {
            const reader = sheetOf(card);
            return (reader === home && namesTrigger(namesOf(card), reader))
                || (!(card.still ?? []).includes(input.id) && namesReach(namesOf(card), input, home, reader));
        });
        const usedOn = new Set(firstMovers.map((card) => card.id));
        let wave = firstMovers.filter((card) => !card.settles);
        const done = new Set<string>();
        const initial = this.results;
        let before = this.results;
        let first = true;
        for (;;) {
            // Only the Next values of the states about to move on are worked out.
            this.work(new Set(wave.map((card) => card.id)));
            if (!first || wave.length > 0) {
                for (const card of wave) {
                    const cell = card.cell!;
                    const result = this.extras.get(card.id)?.get(NEXT_EXTRA);
                    if (!result || result.error !== undefined) throw new Error(`${card.name}'s Next value: ${result?.error ?? 'not worked out'}`);
                    card.cell = { ...cell, held: plainValue(result.value), ...(isSeed(result.seed) ? { seed: result.seed } : {}) };
                    done.add(card.id);
                }
            }
            first = false;
            const waiting = changing.filter((card) => !done.has(card.id));
            const unsettled = settling.filter((card) => !done.has(card.id));
            if (waiting.length === 0 && unsettled.length === 0) break;
            this.work();
            const after = this.results;
            const changedSince = (from: typeof after): Set<string> => new Set([...after].filter(([id, now]) => {
                const was = from.get(id);
                return !was || (was.error !== undefined || now.error !== undefined ? was.error !== now.error : !sameValue(plainValue(was.value), plainValue(now.value)));
            }).map(([id]) => id));
            const changed = changedSince(before);
            before = after;
            wave = waiting.filter((card) => [...this.reachOf(card)].some((id) => changed.has(id)));
            if (wave.length > 0) continue;
            const since = changedSince(initial);
            wave = unsettled.filter((card) => usedOn.has(card.id) || (byChange(card) && [...this.reachOf(card)].some((id) => since.has(id))));
            if (wave.length === 0) break;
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
