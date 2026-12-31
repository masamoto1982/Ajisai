// Lua as a guest: the four calls, answered by the real Lua 5.4 (wasmoon),
// and a workbook of Lua formulas worked out by the same engine Ajisai's are.

import { beforeAll, describe, expect, it } from 'vitest';
import type { GuestLanguage, GuestValue } from '../../rikyu-builder/guest-language';
import { evaluateShapes, isPlainText, SheetEngine, type EngineShape } from '../../rikyu-builder/sheet-engine';
import { showValue } from '../../rikyu-builder/value-display';
import { zoneValue } from '../../rikyu-builder/time-values';
import { definedFunctions, loadLuaGuest, luaLiteral } from './lua-guest';
import { luaReferences, luaTokens } from './lua-lexer';
import { readDrawing } from '../../rikyu-builder/draw-items';
import { makeSheet, stateMovers, type Card, type Sheet } from '../../rikyu-builder/card-model';

let lua: GuestLanguage;
beforeAll(async () => {
    lua = await loadLuaGuest();
});

const value = (text: string, values: Record<string, GuestValue> = {}): GuestValue | { error: string } => lua.evaluate(text, values);
const shown = (text: string, values: Record<string, GuestValue> = {}): string => {
    const result = value(text, values);
    return 'error' in result ? `error: ${result.error}` : showValue(result, { notation: lua.notation });
};
const num = (n: string, d = '1'): GuestValue => ({ t: 'num', n, d });

describe('reading a Lua formula', () => {
    it('names the variables, not fields, keys, strings or comments', () => {
        const read = lua.read('price * qty + t.price + #s:upper() .. "tax" -- total\n + ({ rate = 2 }).rate + Sheet1.cost');
        expect(read).toEqual({ names: ['price', 'qty', 't', 't.price', 's', 'Sheet1', 'Sheet1.cost'], plain: false });
    });

    it('leaves out the names a formula declares, telling them from a shape\'s by case', () => {
        expect(lua.read('local _=B\nlocal g=G\nif g==nil then error("g nil") end\nreturn {n=1}')).toMatchObject({ names: ['B', 'G', 'error'] });
        expect(lua.read('local function f(a, b) return a + b end for i, v in ipairs(L) do end return f(x, i)')).toMatchObject({ names: ['ipairs', 'L', 'x'] });
        expect(lua.rename('local g = G return g', new Map([['G', 'Game']]))).toBe('local g = Game return g');
    });

    it('takes plain words for text, and says why it cannot read what is not Lua', () => {
        expect(lua.read('Unit cost')).toMatchObject({ plain: true });
        expect(lua.read('price')).toMatchObject({ names: ['price'], plain: true });
        expect(lua.read('price *')).toEqual({ error: "syntax error near '*'" });
        expect(lua.read('1 +\n2 +')).toMatchObject({ error: expect.stringMatching(/^Line 2: /u) });
        expect(isPlainText('Unit cost', new Set(), lua)).toBe(true);
        expect(isPlainText('Unit cost', new Set(['COST']), lua)).toBe(true);
        // What Lua cannot read is a formula in error, never text.
        expect(isPlainText('price *', new Set(['PRICE']), lua)).toBe(false);
        expect(isPlainText('"tea":upper()', new Set(), lua)).toBe(false);
        expect(isPlainText('price * 2', new Set(['PRICE']), lua)).toBe(false);
    });

    it('takes text with characters beyond ASCII outside quotes for words, leaving quoted text and comments code (L2)', () => {
        for (const words of ['株式会社山田', '東京都港区1-2-3', 'みずほ銀行 本店 (普) 1234567']) {
            expect(lua.read(words)).toMatchObject({ plain: true });
            expect(isPlainText(words, new Set(['PRICE']), lua)).toBe(true);
        }
        expect(lua.read('"山田".."様"')).toEqual({ names: [], plain: false });
        expect(lua.read('price * 2 -- 単価の2倍')).toEqual({ names: ['price'], plain: false });
        // Its first word a shape's name: a formula, which says what is wrong.
        expect(isPlainText('price＊2', new Set(['PRICE']), lua)).toBe(false);
        expect(shown('price＊2', { price: num('3') })).toBe("error: syntax error near a character Lua reads only inside quotes");
    });

    it('splits concatenation from a field', () => {
        expect(luaReferences(luaTokens('a..b')).map(({ head, field }) => [head.text, field?.text ?? null])).toEqual([['a', null], ['b', null]]);
    });
});

