// Rikyu Builder's common functions and dates and times as Ajisai Words
// (`common.ajisai`, `time.ajisai`), run by the real interpreter: the same
// cases `src/guests/lua/lua-guest.test.ts` and
// `src/rikyu-builder/time-values.test.ts` check, so every guest agrees.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as wasm from '../../wasm/generated/ajisai_core.js';
import type { AjisaiInterpreter } from '../../wasm-interpreter-types';
import type { GuestValue } from '../../rikyu-builder/guest-language';
import { SheetEngine, type EngineShape } from '../../rikyu-builder/sheet-engine';
import { ajisaiGuest, bracketLine, builderOnlyWords, definedWords, unknownInLibrary, wordDefinition, wordNotes } from './ajisai-guest';

wasm.initSync({ module: readFileSync(new URL('../../wasm/generated/ajisai_core_bg.wasm', import.meta.url)) });

const guest = ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter);

/** New York's offsets around 2023's two changes (as the browser gives them). */
const NEW_YORK = "{ zone: 'America/New_York' from: [ -2208988800 1678604400 1699164000 ] offset: [ -18000 -14400 -18000 ] }";
const TOKYO = "{ zone: 'Asia/Tokyo' from: [ -2208988800 ] offset: [ 32400 ] }";

/** What a formula leaves, as Ajisai writes it exactly, or its error. */
const shown = (text: string): string => {
    const result = guest.evaluate(text.replace('NY', NEW_YORK).replace('TOKYO', TOKYO), {}) as GuestValue | { error: string };
    return 'error' in result ? `error: ${result.error}` : (result.exact ?? '');
};

describe('RANDOMS', () => {
    it('makes N numbers from 0 up to 1 from one seed, the same from the same seed (R-4)', () => {
        expect(shown('1/3 0 RANDOMS')).toBe('[ ]');
        expect(shown('1/3 1 RANDOMS')).toBe('[ 715860063/2147483647 ]');
        expect(shown('1/3 3 RANDOMS')).toBe('[ 715860063/2147483647 121737196/2147483647 860929924/2147483647 ]');
        expect(shown('0 3 RANDOMS LENGTH')).toBe('3/1');
        expect(shown('4294967295/4294967296 2 RANDOMS LENGTH')).toBe('2/1');
        expect(shown('1/3 5 RANDOMS 1/3 5 RANDOMS EQ')).toBe('TRUE');
        expect(shown('1/3 5 RANDOMS 2/3 5 RANDOMS EQ')).toBe('FALSE');
        expect(shown('1/2 1000 RANDOMS DUP 0 GT SWAP 1 LT AND TRUE [ AND ] FOLD')).toBe('TRUE');
    });

    it('gives a state\'s Next value one RANDOM, however often read, and N numbers from it (R-4)', () => {
        const button: EngineShape = { id: 'b', name: 'b', sheet: 'Sheet1', cell: { kind: 'button', text: '', presses: 1 } };
        const next = (text: string): string => {
            const state: EngineShape = { id: 's', name: 'game', sheet: 'Sheet1', cell: { kind: 'state', text: '0' }, seed: 7, extras: [['next', text]] };
            const result = new SheetEngine(guest).update([button, state], {}, new Set(['s'])).extras.get('s')!.get('next')!;
            return result.error ?? result.value!.exact ?? '';
        };
        const [a, b] = next('b DROP RANDOM RANDOM 2 COLLECT').slice(2, -2).split(' ');
        expect(a).toBe(b);
        const five = next('b DROP RANDOM 5 RANDOMS').slice(2, -2).split(' ');
        expect(new Set(five).size).toBe(5);
        expect(next('b DROP RANDOM 5 RANDOMS')).toBe(next('b DROP RANDOM 5 RANDOMS'));
    });
});

