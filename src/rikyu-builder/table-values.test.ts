import { describe, expect, it } from 'vitest';
import { columnNames, parseDelimited, pasteInto, rowsInSight, setSquare, squareValue, TABLE_ROW_PX, tableBox, tableColumnWidths, tableFileText, tableValue, tableView, typedNumber, viewSquareText, widestRow } from './table-values';
import type { GuestValue } from './guest-language';

const num = (n: string, d = '1'): GuestValue => ({ t: 'num', n, d });
const str = (v: string): GuestValue => ({ t: 'str', v });

describe('a table', () => {
    it('reads each square as typed, in no language', () => {
        expect(typedNumber('0.1')).toEqual(num('1', '10'));
        expect(typedNumber('-1,234.50')).toEqual(num('-2469', '2'));
        expect(typedNumber('1e3')).toEqual(num('1000'));
        expect(typedNumber('1,23')).toBeNull();
        expect(typedNumber('.')).toBeNull();
        expect(squareValue('')).toEqual({ t: 'nil' });
        expect(squareValue('TRUE')).toEqual({ t: 'bool', v: true });
        expect(squareValue('2023-12-02')).toEqual({ t: 'record', entries: [[str('date'), num('19693')]] });
        expect(squareValue(' りんご ')).toEqual(str('りんご'));
    });

    it('is the Record of its columns, named by its first row', () => {
        const value = tableValue([['name', 'price', ''], ['りんご', '120', ''], ['みかん', '80.5', ''], ['', '', '']]);
        expect(value).toEqual({ t: 'record', entries: [
            [str('name'), { t: 'list', items: [str('りんご'), str('みかん')] }],
            [str('price'), { t: 'list', items: [num('120'), num('161', '2')] }]
        ] });
        expect(columnNames([['a', '', 'a', 'A']])).toEqual(['a', 'column2', 'a_2', 'A_3']);
        expect(tableValue([])).toEqual({ t: 'record', entries: [] });
    });

    it('reads text copied from a spreadsheet, or a CSV file, quotes and all', () => {
        expect(parseDelimited('a\tb\n1\t2\n')).toEqual([['a', 'b'], ['1', '2']]);
        expect(parseDelimited('name,note\r\n"Yamada, Inc.","say ""hi""\nthere"')).toEqual([['name', 'note'], ['Yamada, Inc.', 'say "hi"\nthere']]);
    });

    it('drops its last row from its value once Delete has emptied each of its squares, as before (S-02)', () => {
        let grid = setSquare([['task', 'days'], ['a', '3'], ['b', '4']], 2, 0, '');
        expect(tableValue(grid)).toEqual({ t: 'record', entries: [
            [str('task'), { t: 'list', items: [str('a'), { t: 'nil' }] }],
            [str('days'), { t: 'list', items: [num('3'), num('4')] }]
        ] });
        grid = setSquare(grid, 2, 1, '');
        expect(tableValue(grid)).toEqual({ t: 'record', entries: [
            [str('task'), { t: 'list', items: [str('a')] }],
            [str('days'), { t: 'list', items: [num('3')] }]
        ] });
    });

    it('grows to hold what is typed or pasted into it', () => {
        expect(setSquare([['a']], 1, 2, 'x')).toEqual([['a', '', ''], ['', '', 'x']]);
        expect(pasteInto([['a', 'b'], ['1', '2']], [['9'], ['8']], 1, 1)).toEqual([['a', 'b'], ['1', '9'], ['', '8']]);
    });

    it('shows any value of a table\'s shape as one', () => {
        expect(tableView({ t: 'record', entries: [[str('x'), { t: 'list', items: [num('1'), num('2')] }], [str('y'), { t: 'list', items: [num('3')] }]] }))
            .toEqual({ names: ['x', 'y'], rows: [[num('1'), num('3')], [num('2'), { t: 'nil' }]] });
        expect(tableView({ t: 'list', items: [
            { t: 'record', entries: [[str('a'), num('1')]] },
            { t: 'record', entries: [[str('b'), num('2')]] }
        ] })).toEqual({ names: ['a', 'b'], rows: [[num('1'), { t: 'nil' }], [{ t: 'nil' }, num('2')]] });
        expect(tableView({ t: 'list', items: [{ t: 'list', items: [num('1'), num('2')] }] })).toEqual({ names: ['1', '2'], rows: [[num('1'), num('2')]] });
        expect(tableView(num('3'))).toBeNull();
        expect(tableView({ t: 'record', entries: [[str('a'), num('1')]] })).toBeNull();
    });
});