describe('working a Lua formula out', () => {
    it('gives integers exactly, floats as themselves, and the values it is given', () => {
        expect(value('6 * 7')).toEqual(num('42'));
        expect(value('math.maxinteger')).toEqual(num('9223372036854775807'));
        expect(value('0.1 + 0.2')).toEqual({ t: 'float', v: 0.30000000000000004 });
        expect(value('price * qty', { price: num('120'), qty: num('3') })).toEqual(num('360'));
        expect(value('Sheet1.price // 7', { 'Sheet1.price': num('120') })).toEqual(num('17'));
        expect(value('1 / 0')).toEqual({ t: 'float', v: Infinity });
        expect(value('name .. "!"', { name: { t: 'str', v: '紫陽花 "x"\n' } })).toEqual({ t: 'str', v: '紫陽花 "x"\n!' });
    });

    it('gives tables as Lists and Records, keys in order', () => {
        expect(value('{ 1, "a", true }')).toEqual({ t: 'list', items: [num('1'), { t: 'str', v: 'a' }, { t: 'bool', v: true }] });
        expect(value('{ b = 2, a = 1, [3] = "x" }')).toEqual({
            t: 'record',
            entries: [[num('3'), { t: 'str', v: 'x' }], [{ t: 'str', v: 'a' }, num('1')], [{ t: 'str', v: 'b' }, num('2')]]
        });
        expect(shown('{ 1, 2 }')).toBe('{1, 2}');
        expect(shown('{ b = "x", a = 1, [3] = true, ["two words"] = 2 }')).toBe('{[3] = true, a = 1, b = "x", ["two words"] = 2}'.replaceAll(' = ', '\u00a0=\u00a0'));
        expect(shown('nil')).toBe('nil');
    });

    it('runs a chunk that returns, and is NIL when it returns nothing', () => {
        expect(value('local s = 0 for i = 1, 10 do s = s + i end return s')).toEqual(num('55'));
        expect(value('local x = 1')).toEqual({ t: 'nil' });
    });

    it('refuses more than one value, a function and a runaway loop, and has nothing it was not given', () => {
        expect(shown('return 1, 2')).toBe('error: A shape holds one value; this formula gives 2');
        expect(shown('print')).toBe('nil');
        expect(shown('function() end')).toBe('error: a shape holds a value, not a function');
        expect(shown('while true do end')).toBe('error: This formula ran too long (more than 10000000 steps)');
        expect(shown('("x"):rep(1 << 30)')).toMatch(/longer than 16 MiB/u);
        expect(shown('os.time()')).toMatch(/^error: os is not available in Rikyu Builder: /u);
        expect(shown('io')).toBe('nil');
        expect(shown('math.random()')).toMatch(/^error: math\.random is not available in Rikyu Builder: /u);
        // A state's Next value is given random numbers: math.random draws from them, the same each time.
        const draws = (): (() => number) => {
            const queue = [0.5, 0.0, 0.999];
            return () => queue.shift()!;
        };
        expect(lua.evaluate('return {math.random(), math.random(6), math.random(10, 12)}', {}, draws())).toEqual({
            t: 'list', items: [{ t: 'float', v: 0.5 }, num('1'), num('12')]
        });
        expect(lua.evaluate('math.random(3, 1)', {}, draws())).toMatchObject({ error: expect.stringMatching(/interval is empty/u) });
        // Without them, as anywhere else, it is left out.
        expect(shown('math.random()')).toMatch(/^error: math\.random is not available/u);
    });

    it('keeps each formula apart from every other', () => {
        expect(value('string.upper = nil; x = 1; return 1')).toEqual(num('1'));
        expect(value('string.upper("a") .. tostring(x)')).toEqual({ t: 'str', v: 'Anil' });
    });

    it('hands a value back as the same value', () => {
        for (const given of [
            num('-9223372036854775808'),
            num('12345678901234567890123'),
            { t: 'float', v: 0.1 },
            { t: 'float', v: -Infinity },
            { t: 'str', v: 'tab\there' },
            { t: 'str', v: '白のキング♔' },
            { t: 'list', items: [num('1'), { t: 'nil' }] }
        ] as GuestValue[]) {
            const back = value('x', { x: given });
            if (given.t === 'num' && given.n.length > 20) expect(back).toEqual({ t: 'float', v: 1.2345678901234568e22 });
            else if (given.t === 'list') expect(back).toEqual({ t: 'list', items: [num('1')] });
            else expect(back).toEqual(given);
        }
        expect(luaLiteral(num('1', '3'))).toBe('3.3333333333333331e-1');
        // Japanese is shown and written as itself, never escaped (K-04); a control character is.
        expect(luaLiteral({ t: 'str', v: '白\n' })).toBe('"白\\u{a}"');
        expect(shown('{ "白", x }', { x: { t: 'str', v: '黒' } })).toBe('{"白", "黒"}');
    });
});