describe('the common functions', () => {
    it('are given to every formula, counting from 0', () => {
        const board = '[ [ 1 2 ] [ 3 4 ] ]';
        expect(shown(`${board} 1 0 CELL`)).toBe('3/1');
        for (const outside of ['-1 0', '0 -1', '2 0', '0 2']) expect(shown(`${board} ${outside} CELL`)).toBe('NIL');
        expect(shown('NIL 9 COALESCE')).toBe('9/1');
        expect(shown('4 9 COALESCE')).toBe('4/1');
        expect(shown("{ held: [ ] pressed: [ 'ArrowUp' ] } 'ArrowUp' PRESSED")).toBe('TRUE');
        expect(shown("{ held: [ 'ArrowUp' ] pressed: [ ] } 'ArrowUp' PRESSED")).toBe('FALSE');
        expect(shown('FALSE [ 1 2 3 ] [ 9 ] CHOOSE')).toBe('[ 9/1 ]');
        expect(guest.reserved('cell')).toBe(true);
        expect(shown('[ 1 2 3 4 5 ] 3 LATEST')).toBe('[ 3/1 4/1 5/1 ]');
        expect(shown('[ 1 2 3 4 5 ] 32 LATEST')).toBe('[ 1/1 2/1 3/1 4/1 5/1 ]');
        expect(shown('[ ] 32 LATEST')).toBe('[ ]');
        expect(shown('[ 1 2 3 4 5 ] 0 LATEST')).toBe('[ ]');
        expect(shown('NIL 3 LATEST')).toBe('NIL');
        expect(shown('[ 1 2 3 ] NIL LATEST')).toBe('NIL');
        expect(guest.reserved('latest')).toBe(true);
    });
    it('write a number with commas and a fixed number of places, rounding as Decimal places does', () => {
        expect(shown('1276241.9 2 NUMBER-TEXT')).toBe("'1,276,241.90'");
        expect(shown('93.2 1 NUMBER-TEXT')).toBe("'93.2'");
        expect(shown('-1234.5 0 NUMBER-TEXT')).toBe("'-1,235'");
        expect(shown('-0.004 2 NUMBER-TEXT')).toBe("'0.00'");
        expect(shown('5 0 NUMBER-TEXT')).toBe("'5'");
        expect(shown('999.995 2 NUMBER-TEXT')).toBe("'1,000.00'");
        expect(shown('2.675 2 NUMBER-TEXT')).toBe("'2.68'");
        expect(shown('0.05 1 NUMBER-TEXT')).toBe("'0.1'");
        expect(shown('123456 0 NUMBER-TEXT')).toBe("'123,456'");
        expect(shown('1234 3 NUMBER-TEXT')).toBe("'1,234.000'");
        expect(shown('1/3 4 NUMBER-TEXT')).toBe("'0.3333'");
        expect(shown('[ 1 4444 NIL ] 0 NUMBER-TEXT')).toBe("[ '1' '4,444' NIL ]");
        expect(shown('NIL 2 NUMBER-TEXT')).toBe('NIL');
        expect(shown('1/0 2 NUMBER-TEXT')).toBe("'1/0'");
        expect(shown('1 1/2 NUMBER-TEXT')).toMatch(/whole number of places/u);
        expect(guest.reserved('number-text')).toBe(true);
    });

    it('stay beside a workbook\'s shared code, and when it cannot be used', () => {
        expect(guest.setLibrary?.("[ 2 MUL ] 'TWICE' DEF")).toBeNull();
        expect(shown('NIL 2 COALESCE TWICE')).toBe('4/1');
        expect(guest.setLibrary?.('1 NOSUCH')).toMatch(/^Shared code line 1:/);
        expect(shown('NIL 2 COALESCE')).toBe('2/1');
        expect(guest.setLibrary?.('')).toBeNull();
    });
});

