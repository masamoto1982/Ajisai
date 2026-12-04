// The Sheet's cards: grid paper merged freely, named, placed anywhere, and
// placed on the canvas grid, never over one another, and arranged as shapes
// are in a drawing program.

import { describe, expect, it } from 'vitest';
import {
    alignCards,
    arrangeApart,
    cardsOverlap,
    bookCards,
    distributeCards,
    cellAreas,
    columnName,
    coverMerges,
    formatAddress,
    formatArea,
    isCardName,
    isSheetName,
    mergeArea,
    newCard,
    newSheet,
    parseAddress,
    readSavedBook,
    readSavedCards,
    renameCard,
    renameReferences,
    resizeCard,
    saveBook,
    saveCards,
    setCellText,
    sheetNameFree,
    sizeOverlaps,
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

    it('rests a card on the canvas grid, so cards brought together join edge to edge', () => {
        expect(snapRect({ x: 245, y: 118, width: 56, height: 56 })).toEqual({ x: 252, y: 112 });
        expect(snapRect({ x: -40, y: 13, width: 56, height: 56 })).toEqual({ x: 0, y: 0 });
    });

    it('tells a place or a size that lies over another card', () => {
        const first = blank([], 2, 2);
        const second = newCard([first], makeId());
        expect(cardsOverlap([first, second])).toBe(false);
        expect(sizeOverlaps([first, second], first, 2, 3)).toBe(false);
        expect(sizeOverlaps([first, second], first, 2, 4)).toBe(true);
        second.x -= 2 * SQUARE;
        expect(cardsOverlap([first, second])).toBe(true);
    });
});

describe('arranging cards', () => {
    const at = (x: number, y: number, rows = 2, columns = 2): Card => {
        const card = blank([], rows, columns);
        card.x = x * SQUARE;
        card.y = y * SQUARE;
        return card;
    };
    const places = (cards: Card[]): number[][] => cards.map((card) => [card.x / SQUARE, card.y / SQUARE]);

    it('aligns edges and centres against the box that holds the cards', () => {
        const make = (): Card[] => [at(1, 1), at(6, 4, 2, 4), at(3, 9, 2, 1)];
        let cards = make();
        expect(alignCards(cards, 'left')).toBe(true);
        expect(places(cards)).toEqual([[1, 1], [1, 4], [1, 9]]);
        cards = make();
        alignCards(cards, 'right');
        expect(places(cards)).toEqual([[8, 1], [6, 4], [9, 9]]);
        cards = make();
        alignCards(cards, 'center');
        // The box runs from 1 to 10; centres land on the grid.
        expect(places(cards)).toEqual([[5, 1], [4, 4], [5, 9]]);
        cards = make();
        alignCards(cards, 'bottom');
        expect(places(cards)).toEqual([[1, 9], [6, 9], [3, 9]]);
        cards = make();
        alignCards(cards, 'top');
        expect(places(cards)).toEqual([[1, 1], [6, 1], [3, 1]]);
        expect(alignCards([at(0, 0)], 'left')).toBe(false);
        expect(alignCards(cards, 'top')).toBe(false);
    });

    it('spaces cards evenly, the outer two staying put', () => {
        const cards = [at(0, 0), at(20, 0), at(3, 5)];
        expect(distributeCards(cards, 'horizontal')).toBe(true);
        // A span of 22 squares holds 6 squares of cards: two gaps of 8.
        expect(places(cards)).toEqual([[0, 0], [20, 0], [10, 5]]);
        expect(distributeCards(cards, 'horizontal')).toBe(false);
        expect(distributeCards(cards.slice(0, 2), 'vertical')).toBe(false);
        const column = [at(0, 0), at(1, 3, 1), at(2, 10)];
        distributeCards(column, 'vertical');
        expect(places(column).map(([, y]) => y)).toEqual([0, 6, 10]);
    });

    it('keeps an arrangement only if it leaves no card over another', () => {
        // Two cards side by side, both two squares wide: aligning their left
        // edges would put one over the other, so both stay put.
        const a = at(0, 0);
        const b = at(2, 0);
        expect(arrangeApart([a, b], () => alignCards([a, b], 'left'))).toBe('overlap');
        expect(places([a, b])).toEqual([[0, 0], [2, 0]]);
        const c = at(0, 5);
        expect(arrangeApart([a, b, c], () => alignCards([a, c], 'right'))).toBe('unchanged');
        const d = at(3, 5);
        expect(arrangeApart([a, b, d], () => alignCards([a, d], 'left'))).toBe('moved');
        expect(places([a, d])).toEqual([[0, 0], [0, 5]]);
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
        // A place comes back on the grid, and a card saved over another moves off it.
        expect(readSavedCards([
            { name: 'a', x: 30, y: 40, rows: 2, columns: 2 },
            { name: 'b', x: 56, y: 56, rows: 2, columns: 2 }
        ], makeId).map((c) => [c.x, c.y])).toEqual([[28, 28], [112, 28]]);
    });

    it('sends each card to the interpreter as its name, size and filled cells', () => {
        const card = blank();
        setCellText(card, { column: 1, row: 1 }, 'A1 2 MUL');
        expect(JSON.parse(toBook([card]))).toEqual([
            { name: card.name, rows: 5, columns: 5, cells: [{ address: 'B2', text: 'A1 2 MUL' }] }
        ]);
    });
});

