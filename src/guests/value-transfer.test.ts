// V-05 (trial 3): a List or Record crosses into Ajisai once and then by the
// number Ajisai keeps it by, with the same answers as when it crossed whole.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as wasm from '../wasm/generated/ajisai_core.js';
import type { GuestValue } from '../rikyu-builder/guest-language';
import { isGuestError } from '../rikyu-builder/guest-language';
import { tableValue } from '../rikyu-builder/table-values';
import type { AjisaiInterpreter } from '../wasm-interpreter-types';
import { ajisaiGuest } from './ajisai/ajisai-guest';

wasm.initSync({ module: readFileSync(new URL('../wasm/generated/ajisai_core_bg.wasm', import.meta.url)) });

const fresh = (): { interpreter: AjisaiInterpreter; guest: ReturnType<typeof ajisaiGuest> } => {
    const interpreter = new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter;
    return { interpreter, guest: ajisaiGuest(interpreter) };
};
const grid = [['qty', 'price'], ['2', '1.50'], ['3', '0.25'], ['4', '10']];

describe('values kept by number between formulas', () => {
    it('reads a table sent once and then by number, answering as before', () => {
        const { interpreter, guest } = fresh();
        const sales = tableValue(grid);
        const total = "sales 'qty' GET sales 'price' GET MUL 0 [ ADD ] FOLD";
        const first = guest.evaluate(total, { sales });
        expect(interpreter.guest_held_count()).toBe(1);
        const second = guest.evaluate(total, { sales });
        expect(interpreter.guest_held_count()).toBe(1);
        expect(second).toEqual(first);
        expect(first).toMatchObject({ t: 'num', n: '175', d: '4' });
    });

    it('keeps a List a formula made, its lossless form and writing asked for when read', () => {
        const { interpreter, guest } = fresh();
        const sales = tableValue(grid);
        const revenue = guest.evaluate("sales 'qty' GET sales 'price' GET MUL", { sales }) as GuestValue;
        expect(isGuestError(revenue)).toBe(false);
        expect(revenue.t).toBe('list');
        expect(interpreter.guest_held_count()).toBe(2);
        expect(revenue.exact).toBe('[ 3/1 3/4 40/1 ]');
        expect(typeof revenue.own).toBe('string');
        // Read by number by the next formula; the same answer as the value sent whole, own and all.
        expect(guest.evaluate('revenue 0 [ ADD ] FOLD', { revenue })).toMatchObject({ n: '175', d: '4' });
        const whole = JSON.parse(JSON.stringify(revenue)) as GuestValue;
        expect(fresh().guest.evaluate('revenue 0 [ ADD ] FOLD', { revenue: whole })).toMatchObject({ n: '175', d: '4' });
    });

    it('lets go of a kept value when asked, and a failing formula still notes what it kept', () => {
        const { interpreter, guest } = fresh();
        const sales = tableValue(grid);
        const failed = guest.evaluate('sales NO-SUCH-WORD', { sales });
        expect(isGuestError(failed)).toBe(true);
        expect(failed).not.toHaveProperty('took');
        expect(interpreter.guest_held_count()).toBe(1);
        expect(guest.evaluate("sales 'qty' GET 0 [ ADD ] FOLD", { sales })).toMatchObject({ n: '9' });
        interpreter.guest_release(1);
        expect(interpreter.guest_held_count()).toBe(0);
    });

    it('sends numbers and Strings whole, keeping nothing', () => {
        const { interpreter, guest } = fresh();
        expect(guest.evaluate('a b ADD', { a: { t: 'num', n: '1', d: '1' }, b: { t: 'num', n: '2', d: '1' } })).toMatchObject({ n: '3' });
        expect(interpreter.guest_held_count()).toBe(0);
    });
});