describe('dates and times', () => {
    it('are made from their parts and give them back', () => {
        expect(shown('[ 2023 12 2 ] AS-DATE')).toBe("[ 'date' ] [ 19693/1 ] RECORD");
        expect(shown('[ 1970 1 1 ] AS-DATE TIME-PARTS')).toBe('[ 1970/1 1/1 1/1 ]');
        expect(shown('[ 1969 12 31 23 59 30 ] AS-DATETIME TIME-PARTS')).toBe('[ 1969/1 12/1 31/1 23/1 59/1 30/1 ]');
        expect(shown('[ 12 30 1/3 ] AS-TIME TIME-PARTS')).toBe('[ 12/1 30/1 1/3 ]');
        expect(shown('[ 2023 12 2 ] AS-DATE [ 9 0 ] AS-TIME 2 COLLECT AS-DATETIME TIME-PARTS')).toBe('[ 2023/1 12/1 2/1 9/1 0/1 0/1 ]');
        expect(shown('[ 2023 12 2 18 0 0 ] AS-DATETIME AS-DATE TIME-PARTS')).toBe('[ 2023/1 12/1 2/1 ]');
        expect(shown('[ 2023 12 2 18 0 0 ] AS-DATETIME AS-TIME TIME-PARTS')).toBe('[ 18/1 0/1 0/1 ]');
        expect(shown('[ 2024 2 29 ] AS-DATE DAY-OF-WEEK')).toBe('4/1');
        expect(shown('NIL AS-DATE')).toBe('NIL');
    });

    it('refuse a part out of its range', () => {
        expect(shown('[ 2023 2 29 ] AS-DATE')).toBe('error: that month has no such day');
        expect(shown('[ 2023 13 1 ] AS-DATE')).toBe('error: a month is from 1 to 12');
        expect(shown('[ 24 0 ] AS-TIME')).toBe('error: an hour is from 0 to 23');
    });

    it('turn an instant into a datetime and back through a time zone', () => {
        expect(shown('{ timestamp: 1701486000 } TOKYO TO-DATETIME TIME-PARTS')).toBe('[ 2023/1 12/1 2/1 12/1 0/1 0/1 ]');
        expect(shown('[ 2023 12 2 12 0 0 ] AS-DATETIME TOKYO TO-TIMESTAMP')).toBe("[ 'timestamp' ] [ 1701486000/1 ] RECORD");
        expect(shown('[ 2023 12 2 ] AS-DATE TOKYO TO-TIMESTAMP')).toBe("[ 'timestamp' ] [ 1701442800/1 ] RECORD");
        // A time the clocks skip names the instant as long after the change as it is written after it.
        expect(shown('[ 2023 3 12 2 30 0 ] AS-DATETIME NY TO-TIMESTAMP')).toBe("[ 'timestamp' ] [ 1678606200/1 ] RECORD");
        // A time the clocks pass twice names the earlier instant.
        expect(shown('[ 2023 11 5 1 30 0 ] AS-DATETIME NY TO-TIMESTAMP')).toBe("[ 'timestamp' ] [ 1699162200/1 ] RECORD");
        expect(shown('{ timestamp: 1699165800 } NY TO-DATETIME TIME-PARTS')).toBe('[ 2023/1 11/1 5/1 1/1 30/1 0/1 ]');
        // An instant keeps any fraction of a second.
        expect(shown('{ timestamp: 1/3 } TOKYO TO-DATETIME TIME-PARTS')).toBe('[ 1970/1 1/1 1/1 9/1 0/1 1/3 ]');
    });

    it('never read a timestamp as a calendar without a time zone', () => {
        for (const text of [
            '{ timestamp: 0 } TIME-PARTS',
            '{ timestamp: 0 } AS-DATE',
            '{ timestamp: 0 } DAY-OF-WEEK',
            '{ timestamp: 0 } 1 ADD-MONTHS'
        ]) {
            expect(shown(text)).toMatch(/^error: a timestamp is an instant and has no date or hour until a time zone names it/);
        }
        expect(shown('{ timestamp: 0 } 1 ADD-DAYS')).toMatch(/^error: a day is not always 86400 seconds/);
        expect(shown('{ timestamp: 0 } { datetime: 0 } SECONDS-BETWEEN')).toMatch(/^error: a timestamp and a datetime/);
        expect(shown("{ timestamp: 0 } 'Asia/Tokyo' TO-DATETIME"))
            .toBe('error: TO-DATETIME needs a time zone: a shape where one is typed, such as Asia/Tokyo, UTC or +09:00');
    });

    it('move and measure', () => {
        expect(shown('[ 2024 1 31 ] AS-DATE 1 ADD-MONTHS TIME-PARTS')).toBe('[ 2024/1 2/1 29/1 ]');
        expect(shown('[ 2024 1 31 10 0 0 ] AS-DATETIME -13 ADD-MONTHS TIME-PARTS')).toBe('[ 2022/1 12/1 31/1 10/1 0/1 0/1 ]');
        expect(shown('[ 2023 12 31 ] AS-DATE 1 ADD-DAYS TIME-PARTS')).toBe('[ 2024/1 1/1 1/1 ]');
        expect(shown('{ time: 80000 } 10000 ADD-SECONDS TIME-PARTS')).toBe('[ 1/1 0/1 0/1 ]');
        expect(shown('{ timestamp: 5 } 1/2 ADD-SECONDS')).toBe("[ 'timestamp' ] [ 11/2 ] RECORD");
        expect(shown('{ timestamp: 5 } { timestamp: 7/2 } SECONDS-BETWEEN')).toBe('-3/2');
        expect(shown('[ 2023 1 1 ] AS-DATE [ 2024 1 1 ] AS-DATE DAYS-BETWEEN')).toBe('365/1');
    });

    it('are reserved names', () => {
        for (const name of ['as-date', 'to-datetime', 'to-timestamp', 'time-parts', 'add-months', 'seconds-between', 'day-of-week']) {
            expect(guest.reserved(name)).toBe(true);
        }
        expect(guest.reserved('date')).toBe(false);
        expect(guest.reserved('time')).toBe(false);
    });
});