describe('renaming and reserved names', () => {
    it('rewrites only the references named: a variable, a shape through its sheet, never a field', () => {
        expect(lua.rename('price * 2 + t.price + Sheet1.price + Sheet2.price + "price"', new Map([['PRICE', 'cost'], ['SHEET1.PRICE', 'Sheet1.cost']]))).toBe(
            'cost * 2 + t.price + Sheet1.cost + Sheet2.price + "price"'
        );
        expect(lua.rename('Sheet1.price + Sheet1.qty', new Map([['SHEET1.PRICE', 'Calc.price']]))).toBe('Calc.price + Sheet1.qty');
        // A value's field follows its name: `t.price` reads the shape t.
        expect(lua.rename('t.price', new Map([['T', 'table']]))).toBe('table.price');
    });

    it('keeps keywords and what a formula reaches for itself', () => {
        for (const name of ['end', 'Math', 'string', 'pairs', '_G', '_ENV']) expect(lua.reserved(name)).toBe(true);
        for (const name of ['price', 'os', 'print']) expect(lua.reserved(name)).toBe(false);
    });
});

describe('a Lua workbook', () => {
    it('is worked out by the same engine', () => {
        let id = 0;
        const shape = (name: string, text: string): EngineShape => ({ id: `s${(id += 1)}`, name, sheet: 'Sheet1', cell: { kind: 'formula', text } });
        const shapes = [shape('price', '120'), shape('qty', '3'), shape('total', 'price * qty * 1.1'), shape('loop', 'loop + 1')];
        const results = evaluateShapes(shapes, lua);
        expect(results.get('s3')?.value && showValue(results.get('s3')!.value!)).toBe('≈396');
        expect(results.get('s4')?.error).toBe('Circular reference');
    });

    it('reads another sheet through its name even when the shape read there is empty (L1)', () => {
        const at = (id: string, name: string, sheet: string, text: string | null): EngineShape =>
            ({ id, name, sheet, cell: text === null ? null : { kind: 'formula', text } });
        const shown = (shapes: EngineShape[], id: string): string => {
            const result = evaluateShapes(shapes, lua).get(id)!;
            return result.error ?? showValue(result.value!);
        };
        // Only an empty shape read: `Sheet2.price` is nil, and Sheet2 still a table.
        expect(shown([at('p', 'price', 'Sheet2', null), at('t', 'total', 'Sheet1', 'Sheet2.price or 0')], 't')).toBe('0');
        // Empty and filled shapes read together, from two sheets.
        expect(shown([
            at('p', 'price', 'Sheet2', null), at('q', 'qty', 'Sheet2', '3'), at('r', 'rate', 'Sheet3', '2'),
            at('t', 'total', 'Sheet1', '(Sheet2.price or 100) * Sheet2.qty * Sheet3.rate')
        ], 't')).toBe('600');
        expect(value('Sheet2.price == nil', { 'Sheet2.price': { t: 'nil' } })).toEqual({ t: 'bool', v: true });
    });
});

describe('a state in a Lua workbook', () => {
    it('reads itself by its name in a Next value whose local has the same name in another case', () => {
        const next = 'local _=B\nlocal g=G\nif g==nil then error("g nil") end\nreturn {n=g.n+1}';
        const board: EngineShape = { id: 'b', name: 'B', sheet: 'Sheet1', cell: { kind: 'board', text: '', pick: { t: 'list', items: [num('1'), num('1')] } } };
        const state: EngineShape = { id: 'g', name: 'G', sheet: 'Sheet1', cell: { kind: 'state', text: 'return {n=5}' }, extras: [['next', next]] };
        const { extras } = new SheetEngine(lua).update([board, state], {}, new Set(['g']));
        expect(extras.get('g')!.get('next')!.value).toMatchObject({ t: 'record', entries: [[{ t: 'str', v: 'n' }, { t: 'num', n: '6' }]] });
    });

    it('calls a shared function named random, and reads RANDOM only when spelled so (R-3)', () => {
        expect(lua.setLibrary!('function random() return "mine" end')).toBeNull();
        try {
            const button: EngineShape = { id: 'b', name: 'b', sheet: 'Sheet1', cell: { kind: 'button', text: '', presses: 1 } };
            const next = (text: string): GuestValue | undefined => {
                const state: EngineShape = { id: 's', name: 's', sheet: 'Sheet1', cell: { kind: 'state', text: '0' }, extras: [['next', text]] };
                const result = new SheetEngine(lua).update([button, state], { TRIGGER: num('0') }, new Set(['s'])).extras.get('s')!.get('next')!;
                expect(result.error).toBeUndefined();
                return result.value;
            };
            expect(next('local _ = b; return random()')).toEqual({ t: 'str', v: 'mine' });
            expect(next('local _ = b; return RANDOM')).toMatchObject({ t: 'float' });
            expect(next('local _ = b; return math.random()')).toMatchObject({ t: 'float' });
        } finally {
            expect(lua.setLibrary!('')).toBeNull();
        }
    });
});