describe('laying a long table out (V-03, V-13)', () => {
    it('makes only the rows in sight, with twenty spare above and below', () => {
        expect(rowsInSight(0, 220, 100_000)).toEqual({ first: 0, last: 31 });
        expect(rowsInSight(50_000 * TABLE_ROW_PX, 220, 100_000)).toEqual({ first: 49_980, last: 50_031 });
        expect(rowsInSight(10_000 * TABLE_ROW_PX, 220, 30)).toEqual({ first: 30, last: 30 });
    });
    it('sizes each column by its longest text, wide characters counting two', () => {
        const grid = [['date', '店舗'], ['2026-12-24', '東京都港区の本店'], ['2026-12-25', 'x']];
        const widths = tableColumnWidths(grid.length, 2, (r, c) => grid[r]![c]!);
        expect(widths[0]).toBe(Math.ceil(10 * 7.25 + 17));
        expect(widths[1]).toBe(Math.ceil(16 * 7.25 + 17));
        expect(tableColumnWidths(1, 1, () => 'a')).toEqual([64]);
        expect(tableColumnWidths(1, 1, () => 'a'.repeat(200))).toEqual([320]);
    });
    it('measures a hundred thousand rows at once and finds the widest row by a loop', () => {
        const rows = Array.from({ length: 100_000 }, (_, at) => [String(at)]);
        rows.push(['a', 'b', 'c']);
        expect(widestRow(rows)).toBe(3);
        expect(tableColumnWidths(rows.length, 1, (r) => rows[r]![0]!)).toEqual([64]);
    });
    it('boxes a table twenty rows high at most, an empty column to type into beside it', () => {
        expect(tableBox([80, 80], 1000, 8)).toEqual({ across: Math.ceil((160 + 80) / 8), down: Math.ceil(20.5 * TABLE_ROW_PX / 8) });
        expect(tableBox([80], 3, 8).down).toBe(Math.ceil(4.5 * TABLE_ROW_PX / 8));
    });
    it('writes one square of a long table copying only its row', () => {
        const grid = [['a', 'b'], ['1', '2'], ['3', '4']];
        const after = setSquare(grid, 2, 1, '9');
        expect(after).toEqual([['a', 'b'], ['1', '2'], ['3', '9']]);
        expect(after[1]).toBe(grid[1]);
        expect(grid[2]).toEqual(['3', '4']);
    });
});

describe("a formula's table writes numbers as the shape says (試験 4 B-1)", () => {
    it('groups digits and fixes places for numbers only', () => {
        expect(viewSquareText(num('29945645'), null, false)).toBe('29945645');
        expect(viewSquareText(num('29945645'), null, true)).toBe('29,945,645');
        expect(viewSquareText(num('1', '3'), 2, false)).toBe('≈0.33');
        expect(viewSquareText({ t: 'float', v: 1234567.5 }, 2, true)).toBe('1,234,567.50');
        expect(viewSquareText({ t: 'real', sign: '', exponent: 0, digits: '14142135623730950' }, 3, false)).toBe('≈1.414');
        // Strings, NIL and truth values are written as they are.
        expect(viewSquareText(str('1234567'), null, true)).toBe('1234567');
        expect(viewSquareText({ t: 'nil' }, 2, true)).toBe('');
        expect(viewSquareText({ t: 'bool', v: true }, 2, true)).toBe('TRUE');
    });
});

describe('reading a dropped table file in its encoding (R-1)', () => {
    const text = '回号,曜日,抽せん日\r\n第0709回,金曜日,2026/12/25\r\n';
    const hex = (h: string): Uint8Array => Uint8Array.from(h.match(/../gu)!.map((b) => parseInt(b, 16)));
    const utf16 = (bigEndian: boolean): Uint8Array => {
        const out = new Uint8Array(2 + text.length * 2);
        out.set(bigEndian ? [0xfe, 0xff] : [0xff, 0xfe]);
        for (let at = 0; at < text.length; at += 1) {
            const code = text.charCodeAt(at);
            out[2 + at * 2] = bigEndian ? code >> 8 : code & 0xff;
            out[3 + at * 2] = bigEndian ? code & 0xff : code >> 8;
        }
        return out;
    };
    const utf8 = new TextEncoder().encode(text);
    const shiftJis = hex('89f18d862c976a93fa2c928a82b982f193fa0d0a91e63037303989f12c8be0976a93fa2c323032362f31322f32350d0a');
    it('reads UTF-8, UTF-8 with a mark, UTF-16 with a mark and Shift_JIS as the same table', () => {
        const withMark = new Uint8Array([0xef, 0xbb, 0xbf, ...utf8]);
        for (const bytes of [utf8, withMark, utf16(false), utf16(true), shiftJis]) {
            expect(tableFileText(bytes)).toBe(text);
            expect(parseDelimited(tableFileText(bytes)!)).toEqual(parseDelimited(text));
        }
        expect(tableFileText(shiftJis.buffer as ArrayBuffer)).toBe(text);
        expect(parseDelimited(tableFileText(shiftJis)!)[0]![0]).toBe('回号');
    });
    it('reads nothing from bytes no encoding reads whole, rather than a garbled table', () => {
        expect(tableFileText(new Uint8Array([0x41, 0xfd, 0xfe, 0x2c, 0x42]))).toBeNull();
    });
});