describe('the Words shared code defines', () => {
    it('finds each DEF but those kept to the code itself', () => {
        expect(definedWords("[ 2 MUL ] 'DOUBLE' DEF\n[ 1 ADD ] '_HELP' DEF\n[ ] 'TAX-RATE' DEF")).toEqual(['DOUBLE', 'TAX-RATE']);
    });
});

describe('the words a formula is offered', () => {
    it('holds the Core Words, the common functions and the shared code’s Words', () => {
        const own = ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter);
        own.setLibrary?.("[ 2 MUL ] 'DOUBLE' DEF");
        const words = own.words?.() ?? [];
        expect(words).toEqual(expect.arrayContaining(['MAP', 'MUL', 'COALESCE', 'NUMBER-TEXT', 'DOUBLE']));
        expect(words.some((word) => word.startsWith('_'))).toBe(false);
    });
});

describe('shared code applied (W-03, W-08)', () => {
    const check = (source: string): string => wasm.agent_check(source);
    it('names the line of a bracket left open or closing none', () => {
        expect(bracketLine("[ 1 ] 'A' DEF\n[ 1 [ 2 ] 'B' DEF\n[ 3 ] 'C' DEF")).toBe(2);
        expect(bracketLine("[ 1 ] 'A' DEF\n1 ] 'B' DEF")).toBe(2);
        expect(bracketLine("# a [ in a comment\n[ '[ quoted' ] 'A' DEF")).toBeNull();
        const local = ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter, check);
        expect(local.setLibrary?.("[ 1 ] 'A' DEF\n\n[ 2 'B' DEF")).toMatch(/^Shared code: Line 3: Unclosed '\['/u);
    });
    it('finds a word no Word knows, with its line and a likely spelling', () => {
        expect(unknownInLibrary(check, "[ 2 MUL ] 'TWICE' DEF\n[ 2 DIV FLOR ] 'HALF' DEF")).toBe('Line 2: Unknown words in the shared code: FLOR. FLOR — did you mean FLOOR?');
        // The common functions and the code's own Words are known.
        expect(unknownInLibrary(check, "[ 2 MUL ] 'TWICE' DEF\n[ TWICE [ 1 ] LATEST ] 'X' DEF")).toBeNull();
        const local = ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter, check);
        expect(local.checkLibrary?.("[ 2 FLOR ] 'X' DEF")).toMatch(/^Line 1: .*FLOOR/u);
    });
});