describe('shared code in a Lua workbook', () => {
    it('lets every formula use its definitions, which read no shape, and says why it cannot be read', () => {
        expect(lua.setLibrary!('PIECES = {K = "K!"}\nfunction twice(n) return n * 2 end\nfunction peek() return price end')).toBeNull();
        expect(shown('twice(price) .. PIECES.K', { price: num('4') })).toBe('8K!');
        // A definition finds no shape: `price` inside it is the library's own (nil).
        expect(shown('peek()', { price: num('4') })).toBe('nil');
        // A formula changing a shared table changes it for itself alone.
        expect(shown('(function() PIECES.K = "x" return PIECES.K end)()')).toBe('x');
        expect(shown('PIECES.K')).toBe('K!');
        expect(lua.setLibrary!('function (')).toMatch(/^Shared code line 1: /u);
        expect(lua.setLibrary!('')).toBeNull();
        expect(shown('twice')).toBe('nil');
    });

    it('leaves math.random to a state\'s Next value with shared code too, in a formula and in a shared function (R-2)', () => {
        expect(lua.setLibrary!('function roll(n) return math.random(n) end')).toBeNull();
        try {
            const draws = (): (() => number) => {
                const queue = [0.5, 0.0, 0.999];
                return () => queue.shift()!;
            };
            expect(lua.evaluate('return {math.random(), math.random(6), roll(10)}', {}, draws())).toEqual({
                t: 'list', items: [{ t: 'float', v: 0.5 }, num('1'), num('10')]
            });
            expect(lua.evaluate('local _ = b; return math.random()', { b: num('1') }, draws())).toEqual({ t: 'float', v: 0.5 });
            // Anywhere else it is still left out, in a formula and in a shared function alike.
            expect(shown('math.random()')).toMatch(/^error: math\.random is not available in Rikyu Builder: /u);
            expect(shown('roll(6)')).toMatch(/math\.random is not available in Rikyu Builder/u);
        } finally {
            expect(lua.setLibrary!('')).toBeNull();
        }
    });
});

describe('inputs in a Lua workbook', () => {
    it('reads a checkbox and a dropdown, and works out a dropdown\'s options as a List', () => {
        const done: EngineShape = { id: 'done', name: 'done', sheet: 'Sheet1', cell: { kind: 'checkbox', text: '', checked: true } };
        const drink: EngineShape = {
            id: 'drink', name: 'drink', sheet: 'Sheet1',
            cell: { kind: 'dropdown', text: "{'Tea', 'Coffee'}", choice: { t: 'str', v: 'Tea' } },
            extras: [['options', "{'Tea', 'Coffee'}"]]
        };
        const total: EngineShape = { id: 'total', name: 'total', sheet: 'Sheet1', cell: { kind: 'formula', text: 'done and (drink .. "!") or "-"' } };
        const { results, extras } = new SheetEngine(lua).update([done, drink, total]);
        expect(results.get('total')!.value).toMatchObject({ t: 'str', v: 'Tea!' });
        expect(extras.get('drink')!.get('options')!.value).toMatchObject({ t: 'list', items: [{ t: 'str', v: 'Tea' }, { t: 'str', v: 'Coffee' }] });
    });
});

