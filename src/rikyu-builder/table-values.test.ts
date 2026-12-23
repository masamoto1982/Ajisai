import { describe, expect, it } from 'vitest';
import { columnNames, parseDelimited, pasteInto, setSquare, squareValue, tableValue, tableView, typedNumber } from './table-values';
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