describe('a formula made a Word (W-04)', () => {
    it('binds the shapes it read as parameters, in order, and is called with them', () => {
        const local = ajisaiGuest(new wasm.AjisaiInterpreter() as unknown as AjisaiInterpreter);
        const n = (v: number): GuestValue => ({ t: 'num', n: String(v), d: '1' });
        const two = local.wordOf!('price qty MUL # each', 'TOTAL-OF', ['price', 'qty']);
        const one = wordDefinition('x 1 ADD', 'NEXT-OF', ['x']);
        const none = wordDefinition('1 2 ADD', 'THREE', []);
        expect(local.setLibrary?.(`${two.code}\n${one}\n${none}`)).toBeNull();
        expect(two.call(['Sheet1.price', 'qty'])).toBe('Sheet1.price qty TOTAL-OF');
        expect((local.evaluate('a b TOTAL-OF', { a: n(1200), b: n(3) }) as GuestValue & { n: string }).n).toBe('3600');
        expect((local.evaluate('a NEXT-OF', { a: n(4) }) as GuestValue & { n: string }).n).toBe('5');
        expect((local.evaluate('THREE', {}) as GuestValue & { n: string }).n).toBe('3');
    });
});

describe('what shared code says of its Words (W-06)', () => {
    it('takes the comment above a definition, else the names it binds', () => {
        const notes = wordNotes("# Twice the number given\n[ 2 MUL ] 'TWICE' DEF\n\n[ 2 COLLECT [ 'price' 'qty' ] BIND\n  price qty MUL\n] 'TOTAL-OF' DEF\n[ 'x' BIND x 1 ADD ] 'NEXT' DEF\n[ 1 ] 'ONE' DEF");
        expect(Object.fromEntries(notes)).toEqual({ TWICE: 'Twice the number given', 'TOTAL-OF': 'price qty →', NEXT: 'x →' });
    });
});

describe('Words only Rikyu Builder gives (W-12)', () => {
    it('names each one the shared code calls, once, past strings, comments and its own Words', () => {
        expect(builderOnlyWords("[ 'h' 3 LATEST ] 'RECENT' DEF\n# CELL here is a comment\n[ 'CELL' COALESCE LATEST ] 'X' DEF")).toEqual(['LATEST', 'COALESCE']);
        expect(builderOnlyWords("[ 2 MUL ] 'LATEST' DEF\n[ 5 LATEST ] 'TEN' DEF")).toEqual([]);
        expect(builderOnlyWords("[ 2 MUL ] 'TWICE' DEF")).toEqual([]);
    });
});

describe('a Record whose key is no bare name (R-8)', () => {
    it('reads back as Rikyu Builder shows it, the quoted key naming no shape', () => {
        expect(shown("{ 'a b': 1 }")).toBe("[ 'a b' ] [ 1/1 ] RECORD");
        expect(shown("{ 'a b': 1 } 'a b' GET")).toBe('1/1');
        expect(shown("{ 'a': 'b' }")).toBe("[ 'a' ] [ 'b' ] RECORD");
        expect(shown("{ 'a b': 1 c: 'x y' }")).toBe("[ 'a b' 'c' ] [ 1/1 'x y' ] RECORD");
        const read = guest.read("{ 'a b': price }");
        expect('error' in read ? read : read.names).toEqual(['price']);
    });
});