describe('what moves a Lua state on', () => {
    const card = (id: string, name: string, cell: Card['cell']): Card =>
        ({ id, name, x: 0, y: 0, rows: 1, columns: 1, corners: 4, align: { across: 'center', down: 'middle' }, style: {}, cell } as unknown as Card);
    const sheets: Sheet[] = [makeSheet('s1', 'Sheet1', 'landscape', [
        card('a', 'game', { kind: 'state', text: '{}' }), card('b', 'keys', { kind: 'keys', text: '' }), card('c', 'clk', { kind: 'clock', text: '', ticks: 0 })
    ])];
    const movers = (text: string): ReturnType<typeof stateMovers> => {
        const read = lua.read(text);
        if ('error' in read) throw new Error(read.error);
        return stateMovers(read.names, sheets[0]!, sheets);
    };

    it('finds the clock, the keys and TRIGGER a Next value reads', () => {
        expect(movers('step(game, TRIGGER, keys, RANDOM, clk)')).toEqual({ any: true, inputs: ['keys', 'clk'] });
        expect(movers('local k = keys\nreturn k.held[1] and game or game')).toEqual({ any: false, inputs: ['keys'] });
        expect(movers('game + 1')).toEqual({ any: false, inputs: [] });
    });
});

describe('a drawing written in Lua', () => {
    it('is a List of tables Rikyu Builder draws, Lists given where numbers go drawing one each', () => {
        const drawing = readDrawing(value('{ {view = {42, 100}}, {rect = {{2, 12}, 100, 8, {-30, -60}}, fill = "blue"}, {text = "a", at = {1, 2}} }') as GuestValue, (each) => JSON.stringify(each))!;
        expect(drawing.view).toEqual([42, 100]);
        expect(drawing.problems).toEqual([]);
        expect(drawing.items.map((item) => item.kind)).toEqual(['rect', 'rect', 'text']);
    });
});

describe("Rikyu Builder's common functions in Lua", () => {
    it('reads a board cell, nil outside it, counting from 1', () => {
        const board = { b: value('{{1, 2}, {3, 4}}') as GuestValue };
        expect(shown('cell(b, 2, 1)', board)).toBe('3');
        for (const [r, c] of [[0, 1], [1, 0], [3, 1], [1, 3]]) expect(shown(`cell(b, ${r}, ${c})`, board)).toBe('nil');
    });
    it('gives a stand-in for nil, asks for a pressed key, and chooses a whole value', () => {
        expect(shown('coalesce(nil, 9)')).toBe('9');
        expect(shown('coalesce(4, 9)')).toBe('4');
        expect(shown('pressed({held = {}, pressed = {"ArrowUp"}}, "ArrowUp")')).toBe('true');
        expect(shown('pressed({held = {"ArrowUp"}, pressed = {}}, "ArrowUp")')).toBe('false');
        expect(shown('choose(false, {1, 2, 3}, {9})')).toBe('{9}');
        expect(lua.reserved('Cell')).toBe(true);
    });
    it('takes the last n of a List, all of it when there are fewer', () => {
        expect(shown('latest({1, 2, 3, 4, 5}, 3)')).toBe('{3, 4, 5}');
        expect(shown('latest({1, 2, 3, 4, 5}, 32)')).toBe('{1, 2, 3, 4, 5}');
        expect(shown('latest({}, 32)')).toBe('{}');
        expect(shown('latest({1, 2, 3, 4, 5}, 0)')).toBe('{}');
        expect(shown('latest(nil, 3)')).toBe('nil');
        expect(lua.reserved('latest')).toBe(true);
    });
    it('writes a number with commas and a fixed number of places, rounding as Decimal places does', () => {
        expect(shown('number_text(1276241.9, 2)')).toBe('1,276,241.90');
        expect(shown('number_text(93.2, 1)')).toBe('93.2');
        expect(shown('number_text(-1234.5, 0)')).toBe('-1,235');
        expect(shown('number_text(-0.004, 2)')).toBe('0.00');
        expect(shown('number_text(5, 0)')).toBe('5');
        expect(shown('number_text(999.995, 2)')).toBe('1,000.00');
        expect(shown('number_text(2.675, 2)')).toBe('2.68');
        expect(shown('number_text(0.05, 1)')).toBe('0.1');
        expect(shown('number_text(123456, 0)')).toBe('123,456');
        expect(shown('number_text(1234, 3)')).toBe('1,234.000');
        expect(shown('number_text(1/3, 4)')).toBe('0.3333');
        expect(shown('number_text(2^0.5, 3)')).toBe('1.414');
        expect(shown('number_text({1, 4444}, 0)')).toBe('{"1", "4,444"}');
        expect(shown('number_text(nil, 2)')).toBe('nil');
        expect(shown('number_text(1, 0.5)')).toMatch(/whole number of places/u);
        expect(lua.reserved('number_text')).toBe(true);
    });
    it('walks a Record from a shape in the order the shape shows it, and gives it back so (V-11)', () => {
        const str = (v: string): GuestValue => ({ t: 'str', v });
        const record: GuestValue = { t: 'record', entries: [[str('zeta'), num('1')], [str('alpha'), num('2')], [str('mid'), num('3')]] };
        const walk = 'local s = "" for k, v in pairs(r) do s = s .. k .. v .. " " end return s';
        expect(shown(walk, { r: record })).toBe('zeta1 alpha2 mid3 ');
        expect(shown('r', { r: record })).toBe('{zeta\u00a0=\u00a01, alpha\u00a0=\u00a02, mid\u00a0=\u00a03}');
        expect(shown('r.alpha = nil r.extra = 9 r.b = 8 return r', { r: record })).toBe('{zeta\u00a0=\u00a01, mid\u00a0=\u00a03, b\u00a0=\u00a08, extra\u00a0=\u00a09}');
        expect(shown('local t = {zeta = 1, alpha = 2} return t')).toBe('{alpha\u00a0=\u00a02, zeta\u00a0=\u00a01}');
    });
    it('keeps Lua\'s own nil: an empty shape is no UNKNOWN in a gate', () => {
        const empty = { n: { t: 'nil' } as GuestValue, a: { t: 'bool', v: true } as GuestValue };
        expect(shown('not n', empty)).toBe('true');
        expect(shown('a ~= n', empty)).toBe('true');
        expect(shown('n and false', empty)).toBe('nil');
    });
});

