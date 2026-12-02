// Tables on the User sheet: Words named `T.c` read as the columns of `T`.

import { describe, expect, it } from 'vitest';
import {
    cellLiteral,
    groupTables,
    lexemes,
    orderColumns,
    padColumn,
    readDataColumn,
    removeRow,
    setCell,
    splitTableName,
    writeDataColumn
} from './user-sheet-table';

describe('grouping Words into tables', () => {
    it('reads `T.c` as column c of table T and anything else as a Word of its own', () => {
        expect(splitTableName('売上.単価')).toEqual({ table: '売上', column: '単価' });
        expect(splitTableName('A.B.C')).toEqual({ table: 'A', column: 'B.C' });
        for (const name of ['PRICE', '.X', 'X.', '.']) expect(splitTableName(name)).toBeNull();
        expect([...groupTables(['B.Y', 'PRICE', 'A.X', 'B.X'])]).toEqual([['B', ['B.Y', 'B.X']], ['A', ['A.X']]]);
    });

    it('keeps a column order and puts new columns after it', () => {
        expect(orderColumns(['T.A', 'T.B', 'T.C'], ['T.C', 'T.GONE', 'T.A'])).toEqual(['T.C', 'T.A', 'T.B']);
        expect(orderColumns(['T.B', 'T.A'], undefined)).toEqual(['T.B', 'T.A']);
    });
});

describe('data columns', () => {
    it('splits source into lexemes, a String whole', () => {
        expect(lexemes("[ 1 'a b' 'it's' ]")).toEqual(['[', '1', "'a b'", "'it's'", ']']);
        expect(lexemes("[ 'open ]")).toBeNull();
    });

    it('reads a body of literals as data and anything else as a formula', () => {
        expect(readDataColumn("[ 120 1/3 -2.5 'tea set' NIL TRUE ]")).toEqual(['120', '1/3', '-2.5', "'tea set'", 'NIL', 'TRUE']);
        expect(readDataColumn('[ ]')).toEqual([]);
        for (const formula of ['T.A 3 MUL', '[ PRICE 2 ]', '[ [ 1 ] ]', '[ 1 2', '120']) {
            expect(readDataColumn(formula)).toBeNull();
        }
        expect(writeDataColumn(['1', "'a b'"])).toBe("[ 1 'a b' ]");
        expect(writeDataColumn([])).toBe('[ ]');
    });

    it('turns typed text into the literal a cell holds', () => {
        expect(cellLiteral(' 71.65 ')).toBe('71.65');
        expect(cellLiteral('1/3')).toBe('1/3');
        expect(cellLiteral('')).toBe('NIL');
        expect(cellLiteral('nil')).toBe('NIL');
        expect(cellLiteral('tea set')).toBe("'tea set'");
        expect(cellLiteral("'tea'")).toBe("'tea'");
        expect(cellLiteral("it's")).toBe("'it's'");
        expect(cellLiteral("a' b")).toBeNull();
    });

    it('sets, removes and pads rows', () => {
        expect(setCell(['1', '2'], 1, '5')).toEqual(['1', '5']);
        expect(setCell(['1'], 3, '5')).toEqual(['1', 'NIL', 'NIL', '5']);
        expect(removeRow(['1', '2', '3'], 1)).toEqual(['1', '3']);
        expect(removeRow(['1'], 4)).toEqual(['1']);
        expect(padColumn(['1'], 3)).toEqual(['1', 'NIL', 'NIL']);
    });
});
