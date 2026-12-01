// Where the Sheet puts each User Word: a view the session keeps, never a
// second dictionary.

import { describe, expect, it } from 'vitest';
import {
    areaContains,
    columnName,
    DEFAULT_SIZE,
    fitTable,
    fitText,
    formatAddress,
    formatArea,
    gridExtent,
    parseAddress,
    parsePlace,
    placeWords,
    readSavedLayout,
    type CellArea
} from './user-sheet-layout';

const noTwoMeet = (areas: Record<string, CellArea>): boolean => {
    const seen = new Set<string>();
    for (const area of Object.values(areas)) {
        for (let c = area.column; c < area.column + area.columns; c += 1) {
            for (let r = area.row; r < area.row + area.rows; r += 1) {
                const key = `${c},${r}`;
                if (seen.has(key)) return false;
                seen.add(key);
            }
        }
    }
    return true;
};

describe('cell addresses', () => {
    it('names columns as a spreadsheet does and reads them back', () => {
        expect([0, 25, 26, 27, 51, 701].map(columnName)).toEqual(['A', 'Z', 'AA', 'AB', 'AZ', 'ZZ']);
        for (const address of ['A1', 'Z9', 'AA10', 'ZZ9999']) {
            const cell = parseAddress(address);
            expect(cell).not.toBeNull();
            expect(formatAddress(cell!)).toBe(address);
        }
        expect(parseAddress('b3')).toEqual({ column: 1, row: 2 });
        for (const text of ['A0', 'AAA1', 'A10000', 'PRICE', '1A', '']) expect(parseAddress(text)).toBeNull();
    });

    it('reads a place as a top-left alone or as a rectangle either way round', () => {
        expect(parsePlace('B2')).toEqual({ at: { column: 1, row: 1 }, size: null });
        expect(parsePlace('B2:G3')).toEqual({ at: { column: 1, row: 1 }, size: { columns: 6, rows: 2 } });
        expect(parsePlace('g3:b2')).toEqual(parsePlace('B2:G3'));
        for (const text of ['B2:', 'B2:G3:H4', 'PRICE', ':B2']) expect(parsePlace(text)).toBeNull();
        expect(formatArea({ column: 1, row: 1, columns: 6, rows: 2 })).toBe('B2:G3');
        expect(formatArea({ column: 0, row: 0, columns: 1, rows: 1 })).toBe('A1:A1');
        expect(areaContains({ column: 1, row: 1, columns: 6, rows: 2 }, { column: 6, row: 2 })).toBe(true);
        expect(areaContains({ column: 1, row: 1, columns: 6, rows: 2 }, { column: 7, row: 2 })).toBe(false);
    });
});

describe('placing Words on the grid paper', () => {
    it('keeps a saved place, stands an address-named Word at its address, and stacks the rest down column A', () => {
        const { layout, areas } = placeWords(['TOTAL', 'H2', 'PRICE', 'QTY'], { PRICE: 'M1', GONE: 'D4' });
        expect(layout).toEqual({ PRICE: 'M1' });
        expect(areas.TOTAL).toEqual({ column: 0, row: 0, ...DEFAULT_SIZE });
        expect(areas.QTY).toEqual({ column: 0, row: 2, ...DEFAULT_SIZE });
        expect(areas.H2).toEqual({ column: 7, row: 1, ...DEFAULT_SIZE });
    });

    it('keeps a rectangle drawn by hand and takes each other Word at the size its value asks for', () => {
        const sizes: Record<string, { columns: number; rows: number }> = { WIDE: { columns: 10, rows: 2 } };
        const { layout, areas } = placeWords(
            ['WIDE', 'BOX'],
            { BOX: 'B2:C7' },
            (name) => sizes[name] ?? DEFAULT_SIZE
        );
        expect(areas.BOX).toEqual({ column: 1, row: 1, columns: 2, rows: 6 });
        expect(layout.BOX).toBe('B2:C7');
        // Column A from row 1 would meet BOX: the first rows it fits are past it.
        expect(areas.WIDE).toEqual({ column: 0, row: 7, columns: 10, rows: 2 });
    });

    it('shrinks a Word with only a top-left to clear its neighbour, and never lets two meet', () => {
        const { areas } = placeWords(['X', 'Y'], { X: 'A1:A1', Y: 'A1' }, () => ({ columns: 4, rows: 2 }));
        expect(areas.X).toEqual({ column: 0, row: 0, columns: 1, rows: 1 });
        // Y cannot have A1 at any size, so it is placed as if never moved.
        expect(areas.Y).toEqual({ column: 0, row: 1, columns: 4, rows: 2 });
        const crowded = placeWords(['A1', 'P', 'Q', 'R'], { P: 'A1', Q: 'B1', R: 'A1:B2' });
        expect(noTwoMeet(crowded.areas)).toBe(true);
        expect(Object.keys(crowded.areas).sort()).toEqual(['A1', 'P', 'Q', 'R']);
        expect(crowded.areas.A1).toEqual({ column: 0, row: 2, ...DEFAULT_SIZE });
        expect(crowded.areas.P).toEqual({ column: 0, row: 4, ...DEFAULT_SIZE });
        expect(crowded.areas.Q).toEqual({ column: 0, row: 6, ...DEFAULT_SIZE });
    });

    it('sizes the grid to what is placed, with room to grow', () => {
        expect(gridExtent([])).toEqual({ columns: 24, rows: 30 });
        expect(gridExtent([{ column: 20, row: 30, columns: 4, rows: 2 }])).toEqual({ columns: 30, rows: 40 });
    });

    it('reads a saved layout as untrusted', () => {
        expect(readSavedLayout({ A: 'b2', B: 'nowhere', C: 3, D: 'b2:c4' })).toEqual({ A: 'B2', D: 'B2:C4' });
        for (const value of [null, 'A1', ['A1'], undefined]) expect(readSavedLayout(value)).toEqual({});
    });
});

describe('how many squares a value asks for', () => {
    it('fits a name over its value, two rows high, within bounds', () => {
        expect(fitText('X', '3')).toEqual({ columns: 2, rows: 2 });
        expect(fitText('TOTAL', '≈0.3333333333')).toEqual({ columns: 5, rows: 2 });
        expect(fitText('X', '9'.repeat(200)).columns).toBe(16);
    });

    it('fits a table column by column, one row of squares per row shown', () => {
        const table = { columns: ['price', 'qty'], cells: [['120', '3'], ['80.5', '12']], rows: 2 };
        expect(fitTable('ORDERS', table)).toEqual({ columns: 5, rows: 4 });
        const long = { columns: ['n'], cells: Array.from({ length: 20 }, (_, i) => [String(i)]), rows: 100 };
        expect(fitTable('N', long)).toEqual({ columns: 2, rows: 2 + 15 + 1 });
    });
});