describe('sheets', () => {
    it('names sheets apart and keeps card names unique across the workbook', () => {
        const first = newSheet([], makeId);
        const second = newSheet([first], makeId);
        expect([first.name, second.name]).toEqual(['Sheet1', 'Sheet2']);
        expect(bookCards([first, second]).map((card) => card.name)).toEqual(['card1', 'card2']);
        // A card added to one sheet is named apart from every sheet's cards,
        // and placed among its own sheet's only.
        const third = newCard(second.cards, makeId(), bookCards([first, second]));
        expect(third.name).toBe('card3');
        for (const name of ['Sheet1', '売上', 'Q1 2026']) expect(isSheetName(name)).toBe(true);
        for (const name of ['', ' a', 'a ', 'x'.repeat(41), 'a\nb']) expect(isSheetName(name)).toBe(false);
        expect(sheetNameFree([first, second], first, 'sheet2')).toBe(false);
        expect(sheetNameFree([first, second], first, 'Sheet1')).toBe(true);
    });

    it('saves a workbook and reads it back, and reads old saves as one sheet', () => {
        const first = newSheet([], makeId);
        const second = newSheet([first], makeId);
        second.name = '計算';
        setCellText(second.cards[0]!, { column: 0, row: 0 }, 'card1.A1 2 MUL');
        const saved = saveBook([first, second], 1);
        const read = readSavedBook(JSON.parse(JSON.stringify(saved)), makeId);
        expect(read.active).toBe(1);
        expect(saveBook(read.sheets, read.active)).toEqual(saved);
        // Before sheets, a session saved a bare list of cards.
        const old = readSavedBook([{ name: 'calc', rows: 2, columns: 2 }], makeId);
        expect(old.sheets.map((sheet) => [sheet.name, sheet.cards.map((card) => card.name)])).toEqual([['Sheet1', ['calc']]]);
        // A duplicate sheet name, and a card name another sheet already has, are dropped.
        const messy = readSavedBook({
            sheets: [
                { name: 'A', cards: [{ name: 'x' }] },
                { name: 'a', cards: [{ name: 'y' }] },
                { name: 'B', cards: [{ name: 'X' }, { name: 'z' }] }
            ],
            active: 7
        }, makeId);
        expect(messy.sheets.map((sheet) => [sheet.name, sheet.cards.map((card) => card.name)])).toEqual([['A', ['x']], ['B', ['z']]]);
        expect(messy.active).toBe(1);
        for (const value of [null, {}, 'x', { sheets: [] }]) {
            const fresh = readSavedBook(value, makeId);
            expect(fresh.sheets.map((sheet) => [sheet.name, sheet.cards.length])).toEqual([['Sheet1', 1]]);
        }
    });
});
