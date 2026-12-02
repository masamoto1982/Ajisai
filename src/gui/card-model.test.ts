// The Sheet's cards: grid paper merged freely, named, placed anywhere, and
// snapped edge to edge.

import { describe, expect, it } from 'vitest';
import {
    cellAreas,
    columnName,
    coverMerges,
    formatAddress,
    formatArea,
    isCardName,
    mergeArea,
    newCard,
    parseAddress,
    readSavedCards,
    renameCard,
    renameReferences,
    resizeCard,
    saveCards,
    setCellText,
    snapRect,
    SQUARE,
    toBook,
    unmergeArea,
    type Card
} from './card-model';

let ids = 0;
const makeId = (): string => `c${(ids += 1)}`;
const blank = (cards: Card[] = [], rows = 5, columns = 5): Card => {
    const card = newCard(cards, makeId());
    resizeCard(card, rows, columns);
    return card;
};

describe('addresses', () => {
    it('names columns and squares as a spreadsheet does', () => {
        expect([0, 25, 26, 27, 51, 701].map(columnName)).toEqual(['A', 'Z', 'AA', 'AB', 'AZ', 'ZZ']);
        for (const address of ['A1', 'Z9', 'AA10', 'ZZ9999']) expect(formatAddress(parseAddress(address)!)).toBe(address);
        expect(parseAddress('b3')).toEqual({ column: 1, row: 2 });
        for (const text of ['A0', 'AAA1', 'A10000', 'PRICE', '1A', '']) expect(parseAddress(text)).toBeNull();
        expect(formatArea({ column: 1, row: 1, columns: 6, rows: 2 })).toBe('B2:G3');
        expect(formatArea({ column: 0, row: 0, columns: 1, rows: 1 })).toBe('A1');
    });
});

describe('merging squares into cells', () => {
    it('merges a rectangle into one cell that keeps the first text', () => {
        const card = blank();
        setCellText(card, { column: 1, row: 0 }, '8');
        setCellText(card, { column: 2, row: 0 }, '9');
        mergeArea(card, { column: 0, row: 0, columns: 3, rows: 1 });
        expect(card.merges).toEqual([{ column: 0, row: 0, columns: 3, rows: 1 }]);
        expect(card.cells).toEqual({ A1: { kind: 'entry', text: '8' } });
        expect(cellAreas(card).length).toBe(25 - 2);
        // A square of the merge writes to the merged cell.
        setCellText(card, { column: 2, row: 0 }, '7');
        expect(card.cells.A1?.text).toBe('7');
    });

    it('grows a selection that touches a merge to cover all of it, and unmerges', () => {
        const card = blank();
        mergeArea(card, { column: 1, row: 1, columns: 2, rows: 2 });
        expect(coverMerges(card, { column: 0, row: 0, columns: 2, rows: 2 }))
            .toEqual({ column: 0, row: 0, columns: 3, rows: 3 });
        mergeArea(card, { column: 0, row: 0, columns: 2, rows: 2 });
        expect(card.merges).toEqual([{ column: 0, row: 0, columns: 3, rows: 3 }]);
        unmergeArea(card, { column: 2, row: 2, columns: 1, rows: 1 });
        expect(card.merges).toEqual([]);
    });

    it('drops what falls outside when a card shrinks', () => {
        const card = blank();
        setCellText(card, { column: 4, row: 4 }, '1');
        setCellText(card, { column: 0, row: 0 }, '2');
        mergeArea(card, { column: 3, row: 0, columns: 2, rows: 1 });
        resizeCard(card, 3, 3);
        expect(card.cells).toEqual({ A1: { kind: 'entry', text: '2' } });
        expect(card.merges).toEqual([]);
    });
});

describe('naming cards', () => {
    it('takes one word that cannot be read as an address', () => {
        for (const name of ['calculator', '計算', 'my_card']) expect(isCardName(name)).toBe(true);
        for (const name of ['B3', 'a.b', 'a:b', 'two words', '', "it's", '1st']) expect(isCardName(name)).toBe(false);
    });

    it('rewrites references to a renamed card and refuses a name in use', () => {
        expect(renameReferences("prices.A1 2 MUL 'prices.A1' PRICES.b2:b4", 'prices', 'cost'))
            .toBe("cost.A1 2 MUL 'prices.A1' cost.b2:b4");
        const first = blank();
        const second = blank([first]);
        setCellText(second, { column: 0, row: 0 }, `${first.name}.A1 1 ADD`);
        expect(renameCard([first, second], first, 'prices')).toBe(true);
        expect(second.cells.A1?.text).toBe('prices.A1 1 ADD');
        expect(renameCard([first, second], second, 'PRICES')).toBe(false);
    });
});

describe('placing cards', () => {
    it('places a new card right of the others with a fresh name', () => {
        const first = blank();
        const second = newCard([first], makeId());
        expect(second.name).toBe('card2');
        // Four squares, as 四葩, the hydrangea's other name, has four petals.
        expect([second.rows, second.columns]).toEqual([2, 2]);
        expect(second.x).toBe(first.x + first.columns * SQUARE + SQUARE);
        expect(second.y).toBe(first.y);
    });

    it('snaps an edge brought close onto another card, and draws the guide', () => {
        const other = { x: 100, y: 100, width: 140, height: 140 };
        const snapped = snapRect({ x: 245, y: 104, width: 56, height: 56 }, [other]);
        expect(snapped.x).toBe(240);
        expect(snapped.y).toBe(100);
        expect(snapped.guides).toContainEqual({ axis: 'x', at: 240, from: 100, to: 240 });
        expect(snapped.guides).toContainEqual({ axis: 'y', at: 100, from: 100, to: 296 });
        const far = snapRect({ x: 300, y: 300, width: 56, height: 56 }, [other]);
        expect(far).toEqual({ x: 300, y: 300, guides: [] });
    });
});

describe('saving cards', () => {
    it('saves and reads cards back, dropping what is malformed', () => {
        const card = blank();
        card.name = 'calculator';
        setCellText(card, { column: 0, row: 0 }, '7');
        mergeArea(card, { column: 0, row: 4, columns: 2, rows: 1 });
        const saved = saveCards([card]);
        const read = readSavedCards(JSON.parse(JSON.stringify(saved)), makeId);
        expect(saveCards(read)).toEqual(saved);
        expect(readSavedCards([
            { name: 'ok', rows: 2, columns: 2, merges: ['A1:B1', 'A1:A2', 'Z9:Z10'], cells: { A1: { text: 'x' }, C9: { text: 'y' } } },
            { name: 'OK' },
            { name: 'B3' },
            null
        ], makeId).map((c) => [c.name, c.merges, c.cells])).toEqual([
            ['ok', [{ column: 0, row: 0, columns: 2, rows: 1 }], { A1: { kind: 'entry', text: 'x' } }]
        ]);
        for (const value of [null, {}, 'x', undefined]) expect(readSavedCards(value, makeId)).toEqual([]);
    });

    it('sends each card to the interpreter as its name, size and filled cells', () => {
        const card = blank();
        setCellText(card, { column: 1, row: 1 }, 'A1 2 MUL');
        expect(JSON.parse(toBook([card]))).toEqual([
            { name: card.name, rows: 5, columns: 5, cells: [{ address: 'B2', text: 'A1 2 MUL' }] }
        ]);
    });
});