describe("Rikyu Builder's dates and times in Lua", () => {
    const tokyo = zoneValue('Asia/Tokyo')!;
    const newYork = zoneValue('America/New_York')!;
    const at = (text: string): string => {
        const result = lua.evaluate(text, { tokyo, ny: newYork });
        return 'error' in result ? `error: ${result.error}` : showValue(result);
    };

    it('makes and takes apart dates and times, as the Ajisai Words do', () => {
        expect(at('as_date({2023, 12, 2})')).toBe('2023-12-02');
        expect(at('time_parts(as_datetime({1969, 12, 31, 23, 59, 30}))')).toBe('[ 1969 12 31 23 59 30 ]');
        expect(at('as_datetime({as_date({2023, 12, 2}), as_time({9, 0})})')).toBe('2023-12-02 09:00:00');
        expect(at('day_of_week(as_date({2024, 2, 29}))')).toBe('4');
        expect(at('add_months(as_date({2024, 1, 31}), 1)')).toBe('2024-02-29');
        expect(at('days_between(as_date({2023, 1, 1}), as_date({2024, 1, 1}))')).toBe('365');
        expect(at('add_seconds(as_time({22, 13, 20}), 10000)')).toBe('01:00:00');
        expect(at('as_date({2023, 2, 29})')).toMatch(/that month has no such day$/u);
    });

    it('turns an instant into a datetime and back only with a time zone', () => {
        expect(at('to_datetime({timestamp = 1701486000}, tokyo)')).toBe('2023-12-02 12:00:00');
        expect(at('to_timestamp(as_datetime({2023, 12, 2, 12, 0, 0}), tokyo)')).toBe('2023-12-02T03:00:00Z');
        expect(at('to_timestamp(as_datetime({2023, 3, 12, 2, 30, 0}), ny)')).toBe('2023-03-12T07:30:00Z');
        expect(at('to_timestamp(as_datetime({2023, 11, 5, 1, 30, 0}), ny)')).toBe('2023-11-05T05:30:00Z');
        expect(at('to_datetime({timestamp = 0}, "Asia/Tokyo")')).toMatch(/to_datetime needs a time zone/u);
        expect(at('time_parts({timestamp = 0})')).toMatch(/a timestamp is an instant and has no date or hour until a time zone names it/u);
        expect(at('add_days({timestamp = 0}, 1)')).toMatch(/a day is not always 86400 seconds/u);
        expect(at('seconds_between({timestamp = 0}, {datetime = 0})')).toMatch(/are different kinds and cannot be compared/u);
    });

    it('reserves their names', () => {
        expect(lua.reserved('to_datetime')).toBe(true);
        expect(lua.reserved('date')).toBe(false);
    });
});

describe('the functions shared code defines', () => {
    it('finds function statements and functions given to a name', () => {
        expect(definedFunctions('function tax(x) return x end\nlocal half = function(x) return x / 2 end\nfunction util.round(x) end'))
            .toEqual(['tax', 'util.round', 'half']);
    });
});
