// The Sheet's cards: each one cell, named, shaped in squares, placed on the
// canvas grid, never over one another, and arranged as shapes
// are in a drawing program.

import { describe, expect, it } from 'vitest';
import {
    CARD_MARGIN,
    CORNER_CHOICES,
    INNER_TRIM,
    deleteTarget,
    outlineCorners,
    outlineName,
    roundedCorners,
    NEW_SHAPE_CORNERS,
    isCorners,
    ROUNDINGS,
    ROUNDING_NAMES,
    ELLIPSE,
    shapeCorners,
    shapeOutline,
    shapeRings,
    alignCards,
    arrangeOnPage,
    bookCards,
    cardOutline,
    outlineTextRoom,
    textPlace,
    cardsOverlap,
    cardsFitPage,
    pageRect,
    cssColor,
    DEFAULT_STYLE,
    lineDashes,
    newCardAt,
    overlapPairs,
    restackCards,
    readStyle,
    styleCards,
    distributeCards,
    duplicateCards,
    isCardName,
    isSheetName,
    nameFrom,
    nameProblem,
    freshSheetName,
    type NameRules,
    newCard,
    scopeOf,
    treeOrder,
    withDescendants,
    enclosingRect,
    newSheet,
    readSavedBook,
    readSavedCards,
    renameCard,
    resizeCard,
    saveBook,
    savedLibraries,
    renameSheet,
    cardRect,
    saveCards,
    setCardText,
    setCorners,
    sheetNameFree,
    sizeOverlaps,
    snapRect,
    SQUARE,
    engineShapes,
    formulaOf,
    inputKind,
    movesStates,
    RANGE_EXTRA,
    plainValue,
    readSavedValue,
    sameValue,
    setInputKind,
    squareTextSize,
    acceptedKeys,
    stateMovers,
    inputMoves,
    reachedShapes,
    movesByChange,
    clockRate,
    dueTicks,
    DEFAULT_KEYS,
    DEFAULT_BAUD,
    silverSide,
    placeRect,
    pageTrim,
    gridOffset,
    snapToGrid,
    silverSize,
    serialBaud,
    DEFAULT_RATE,
    activeRule,
    ruleExtra,
    checkVerdict,
    isShown,
    readImage,
    imageCardSize,
    PICTURE_EXTRA,
    NEXT_EXTRA,
    boardGrid,
    BOARD_COLOURS,
    SHOW_EXTRA,
    CHECK_EXTRA,
    risingSounds,
    makeSheet,
    orientationOf,
    takesNames,
    type Card,
    type Sheet
} from './card-model';
import type { GuestValue } from './guest-language';
import { AJISAI_NOTATION, showValue } from './value-display';

/**
 * A stand-in for a guest language: words are split at spaces, `MUL` and
 * `ADD` are its words, and a word that is neither a number, a word nor a
 * shape's name is plain text.
 */
const WORDS = new Set(['MUL', 'ADD']);
const rules: NameRules = {
    references: (text) => text.split(/\s+/u).filter((word) => word !== '' && !/^[0-9]/u.test(word) && !WORDS.has(word.toUpperCase())),
    rename: (text, replacements) => text.split(' ').map((word) => replacements.get(word.toUpperCase()) ?? word).join(' '),
    reserved: (name) => WORDS.has(name.toUpperCase()),
    isPlainText: (text, names) => text.trim().split(/\s+/u)
        .every((word) => !/^[0-9]/u.test(word) && !WORDS.has(word.toUpperCase()) && !names.has(word.toUpperCase()))
};

/** The cards as the one sheet of a workbook. */
const oneSheet = (...cards: Card[]): Sheet[] => [makeSheet('sheet', 'Sheet1', 'landscape', cards)];

let ids = 0;
const makeId = (): string => `c${(ids += 1)}`;
/** A stand-in for Math.random that draws the letters of `names`, in order, then `a`s. */
const draws = (...names: string[]): (() => number) => {
    const queue = [...names.join('')].map((letter) => (letter.charCodeAt(0) - 97 + 0.5) / 26);
    return () => queue.shift() ?? 0;
};
const blank = (cards: Card[] = [], rows = 5, columns = 5): Card => {
    const card = newCard(cards, makeId());
    resizeCard(card, rows, columns);
    return card;
};

describe('the text of a board square', () => {
    it('is as large as a wide, low square\'s height allows, and a square\'s as before (R5)', () => {
        const before = (side: number, text: string): number => {
            const length = [...text].length;
            return Math.max(6, Math.round(length > 1 ? Math.min(side * 0.72, (side * 0.9) / (length * 0.62)) : side * 0.72));
        };
        for (const side of [24, 40, 96]) for (const text of ['K', '12', 'Queen', 'abcdefghijklm']) expect(squareTextSize(side, side, text)).toBe(before(side, text));
        // 147 by 24, 13 characters: 16 pixels, where it was 6.
        expect(squareTextSize(147, 24, 'abcdefghijklm')).toBe(16);
        expect(before(24, 'abcdefghijklm')).toBe(6);
        // Full-width characters are counted wider than half-width ones.
        expect(squareTextSize(147, 24, '株式会社山田商店本店')).toBeLessThan(squareTextSize(147, 24, 'abcdefghij'));
        expect(squareTextSize(147, 24, '株式会社山田商店本店')).toBe(13);
        expect(squareTextSize(40, 40, '王')).toBe(29);
    });
});

describe('a card is one cell', () => {
    it('holds one text, empty when blank, and keeps its shape within bounds', () => {
        const card = blank();
        setCardText(card, '120');
        expect(card.cell).toEqual({ kind: 'formula', text: '120' });
        setCardText(card, 'Unit price', 'text');
        expect(card.cell).toEqual({ kind: 'text', text: 'Unit price' });
        setCardText(card, '  ');
        expect(card.cell).toBeNull();
        resizeCard(card, 0, 2.7);
        expect([card.rows, card.columns]).toEqual([1, 2]);
    });

    it('starts one cell 64 pixels high and 88 wide (1 : √2 on the grid), on a grid of 8 pixels', () => {
        const card = newCard([], makeId());
        expect(SQUARE).toBe(8);
        expect([card.rows * SQUARE, card.columns * SQUARE, card.corners, card.align, card.cell])
            .toEqual([64, 88, 4, { across: 'center', down: 'middle' }, null]);
    });

    it('puts a new sheet\'s first shape on the grid\'s line every 4 squares, inside the page\'s inner trim (K-08)', () => {
        const card = newCard([], makeId());
        expect([card.x, card.y]).toEqual([INNER_TRIM + CARD_MARGIN, INNER_TRIM + CARD_MARGIN]);
        expect(card.x).toBe(40);
        // The grid is laid out from the trim, a dotted line every 4 squares.
        expect((card.x - INNER_TRIM) % (4 * SQUARE)).toBe(0);
    });

    it('takes an outline of 1 to 12 corners, one an ellipse and two a lens, filling its box', () => {
        expect(cardOutline(4)).toBeNull();
        expect(cardOutline(1)).toBe('ellipse(50% 50% at 50% 50%)');
        expect(cardOutline(3)).toBe('polygon(50% 0%, 100% 100%, 0% 100%)');
        // An even count has a flat top: six corners make a hexagon on its side.
        expect(cardOutline(6)).toBe('polygon(75% 0%, 100% 50%, 75% 100%, 25% 100%, 0% 50%, 25% 0%)');
        const card = newCard([], makeId());
        // A value has the largest rectangle the outline holds as its room,
        // and its middle is the outline's centre of area.
        expect(outlineTextRoom(4)).toEqual({ room: { left: 0, top: 0, width: 1, height: 1 }, middle: 0.5 });
        expect(outlineTextRoom(3)).toEqual({ room: { left: 0.25, top: 0.5, width: 0.5, height: 0.5 }, middle: 0.6667 });
        expect(outlineTextRoom(6).middle).toBe(0.5);
        expect(outlineTextRoom(5).middle).toBeGreaterThan(0.5);
        // In a triangle the middle sits on the centre of area, two thirds down.
        const middle = textPlace(3, { across: 'center', down: 'middle' });
        expect(middle.top + middle.height / 2).toBeCloseTo(0.6667, 4);
        expect(textPlace(3, { across: 'left', down: 'bottom' })).toEqual(outlineTextRoom(3).room);
        expect(setCorners(card, 5)).toBe(true);
        expect(setCorners(card, 5)).toBe(false);
        expect(setCorners(card, 13)).toBe(false);
        expect(card.corners).toBe(5);
    });
});

describe('naming cards', () => {
    it('takes a name every guest language can write as a variable', () => {
        for (const name of ['calculator', 'B3', 'my_card', '_x', 'Q1_2026', 'x'.repeat(40)]) expect(isCardName(name)).toBe(true);
        for (const name of ['計算', 'a.b', 'a:b', 'two words', '', "it's", '1st', 'unit-price', 'x'.repeat(41)]) expect(isCardName(name)).toBe(false);
        expect(['unit-price', '1st', '計算', ' a b '].map(nameFrom)).toEqual(['unit_price', '_1st', '__', 'a_b']);
    });

    it('rewrites references to a renamed card and refuses a name in use or the language\'s', () => {
        const first = blank();
        const second = blank([first]);
        setCardText(second, `${first.name} 1 ADD`);
        expect(renameCard(oneSheet(first, second), first, 'prices', rules)).toBe(true);
        expect(second.cell?.text).toBe('prices 1 ADD');
        expect(renameCard(oneSheet(first, second), second, 'PRICES', rules)).toBe(false);
        expect(renameCard(oneSheet(first, second), second, 'mul', rules)).toBe(false);
        // Text is not a formula: it is left as typed.
        setCardText(second, 'prices list', 'text');
        expect(renameCard(oneSheet(first, second), first, 'cost', rules)).toBe(true);
        expect(second.cell?.text).toBe('prices list');
    });
});

describe('placing cards', () => {
    it('places a new card right of the others with a fresh name', () => {
        const first = blank();
        const second = newCard([first], makeId(), [first], [], draws('qvkox'));
        // A new shape is named five letters drawn at random.
        expect(second.name).toBe('qvkox');
        expect(second.x).toBe(first.x + first.columns * SQUARE + 4 * SQUARE);
        expect(second.y).toBe(first.y);
    });

    it('rests a card on the canvas grid, so cards brought together join edge to edge', () => {
        expect(snapRect({ x: 245, y: 118, width: 56, height: 56 })).toEqual({ x: 248, y: 120 });
        expect(snapRect({ x: -40, y: 13, width: 56, height: 56 })).toEqual({ x: 0, y: 16 });
    });

    it('tells a place or a size that lies over another card', () => {
        const first = blank([], 2, 2);
        const second = newCard([first], makeId());
        expect(cardsOverlap([first, second])).toBe(false);
        expect(sizeOverlaps([first, second], first, 2, 6)).toBe(false);
        expect(sizeOverlaps([first, second], first, 2, 7)).toBe(true);
        second.x -= 5 * SQUARE;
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

    it('keeps an arrangement that lays one card over another', () => {
        // Two cards side by side, both two squares wide: aligning their left
        // edges puts one over the other, and that is kept.
        const a = at(0, 0);
        const b = at(2, 0);
        expect(arrangeOnPage([a, b], () => alignCards([a, b], 'left'))).toBe('moved');
        expect(places([a, b])).toEqual([[0, 0], [0, 0]]);
        const c = at(0, 5);
        expect(arrangeOnPage([a, b, c], () => alignCards([a, c], 'right'))).toBe('unchanged');
    });

    it('lists each pair lying over one another, the one behind first', () => {
        const a = at(0, 0, 4, 4);
        const b = at(2, 2);
        const c = at(10, 0);
        const d = at(3, 3);
        expect(overlapPairs([a, b, c, d]).map(([back, front]) => [back, front].map((card) => [a, b, c, d].indexOf(card))))
            .toEqual([[0, 1], [0, 3], [1, 3]]);
        // Cards that only touch do not overlap.
        expect(overlapPairs([at(0, 0), at(2, 0)])).toEqual([]);
    });

    it('brings shapes forward and sends them backward past the nearest shape they lie over', () => {
        const a = at(0, 0, 4, 4);
        const apart = at(20, 20);
        const b = at(2, 2);
        const c = at(3, 3);
        const order = (cards: Card[]): number[] => cards.map((card) => [a, apart, b, c].indexOf(card));
        const cards = [a, apart, b, c];
        // Forward passes b, the nearest over a, not apart, which a does not touch.
        expect(restackCards(cards, [a], 'forward')).toBe(true);
        expect(order(cards)).toEqual([1, 2, 0, 3]);
        expect(restackCards(cards, [a], 'forward')).toBe(true);
        expect(order(cards)).toEqual([1, 2, 3, 0]);
        expect(restackCards(cards, [a], 'forward')).toBe(false);
        expect(restackCards(cards, [a], 'backward')).toBe(true);
        expect(order(cards)).toEqual([1, 2, 0, 3]);
        expect(restackCards(cards, [apart], 'backward')).toBe(false);
        // To the back and front, the chosen keep their order among themselves.
        expect(restackCards(cards, [c, b], 'back')).toBe(true);
        expect(order(cards)).toEqual([2, 3, 1, 0]);
        expect(restackCards(cards, [b, c], 'front')).toBe(true);
        expect(order(cards)).toEqual([1, 0, 2, 3]);
        expect(restackCards(cards, [b, c], 'front')).toBe(false);
    });
});

describe('rounded corners', () => {
    it('cuts every corner where a circle of one radius in pixels touches its sides, however the box is stretched', () => {
        // A 96 by 32 rectangle: each corner's arc starts 8 pixels along both sides.
        const points = roundedCorners([[0, 0], [1, 0], [1, 1], [0, 1]], 96, 32);
        const px = points.map(([x, y]) => [x * 96, y * 32]);
        expect(px[0]![0]).toBeCloseTo(0);
        expect(px[0]![1]).toBeCloseTo(8);
        expect(px[8]![0]).toBeCloseTo(8);
        expect(px[8]![1]).toBeCloseTo(0);
        // Every point stays within the box, and each arc point is 8 pixels from its centre.
        for (const [x, y] of points) {
            expect(x).toBeGreaterThanOrEqual(0);
            expect(x).toBeLessThanOrEqual(1);
            expect(y).toBeGreaterThanOrEqual(0);
            expect(y).toBeLessThanOrEqual(1);
        }
        for (const [x, y] of px.slice(0, 9)) expect(Math.hypot(x! - 8, y! - 8)).toBeCloseTo(8);
    });

    it('shrinks the radius on a short side so two arcs never overlap', () => {
        const px = roundedCorners([[0, 0], [1, 0], [1, 1], [0, 1]], 96, 8).map(([x, y]) => [x * 96, y * 8]);
        expect(px[0]![1]).toBeCloseTo(4);
    });

    it('rounds only a shape that says so, and leaves an ellipse alone', () => {
        const card = blank();
        expect(shapeOutline(card)).toBeNull();
        expect(shapeCorners(card)).toEqual(outlineCorners(4));
        card.rounded = 1;
        expect(shapeOutline(card)).toMatch(/^polygon\(/u);
        expect(shapeCorners(card).length).toBe(4 * 9);
        card.corners = ELLIPSE;
        expect(shapeOutline(card)).toBe('ellipse(50% 50% at 50% 50%)');
    });

    it('rounds a shape of its own form ring by ring, a hollow corner too', () => {
        const card = blank();
        card.columns = 12;
        card.rows = 12;
        // An L: five outward corners and one hollow one.
        card.path = [[[0, 0], [0.5, 0], [0.5, 0.5], [1, 0.5], [1, 1], [0, 1]]];
        expect(shapeRings(card)).toEqual(card.path);
        card.rounded = 1;
        const [ring] = shapeRings(card);
        expect(ring!.length).toBe(6 * 9);
        // The hollow corner at (0.5, 0.5) is filleted: no point of the ring reaches it.
        expect(ring!.some(([x, y]) => x === 0.5 && y === 0.5)).toBe(false);
    });

    it('rounds by the radius the shape names, in squares', () => {
        const card = blank();
        card.rows = 12;
        card.columns = 12;
        for (const radius of [1, 2, 4]) {
            card.rounded = radius;
            // The top-left corner's arc starts `radius` squares down its left side.
            const left = shapeCorners(card).filter(([x]) => x === 0).map(([, y]) => y * 96);
            expect(Math.min(...left)).toBeCloseTo(radius * 8);
        }
    });

    it('is saved and read back, a workbook saved with rounded: true reading as one square', () => {
        for (const radius of [1, 2, 4]) {
            const card = blank();
            card.rounded = radius;
            const read = readSavedCards(JSON.parse(JSON.stringify(saveCards([card]))), makeId);
            expect(read[0]!.rounded).toBe(radius);
        }
        expect(saveCards([blank()])[0]).not.toHaveProperty('rounded');
        const old = { ...JSON.parse(JSON.stringify(saveCards([blank()])))[0], rounded: true };
        expect(readSavedCards([old], makeId)[0]!.rounded).toBe(1);
        // A radius that is no step is read past: the corners stay sharp.
        expect(readSavedCards([{ ...old, rounded: 3 }], makeId)[0]!).not.toHaveProperty('rounded');
    });

    it('offers the circle, the triangle and the rectangle as new shapes, every rounding a step', () => {
        expect(NEW_SHAPE_CORNERS).toEqual([ELLIPSE, 3, 4]);
        expect(NEW_SHAPE_CORNERS.every(isCorners)).toBe(true);
        expect(ROUNDINGS.length).toBe(ROUNDING_NAMES.length);
    });
});

describe('saving cards', () => {
    it('saves and reads cards back, dropping what is malformed', () => {
        const card = blank();
        card.name = 'calculator';
        setCardText(card, '7');
        const saved = saveCards([card]);
        const read = readSavedCards(JSON.parse(JSON.stringify(saved)), makeId);
        expect(saveCards(read)).toEqual(saved);
        expect(readSavedCards([
            { name: 'ok', rows: 2, columns: 2, corners: 0, align: { across: 'right', down: 'top' }, cell: { text: 'x' } },
            { name: 'odd', corners: 13 },
            { name: 'OK' },
            { name: 'B3' },
            null
        ], makeId).map((c) => [c.name, c.corners, c.align.across, c.cell]))
            .toEqual([['ok', 1, 'right', { kind: 'formula', text: 'x' }], ['odd', 4, 'center', null], ['B3', 4, 'center', null]]);
        for (const value of [null, {}, 'x', undefined]) expect(readSavedCards(value, makeId)).toEqual([]);
        // A place comes back on the grid, and a card saved over another stays there, in front.
        expect(readSavedCards([
            { name: 'a', x: 30, y: 40, rows: 2, columns: 2, cell: null },
            { name: 'b', x: 40, y: 48, rows: 2, columns: 2, cell: null }
        ], makeId).map((c) => [c.name, c.x, c.y])).toEqual([['a', 32, 40], ['b', 40, 48]]);
    });

    it('puts a workbook saved on the 28-pixel grid on today\'s, each edge to the nearest line', () => {
        // Two cards that joined edge to edge, 1 × 3 and 2 × 2 old squares.
        const old = readSavedBook({
            sheets: [{
                name: 'Sheet1',
                cards: [
                    { name: 'a', x: 28, y: 28, rows: 1, columns: 3, cell: null },
                    { name: 'b', x: 112, y: 28, rows: 2, columns: 2, cell: null }
                ]
            }],
            active: 0
        }, makeId);
        const rects = old.sheets[0]!.children.map(cardRect).map((r) => [r.x, r.y, r.width, r.height]);
        expect(rects).toEqual([[32, 32, 80, 24], [112, 32, 56, 56]]);
        // A workbook saved at today's pitch reads back as it was.
        const today = saveBook(old.sheets, 0);
        expect(today.grid).toBe(8);
        expect(saveBook(readSavedBook(JSON.parse(JSON.stringify(today)), makeId).sheets, 0)).toEqual(today);
    });

    it('mends names a guest language cannot write, rewriting references to them', () => {
        const read = readSavedBook({
            grid: SQUARE,
            sheets: [{
                name: 'My data',
                cards: [
                    { name: 'unit-price', x: 0, y: 0, cell: { kind: 'formula', text: '120' } },
                    { name: '合計', x: 200, y: 0, cell: { kind: 'formula', text: 'unit-price 3 MUL' } },
                    { name: 'other', x: 400, y: 0, cell: { kind: 'formula', text: 'My data.unit-price' } }
                ]
            }],
            active: 0
        }, makeId, rules);
        expect(read.sheets.map((sheet) => sheet.name)).toEqual(['My_data']);
        expect(read.sheets[0]!.children.map((c) => [c.name, c.cell?.text])).toEqual([
            ['unit_price', '120'],
            ['__', 'unit_price 3 MUL'],
            // Not a reference: a sheet's name never held a space, so `My data.` never named this sheet.
            ['other', 'My data.unit-price']
        ]);
    });

    it('tells text from a formula once, for a cell saved before cells had kinds', () => {
        const read = readSavedBook({
            grid: SQUARE,
            sheets: [{
                name: 'Sheet1',
                cards: [
                    { name: 'price', x: 0, y: 0, cell: { kind: 'entry', text: '120' } },
                    { name: 'label', x: 200, y: 0, cell: { kind: 'entry', text: 'Unit cost' } },
                    { name: 'total', x: 400, y: 0, cell: { kind: 'entry', text: 'price 3 MUL' } },
                    { name: 'kept', x: 600, y: 0, cell: { kind: 'text', text: '42' } }
                ]
            }],
            active: 0
        }, makeId, rules);
        expect(read.sheets[0]!.children.map((c) => c.cell?.kind)).toEqual(['formula', 'text', 'formula', 'text']);
    });
});

describe('reading a step back for undo and redo (M-11)', () => {
    const saved = {
        grid: SQUARE,
        sheets: [
            {
                name: 'Stock',
                cards: [
                    { name: 'onhand', x: 0, y: 0, cell: { kind: 'formula', text: '5' } },
                    { name: 'short', x: 200, y: 0, cell: { kind: 'formula', text: 'onhand 2 MUL' } },
                    { line: { from: 'onhand', to: 'short', points: [[0, 0], [10, 0]] } },
                    { name: 'received', x: 400, y: 0, cell: { kind: 'state', text: '0' }, next: 'onhand', still: ['Stock.onhand'] }
                ]
            },
            { name: 'Orders', cards: [{ name: 'onhand', x: 0, y: 0, cell: { kind: 'formula', text: 'Stock.onhand' } }] }
        ],
        active: 0
    };
    const idsOf = (sheets: readonly Sheet[]): Map<string, string> =>
        new Map(sheets.flatMap((sheet) => sheet.children.filter((card) => !card.line).map((card) => [`${sheet.name}.${card.name}`, card.id] as const)));

    it('keeps the id of each shape by its sheet\'s name and its own, and the lines and inputs read join the kept ids', () => {
        const now = readSavedBook(saved, makeId, rules).sheets;
        const before = idsOf(now);
        const back = readSavedBook(saveBook(now, 0), makeId, rules, (sheet, name) => before.get(`${sheet}.${name}`)).sheets;
        expect(idsOf(back)).toEqual(before);
        const [onhand, short, line, received] = back[0]!.children;
        expect(line!.line).toMatchObject({ from: onhand!.id, to: short!.id });
        expect(received!.still).toEqual([onhand!.id]);
        // The two shapes named onhand, one a sheet, keep each its own id.
        expect(back[1]!.children[0]!.id).toBe(before.get('Orders.onhand'));
    });

    it('gives a shape renamed since the step a new id when the rename is undone, and no id twice', () => {
        const now = readSavedBook(saved, makeId, rules).sheets;
        const step = saveBook(now, 0);
        const old = idsOf(now);
        expect(renameCard(now, now[0]!.children[1]!, 'shortage', rules)).toBe(true);
        const current = idsOf(now);
        const back = readSavedBook(step, makeId, rules, (sheet, name) => current.get(`${sheet}.${name}`)).sheets;
        const after = idsOf(back);
        expect(after.get('Stock.short')).not.toBe(old.get('Stock.short'));
        expect(after.get('Stock.onhand')).toBe(old.get('Stock.onhand'));
        expect(back[0]!.children[2]!.line).toMatchObject({ from: after.get('Stock.onhand'), to: after.get('Stock.short') });
        // An id named for two shapes is given to the first alone.
        const twice = readSavedBook(step, makeId, rules, () => 'same').sheets.flatMap((sheet) => sheet.children.map((card) => card.id));
        expect(twice.filter((id) => id === 'same')).toHaveLength(1);
        expect(new Set(twice).size).toBe(twice.length);
    });
});

describe('sheets', () => {
    it('reads a shape\'s formulas in the language it names, else its sheet\'s', () => {
        const home = newSheet([], makeId, true, 'Lua');
        const own = home.children[0]!;
        expect(scopeOf(own, home)).toBe(home);
        own.language = 'Ajisai';
        expect(scopeOf(own, home)).toBe(own);
        expect(engineShapes([home])[0]!.language).toBe('Ajisai');
        delete own.language;
        expect(engineShapes([home])[0]!.language).toBe('Lua');
        // Saved with the shape, read back with it.
        own.language = 'Ajisai';
        expect(readSavedBook(JSON.parse(JSON.stringify(saveBook([home], 0))), makeId).sheets[0]!.children[0]!.language).toBe('Ajisai');
    });

    it('keeps a shape inside another: saved nested from its corner, read back on the page, in its language', () => {
        const home = newSheet([], makeId, true, 'Lua');
        const form = home.children[0]!;
        form.name = 'form';
        Object.assign(form, { x: 80, y: 40, rows: 20, columns: 20 });
        form.language = 'Ajisai';
        const ok = newCard(home.children, makeId(), home.children);
        Object.assign(ok, { name: 'ok', x: 96, y: 56, parent: form.id });
        const deep = newCard(home.children, makeId(), home.children);
        Object.assign(deep, { name: 'deep', x: 104, y: 64, parent: ok.id, language: 'Lua' });
        // Put out of order, they are drawn each in front of the shape it is inside.
        home.children = treeOrder([deep, form, ok]);
        expect(home.children.map((card) => card.name)).toEqual(['form', 'ok', 'deep']);
        expect(scopeOf(ok, home)).toBe(form);
        expect(scopeOf(deep, home)).toBe(deep);
        expect(withDescendants([form], home.children)).toHaveLength(3);
        expect(enclosingRect(deep, home.children)).toMatchObject({ x: 96, y: 56 });
        const saved = JSON.parse(JSON.stringify(saveBook([home], 0)));
        const savedForm = saved.book.children[0].children[0];
        expect(savedForm.children[0]).toMatchObject({ name: 'ok', x: 16, y: 16 });
        expect(savedForm.children[0].children[0]).toMatchObject({ name: 'deep', x: 8, y: 8, language: 'Lua' });
        const back = readSavedBook(saved, makeId).sheets[0]!;
        const byName = new Map(back.children.map((card) => [card.name, card]));
        expect(byName.get('ok')).toMatchObject({ x: 96, y: 56, parent: byName.get('form')!.id });
        expect(byName.get('deep')).toMatchObject({ x: 104, y: 64, parent: byName.get('ok')!.id });
        expect(engineShapes([back]).find((shape) => shape.name === 'ok')!.language).toBe('Ajisai');
        // A loop of shapes each inside the other is broken.
        const loop = treeOrder([{ ...form, parent: ok.id }, { ...ok }]);
        expect(loop.filter((card) => card.parent === undefined)).toHaveLength(1);
    });

    it('rewrites each formula in its own shape\'s language when a shape is renamed', () => {
        const home = newSheet([], makeId, true);
        const price = home.children[0]!;
        price.name = 'price';
        const total = newCard(home.children, makeId(), home.children);
        total.name = 'total';
        total.language = 'Lua';
        total.cell = { kind: 'formula', text: 'price + 1' };
        home.children.push(total);
        const seen: (string | undefined)[] = [];
        const scoped: NameRules = {
            references: (text, scope) => { seen.push(scope?.language); return text.match(/[A-Za-z_]\w*/gu) ?? []; },
            rename: (text, replacements) => text.replace(/[A-Za-z_]\w*/gu, (word) => replacements.get(word.toUpperCase()) ?? word),
            reserved: (name, scope) => scope?.language === 'Lua' && name === 'end',
            isPlainText: () => false
        };
        expect(renameCard([home], price, 'cost', scoped)).toBe(true);
        expect(total.cell.text).toBe('cost + 1');
        expect(seen).toContain('Lua');
        // A name the shape's own language keeps cannot be its own.
        expect(renameCard([home], total, 'end', scoped)).toBe(false);
    });

    it('saves the workbook as one tree of shapes: each sheet a shape, its shapes its children', () => {
        const first = newSheet([], makeId, true);
        const second = newSheet([first], makeId, true, 'Lua');
        second.children[0]!.effects = [{ target: first.children[0]!.id, item: 'fill', when: 'x' }];
        const saved = saveBook([first, second], 1);
        expect(saved.format).toBe(2);
        expect(saved.shown).toEqual([second.name]);
        const [one, two] = saved.book.children;
        // A sheet is saved as any shape is, with nothing of its own but its children.
        expect(Object.keys(one!).sort()).toEqual(['align', 'cell', 'children', 'columns', 'corners', 'name', 'rows', 'style', 'x', 'y']);
        expect([one!.columns, one!.rows]).toEqual([138, 98]);
        expect(two!.language).toBe('Lua');
        expect(two!.children![0]!.effects).toEqual([{ target: `${first.name}.${first.children[0]!.name}`, item: 'fill', when: 'x' }]);
        const read = readSavedBook(JSON.parse(JSON.stringify(saved)), makeId);
        expect(read.active).toBe(1);
        expect(read.sheets.map((sheet) => [sheet.name, sheet.language, sheet.children.map((card) => card.name)]))
            .toEqual([[first.name, undefined, [first.children[0]!.name]], [second.name, 'Lua', [second.children[0]!.name]]]);
        expect(read.sheets[1]!.children[0]!.effects).toEqual([{ target: read.sheets[0]!.children[0]!.id, item: 'fill', when: 'x' }]);
        expect(saveBook(read.sheets, read.active)).toEqual(saved);
    });

    it('reads a workbook saved before sheets were shapes into the tree', () => {
        const old = { grid: 8, libraries: { Lua: 'x = 1' }, showNames: true, sheets: [{ name: 'A', orientation: 'portrait', language: 'Lua', cards: [{ name: 'p', x: 0, y: 0, cell: { kind: 'formula', text: '1' } }] }], active: 0 };
        const read = readSavedBook(old, makeId);
        expect([read.sheets[0]!.columns, read.sheets[0]!.rows, read.sheets[0]!.language]).toEqual([98, 138, 'Lua']);
        const today = saveBook(read.sheets, read.active, savedLibraries(old, 'Ajisai'));
        expect(today.book.libraries).toEqual({ Lua: 'x = 1' });
        expect(today.book.children[0]!.children!.map((card) => card.name)).toEqual(['p']);
    });

    it('names sheets apart, and each sheet\'s cards apart from one another (K-01)', () => {
        // A new sheet is named at random, never by where it stands; a draw a
        // sheet or shape already has, ignoring case, or the language's word, is drawn again.
        const first = newSheet([], makeId, true, undefined, draws('sheet', 'sheet', 'shape'));
        const second = newSheet([first], makeId, true, undefined, draws('sheet', 'shape', 'tabla', 'kumop', 'shape', 'polek'), (name) => name === 'tabla');
        expect([first.name, second.name]).toEqual(['sheet', 'kumop']);
        // A drawn name is apart from every sheet and shape of the workbook,
        // sheets and shapes alike, though a name given by hand may repeat on another sheet.
        expect(bookCards([first, second]).map((card) => card.name)).toEqual(['shape', 'polek']);
        first.name = 'Sheet1';
        second.name = 'Sheet2';
        first.children[0]!.name = 'shape1';
        second.children[0]!.name = 'shape1';
        // A name is its sheet's own: each sheet may have its shape1.
        expect(bookCards([first, second]).map((card) => card.name)).toEqual(['shape1', 'shape1']);
        // A card added to one sheet is named apart from that sheet's cards.
        const third = newCard(second.children, makeId(), second.children, [], draws('shapf'));
        expect(third.name).toBe('shapf');
        third.name = 'shape2';
        expect(nameProblem([first, second], second.children[0]!, 'shape1', rules, 'Test')).toBeNull();
        second.children.push(third);
        expect(nameProblem([first, second], third, 'SHAPE1', rules, 'Test')).toMatch(/another shape on Sheet2 has it as shape1/u);
        // A sheet's name is shaped as a shape's is, and shares its names.
        for (const name of ['Sheet1', 'Sales', 'Q1_2026']) expect(isSheetName(name)).toBe(true);
        for (const name of ['', ' a', 'Q1 2026', 'x'.repeat(41), 'a\nb', 'a.b', '売上', '1st']) expect(isSheetName(name)).toBe(false);
        expect(sheetNameFree([first, second], first, 'sheet2')).toBe(false);
        expect(sheetNameFree([first, second], first, 'Sheet1')).toBe(true);
        expect(sheetNameFree([first, second], first, 'SHAPE2')).toBe(false);
        expect(newCard(second.children, makeId(), second.children, ['qvkox'], draws('qvkox', 'mulic', 'zenta'), (name) => name === 'mulic').name).toBe('zenta');
    });

    it('reads a shape through its sheet, and renames both kinds of reference', () => {
        const first = newSheet([], makeId, true);
        const second = newSheet([first], makeId, true);
        first.name = 'Sheet1';
        second.name = 'Sheet2';
        const price = first.children[0]!;
        price.name = 'shape1';
        setCardText(price, '120');
        const total = second.children[0]!;
        total.name = 'shape1';
        setCardText(total, 'Sheet1.shape1 shape1');
        // A shape may not take a sheet's name; renamed, it is renamed through its sheet too.
        expect(renameCard([first, second], price, 'sheet2', rules)).toBe(false);
        expect(renameCard([first, second], price, 'price', rules)).toBe(true);
        // A name is its sheet's own: the bare shape1 on Sheet2 is Sheet2's shape1, left as it is.
        expect(total.cell?.text).toBe('Sheet1.price shape1');
        // A sheet may not take a shape's name or the language's; renamed, its references follow.
        expect(renameSheet([first, second], first, 'PRICE', rules)).toBe(false);
        expect(renameSheet([first, second], first, 'Mul', rules)).toBe(false);
        expect(renameSheet([first, second], first, 'Data', rules)).toBe(true);
        expect(total.cell?.text).toBe('Data.price shape1');
    });

    it('keeps each sheet\'s language and each language\'s shared code, reading a one-language save as every sheet\'s', () => {
        const first = newSheet([], makeId, true);
        const second = newSheet([first], makeId, true, 'Lua');
        const saved = JSON.parse(JSON.stringify(saveBook([first, second], 0, { Lua: 'x = 1', Ajisai: '  ' })));
        expect(saved.book.libraries).toEqual({ Lua: 'x = 1' });
        const read = readSavedBook(saved, makeId);
        expect(read.sheets.map((sheet) => sheet.language)).toEqual([undefined, 'Lua']);
        expect(savedLibraries(saved, 'Ajisai')).toEqual({ Lua: 'x = 1' });
        // Before each sheet had its own, one language and one shared code served the workbook.
        const old = { language: 'Lua', library: 'y = 2', sheets: [{ name: 'A', cards: [] }, { name: 'B', cards: [] }], active: 0 };
        expect(readSavedBook(old, makeId).sheets.map((sheet) => sheet.language)).toEqual(['Lua', 'Lua']);
        expect(savedLibraries(old, 'Ajisai')).toEqual({ Lua: 'y = 2' });
        expect(savedLibraries({ library: 'z' }, 'Ajisai')).toEqual({ Ajisai: 'z' });
    });

    it('saves a workbook and reads it back, and reads old saves as one sheet', () => {
        const first = newSheet([], makeId, true);
        const second = newSheet([first], makeId, true);
        second.name = 'Calc';
        setCardText(second.children[0]!, 'card1 2 MUL');
        const saved = saveBook([first, second], 1);
        const read = readSavedBook(JSON.parse(JSON.stringify(saved)), makeId);
        expect(read.active).toBe(1);
        expect(saveBook(read.sheets, read.active)).toEqual(saved);
        // Before sheets, a session saved a bare list of cards.
        const old = readSavedBook([{ name: 'calc', rows: 2, columns: 2, cell: null }], makeId);
        expect(old.sheets.map((sheet) => [sheet.name, sheet.children.map((card) => card.name)])).toEqual([['Sheet1', ['calc']]]);
        // A duplicate sheet name, or one a shape has, becomes a free one, and
        // a name saved with spaces keeps what it can; a card name its own
        // sheet already has is dropped, one another sheet has is kept.
        const messy = readSavedBook({
            sheets: [
                { name: 'A', cards: [{ name: 'x' }] },
                { name: 'a', cards: [{ name: 'y' }] },
                { name: 'B', cards: [{ name: 'X' }, { name: 'z' }] },
                { name: 'My data', cards: [] },
                { name: 'z', cards: [] }
            ],
            active: 7
        }, makeId);
        expect(messy.sheets.map((sheet) => [sheet.name, sheet.children.map((card) => card.name)]))
            .toEqual([['A', ['x']], [expect.stringMatching(/^[a-z]{5}$/u), ['y']], ['B', ['X', 'z']], ['My_data', []], [expect.stringMatching(/^[a-z]{5}$/u), []]]);
        expect(messy.sheets[1]!.name).not.toBe(messy.sheets[4]!.name);
        expect(messy.active).toBe(4);
        for (const value of [null, {}, 'x', { sheets: [] }]) {
            const fresh = readSavedBook(value, makeId);
            expect(fresh.sheets.map((sheet) => [sheet.name, sheet.children.length])).toEqual([[expect.stringMatching(/^[a-z]{5}$/u), 1]]);
        }
    });
});

describe('a shape\'s style', () => {
    it('starts as white paper with a hairline grey line and small monospaced text', () => {
        expect(newCard([], makeId()).style).toEqual(DEFAULT_STYLE);
        expect(cssColor('white')).toBe('oklch(1 0 0)');
        expect(cssColor('blue-2')).toBe('oklch(0.87 0.072 262.2)');
        expect(cssColor('none')).toBe('transparent');
        expect(cssColor('#12ab9f')).toBe('#12ab9f');
    });

    it('styles every chosen shape at once, answering whether any changed', () => {
        const a = newCard([], makeId());
        const b = newCard([a], makeId());
        expect(styleCards([a, b], 'fill', 'orange-1')).toBe(true);
        expect([a.style.fill, b.style.fill]).toEqual(['orange-1', 'orange-1']);
        expect(styleCards([a, b], 'fill', 'orange-1')).toBe(false);
        // Only the part named changes.
        expect({ ...a.style, fill: DEFAULT_STYLE.fill }).toEqual(DEFAULT_STYLE);
    });

    it('is saved with the shape and read back as untrusted, part by part', () => {
        const card = newCard([], makeId());
        styleCards([card], 'lineStyle', 'dashed');
        styleCards([card], 'textSize', 3);
        const read = readSavedCards(JSON.parse(JSON.stringify(saveCards([card]))), makeId);
        expect(read[0]!.style).toEqual(card.style);
        // A shape saved before shapes had a style takes the default's.
        expect(readSavedCards([{ name: 'old' }], makeId)[0]!.style).toEqual(DEFAULT_STYLE);
        expect(readStyle({ fill: 'none', line: 'purple', lineWidth: 7, lineStyle: 'dotted', textColor: 'none', textSize: 4, font: 'serif' }))
            .toEqual({ ...DEFAULT_STYLE, fill: 'none', lineStyle: 'dotted', textSize: 4, font: 'serif' });
        expect(readStyle({ fill: '#ABCDEF' }).fill).toBe(DEFAULT_STYLE.fill);
        expect(readStyle('x')).toEqual(DEFAULT_STYLE);
        // Digit grouping is off unless saved on.
        expect(readStyle({ grouping: true }).grouping).toBe(true);
        expect(readStyle({ grouping: 'yes' }).grouping).toBe(false);
    });

    it('draws dashes in proportion to the line\'s width', () => {
        expect(lineDashes('solid', 2)).toBeNull();
        expect(lineDashes('dashed', 2)).toBe('8 6');
        expect(lineDashes('dotted', 1)).toBe('1 2');
        expect(lineDashes('dash-dot', 1)).toBe('5 2 1 2');
    });
});

describe('the silver ratio on the grid', () => {
    it('gives the sides 8·√2ⁿ pixels in whole squares', () => {
        expect([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(silverSide)).toEqual([1, 1, 2, 3, 4, 6, 8, 11, 16, 23, 32]);
    });

    it('takes a size to the nearest square or 1 : √2 rectangle, lying the way it lies', () => {
        expect(silverSize(11, 8)).toEqual({ rows: 8, columns: 11 });
        expect(silverSize(8, 12)).toEqual({ rows: 11, columns: 8 });
        expect(silverSize(10, 11)).toEqual({ rows: 11, columns: 11 });
        expect(silverSize(30, 5)).toEqual({ rows: 23, columns: 32 });
        expect(silverSize(11, 8, 1)).toEqual({ rows: 11, columns: 16 });
    });
});

describe('a new shape made where it is wanted', () => {
    it('rests on the grid where it was asked for, a rectangle 64 by 88 pixels and any other outline round', () => {
        const rect = newCardAt([], makeId(), { x: 61, y: 30 }, 4, [], [], draws('qvkox'))!;
        expect([rect.x, rect.y, rect.columns, rect.rows, rect.corners]).toEqual([64, 32, 11, 8, 4]);
        const circle = newCardAt([rect], makeId(), { x: 200, y: 0 }, 1, [rect], [], draws('qvkox', 'bimol'))!;
        expect([rect.name, circle.columns, circle.rows, circle.corners, circle.name]).toEqual(['qvkox', 12, 12, 1, 'bimol']);
        const lens = newCardAt([rect, circle], makeId(), { x: 400, y: 0 }, 2)!;
        expect([lens.columns, lens.rows]).toEqual([7, 12]);
    });

    it('may be made over another shape, but not with an outline no shape has', () => {
        const rect = newCardAt([], makeId(), { x: 56, y: 32 }, 4)!;
        expect(newCardAt([rect], makeId(), { x: 70, y: 0 }, 6)).not.toBeNull();
        expect(newCardAt([rect], makeId(), { x: 56, y: 64 }, 4)).not.toBeNull();
        expect(newCardAt([], makeId(), { x: 0, y: 0 }, 13)).toBeNull();
    });
});

describe('a sheet\'s page', () => {
    it('is in the silver ratio, 138 squares by 98, standing wide or high, whole blocks of 8 squares with one to spare at each edge', () => {
        const wide = pageRect('landscape');
        const high = pageRect('portrait');
        expect([wide.width, wide.height]).toEqual([138 * SQUARE, 98 * SQUARE]);
        expect([high.width, high.height]).toEqual([98 * SQUARE, 138 * SQUARE]);
        expect(Math.abs(wide.width / wide.height / Math.SQRT2 - 1)).toBeLessThan(0.005);
        expect([(138 - 2) % 8, (98 - 2) % 8]).toEqual([0, 0]);
    });

    it('is saved with its sheet; a sheet saved without one stands as its shapes allow', () => {
        const book = readSavedBook({ sheets: [{ name: 'A', orientation: 'portrait', cards: [] }] }, makeId);
        expect(orientationOf(book.sheets[0]!)).toBe('portrait');
        // Today a sheet is saved as any shape is: a page standing high is higher than it is wide.
        const saved = saveBook(book.sheets, 0).book.children[0]!;
        expect([saved.columns, saved.rows]).toEqual([98, 138]);
        expect(orientationOf(readSavedBook(saveBook(book.sheets, 0), makeId).sheets[0]!)).toBe('portrait');
        // A shape low down fits only a page standing high.
        const tall = readSavedBook({ sheets: [{ name: 'B', cards: [{ name: 'low', x: 0, y: 120 * SQUARE }] }], grid: SQUARE }, makeId);
        expect(orientationOf(tall.sheets[0]!)).toBe('portrait');
        expect(orientationOf(readSavedBook({ sheets: [{ name: 'C', orientation: 'sideways', cards: [] }] }, makeId).sheets[0]!)).toBe('landscape');
        expect(orientationOf(newSheet([], makeId, true))).toBe('landscape');
    });

    it('holds a shape only wholly within it, and keeps an arrangement only if every shape stays on it', () => {
        const card = newCard([], makeId());
        card.x = 126 * SQUARE;
        expect(cardsFitPage([card], 'landscape')).toBe(true);
        expect(cardsFitPage([card], 'portrait')).toBe(false);
        expect(arrangeOnPage([card], () => { card.x += SQUARE; return true; }, placeRect('landscape'))).toBe('outside');
        expect(card.x).toBe(126 * SQUARE);
        // Nor in the page's inner trim: what is over whole blocks of 8 squares, shared out at its edges.
        card.x = 0;
        expect(cardsFitPage([card], 'landscape')).toBe(false);
        expect(placeRect('landscape')).toEqual({ x: 8, y: 8, width: 1088, height: 768 });
        expect(placeRect('portrait')).toEqual({ x: 8, y: 8, width: 768, height: 1088 });
        expect([pageTrim('landscape'), gridOffset('landscape'), gridOffset('portrait')]).toEqual([{ x: 8, y: 8 }, { x: 0, y: 0 }, { x: 0, y: 0 }]);
        // A grid off the edge by half a square snaps to its own lines.
        expect([snapToGrid(13, 4), snapToGrid(9, 4), snapToGrid(0, 4), snapToGrid(13)]).toEqual([12, 12, 4, 16]);
    });
});

describe('saying why a name is refused', () => {
    it('names the rule a name breaks, and where the name already is', () => {
        const first = newSheet([], makeId, true);
        const second = newSheet([first], makeId);
        first.name = 'Sheet1';
        second.name = 'Sheet2';
        const card = newCard(second.children, makeId(), bookCards([first, second]));
        second.children.push(card);
        const problem = (name: string): string | null => nameProblem([first, second], card, name, rules, 'Toy');
        expect(problem('price')).toBeNull();
        expect(problem('')).toBe('A name cannot be empty');
        expect(problem('x'.repeat(41))).toMatch(/is too long: a name has at most 40 characters$/u);
        expect(problem('価格')).toBe("'価格' cannot be a name: '価' is not a letter A–Z, a digit or _");
        expect(problem('1st')).toBe("'1st' cannot be a name: a name cannot start with a digit");
        expect(problem('mul')).toBe("'mul' cannot be a name: Toy already uses it");
        // Sheet1's shape1 is Sheet1's: this shape on Sheet2 may take it too (K-01), but not a name its own sheet has.
        expect(problem('SHAPE1')).toBeNull();
        second.children.push({ ...newCard(second.children, makeId()), name: 'price' });
        expect(problem('PRICE')).toBe("'PRICE' cannot be a name: another shape on Sheet2 has it as price (names ignore case)");
        expect(problem('Sheet2')).toBe("'Sheet2' cannot be a name: the sheet Sheet2 has it");
        expect(problem(card.name)).toBeNull();
    });
});

describe('a new sheet', () => {
    it('is an empty page, named five letters drawn at random', () => {
        const first = newSheet([], makeId, true, undefined, draws('ronka', 'ronka', 'tesup'));
        expect(first.children).toHaveLength(1);
        expect([first.name, first.children[0]!.name]).toEqual(['ronka', 'tesup']);
        const second = newSheet([first], makeId, false);
        expect(second.children).toEqual([]);
        expect(second.name).toMatch(/^[a-z]{5}$/u);
        // A shape's name is taken for a sheet too.
        expect(freshSheetName([first, second], draws('tesup', 'ronka', 'wadil'))).toBe('wadil');
    });
});

describe('duplicating shapes', () => {
    const at = (x: number, y: number, rows = 4, columns = 12, name?: string): Card => {
        const card = newCardAt([], makeId(), { x, y }, 4)!;
        resizeCard(card, rows, columns);
        if (name) card.name = name;
        return card;
    };
    const page = pageRect('landscape');

    it('puts a copy of one shape just below it, a square apart, with its contents, style and a fresh name', () => {
        const price = at(32, 32, 4, 12, 'price');
        setCardText(price, '120');
        price.style = { ...price.style, fill: 'blue-2' };
        const copies = duplicateCards([price], [price], makeId, page)!;
        expect(copies).toHaveLength(1);
        const [copy] = copies as [Card];
        expect(copy.id).not.toBe(price.id);
        expect(copy.name).toBe('price1');
        expect({ x: copy.x, y: copy.y }).toEqual({ x: 32, y: 32 + 5 * SQUARE });
        expect(copy.cell).toEqual(price.cell);
        expect(copy.style).toEqual(price.style);
        expect([copy.rows, copy.columns, copy.corners]).toEqual([price.rows, price.columns, price.corners]);
    });

    it('names a copy of shape3 shape4, skipping names its sheet, a sheet or the language takes', () => {
        const three = at(32, 32, 4, 12, 'shape3');
        const elsewhere = at(0, 0, 1, 1, 'shape1');
        const copies = duplicateCards([three], [three], makeId, page, [three, elsewhere], ['shape2'], (name) => name === 'shape4')!;
        expect(copies[0]!.name).toBe('shape5');
    });

    it('keeps the name of a shape pasted where nothing has it, as a cut shape pasted back, and puts it where it stood', () => {
        const price = at(32, 32, 4, 12, 'price');
        const other = at(0, 0, 1, 1, 'qty');
        const [copy] = duplicateCards([other], [price], makeId, page, [other])!;
        expect(copy!.name).toBe('price');
        expect({ x: copy!.x, y: copy!.y }).toEqual({ x: 32, y: 32 });
        // A name taken anywhere in the book, by a sheet, or by the language, is not kept.
        expect(duplicateCards([], [price], makeId, page, [at(0, 0, 1, 1, 'PRICE')])![0]!.name).toBe('price1');
        expect(duplicateCards([], [price], makeId, page, [], ['Price'])![0]!.name).toBe('price1');
        expect(duplicateCards([], [price], makeId, page, [], [], (name) => name === 'price')![0]!.name).toBe('price1');
    });

    it('adds one number to every numbered name of shapes copied together, the least that leaves each free', () => {
        const digit = (k: number): Card[] => ['a', 'b', 's', 'c'].map((stem, row) => at(32 + k * 13 * SQUARE, 32 + row * 5 * SQUARE, 4, 12, `${stem}${k}`));
        const one = digit(1);
        expect(duplicateCards(one, one, makeId, page)!.map((card) => card.name)).toEqual(['a2', 'b2', 's2', 'c2']);
        // A four-digit adder: c0 a1 b1 s1 c1 copied keep the carry in one less than the digit.
        const c0 = at(0, 0, 4, 12, 'c0');
        const adder = [c0, ...digit(1), ...digit(2), ...digit(3), ...digit(4)];
        const chosen = [c0, ...one];
        expect(duplicateCards(adder, chosen, makeId, page)!.map((card) => card.name).sort()).toEqual(['a6', 'b6', 'c5', 'c6', 's6']);
        // Only the copies' sheet is looked at: a2 to a4 on another sheet leave a2 free.
        const a1 = at(0, 0, 4, 12, 'a1');
        expect(duplicateCards([a1], [a1], makeId, page, [a1])![0]!.name).toBe('a2');
        // An unnumbered shape copied with them is named as one alone is.
        const x = at(0, 300, 4, 12, 'x');
        expect(duplicateCards([...one, x], [...one.slice(0, 2), x], makeId, page)!.map((card) => card.name)).toEqual(['a2', 'b2', 'x1']);
    });

    it('keeps the layout of several shapes, never lies over a shape, and names each copy apart', () => {
        const a = at(32, 32, 4, 12, 'a');
        const b = at(32 + 12 * SQUARE, 32, 4, 12, 'b');
        const below = at(32, 32 + 5 * SQUARE, 4, 12, 'c');
        const cards = [a, b, below];
        const copies = duplicateCards(cards, [a, b], makeId, page)!;
        expect(copies.map((card) => card.name)).toEqual(['a1', 'b1']);
        expect(copies[1]!.x - copies[0]!.x).toBe(b.x - a.x);
        expect(copies[1]!.y - copies[0]!.y).toBe(b.y - a.y);
        expect(cardsOverlap([...cards, ...copies])).toBe(false);
        expect(cardsFitPage([...cards, ...copies], 'landscape')).toBe(true);
    });

    it('keeps formulas as written, so a copy reads what its original read', () => {
        const total = at(32, 32, 4, 12, 'total');
        setCardText(total, 'price qty MUL');
        const [copy] = duplicateCards([total], [total], makeId, page)!;
        expect(copy!.cell).toEqual({ kind: 'formula', text: 'price qty MUL' });
    });

    it('points copies made together at each other, given the rules, and leaves other references as written', () => {
        const a = at(0, 0, 4, 12, 'a1');
        const b = at(0, 104, 4, 12, 'b1');
        const sum = at(0, 208, 4, 12, 's1');
        const k = at(48, 0, 4, 12, 'k');
        setCardText(a, '1');
        setCardText(b, '2');
        setCardText(sum, 'a1 Sheet1.b1 ADD k ADD');
        sum.showWhen = 's1 k ADD';
        sum.next = 'b1';
        sum.still = [b.id, k.id];
        sum.effects = [{ target: a.id, item: 'fill', when: 'k' }, { target: k.id, item: 'fill', when: 'a1' }] as unknown as Card['effects'];
        const dest: Sheet = makeSheet('sheet', 'Sheet1', 'landscape', [a, b, sum, k]);
        const copies = duplicateCards(dest.children, [a, b, sum], makeId, page, dest.children, [], () => false, { rules, from: 'Sheet1', dest })!;
        expect(copies.map((copy) => copy.name)).toEqual(['a2', 'b2', 's2']);
        const copy = copies[2]!;
        expect(copy.cell?.text).toBe('a2 b2 ADD k ADD');
        expect(copy.showWhen).toBe('s2 k ADD');
        expect(copy.next).toBe('b2');
        // An input read only for its value is the copy's, when it was copied too.
        expect(copy.still).toEqual([copies[1]!.id, k.id]);
        expect(copy.effects?.map((effect) => effect.target)).toEqual([copies[0]!.id, k.id]);
        expect(copy.effects?.[1]?.when).toBe('a2');
        // The originals are as they were.
        expect(sum.cell?.text).toBe('a1 Sheet1.b1 ADD k ADD');
        // Pasted from another sheet, a reference through that sheet names the copy too.
        const there: Sheet = makeSheet('sheet2', 'Sheet2', 'landscape', []);
        const pasted = duplicateCards([], [a, b, sum], makeId, page, [...dest.children], [], () => false, { rules, from: 'Sheet1', dest: there })!;
        expect(pasted[2]!.cell?.text).toBe('a2 b2 ADD k ADD');
        // Where the names are free there, the copies keep them, and still read each other there.
        const kept = duplicateCards([], [a, b, sum], makeId, page, [], [], () => false, { rules, from: 'Sheet1', dest: there })!;
        expect(kept.map((copy) => copy.name)).toEqual(['a1', 'b1', 's1']);
        expect(kept[2]!.cell?.text).toBe('a1 b1 ADD k ADD');
    });

    it('answers null only when the copies cannot move on the page', () => {
        const big = at(0, 0, 98, 138);
        expect(duplicateCards([big], [big], makeId, page)).toBeNull();
    });

    it('lays the copies over what is there, a square off, when the page has no free place', () => {
        const most = at(0, 0, 98, 137);
        const [copy] = duplicateCards([most], [most], makeId, page)!;
        expect({ x: copy!.x, y: copy!.y }).toEqual({ x: SQUARE, y: 0 });
    });

    it('touches a shape only when no roomier place is left', () => {
        const half = at(0, 0, 98, 69);
        const [copy] = duplicateCards([half], [half], makeId, page)!;
        expect({ x: copy!.x, y: copy!.y }).toEqual({ x: 69 * SQUARE, y: 0 });
    });
});

describe('inputs: checkboxes and dropdowns', () => {
    const three: GuestValue = { t: 'num', n: '3', d: '1', own: 'ajisai:3', exact: '3' };
    const write = (value: GuestValue): string => formulaOf(value, AJISAI_NOTATION, (each) => showValue(each));

    it('makes a value an input and back, keeping what it holds', () => {
        const tick = blank();
        const pick = blank([tick]);
        setCardText(tick, 'TRUE');
        setCardText(pick, "'tea'");
        const now = new Map<Card, GuestValue>([[tick, { t: 'bool', v: true }], [pick, { t: 'str', v: 'tea', own: 'x' }]]);
        expect(setInputKind([tick], 'checkbox', (card) => now.get(card), write)).toBe(true);
        expect(tick.cell).toEqual({ kind: 'checkbox', text: '', checked: true });
        expect(setInputKind([pick], 'dropdown', (card) => now.get(card), write)).toBe(true);
        expect(pick.cell).toEqual({ kind: 'dropdown', text: '', choice: { t: 'str', v: 'tea' } });
        expect(inputKind(pick)).toBe('dropdown');
        // Already that kind: nothing changes.
        expect(setInputKind([pick], 'dropdown', () => undefined, write)).toBe(false);
        // Back to values: each holds its value as a formula.
        setInputKind([tick, pick], 'value', (card) => (card === tick ? { t: 'bool', v: true } : { t: 'str', v: 'tea' }), write);
        expect([tick.cell, pick.cell]).toEqual([{ kind: 'formula', text: 'TRUE' }, { kind: 'formula', text: "'tea'" }]);
        // A value that is not TRUE makes an unticked box; NIL, a dropdown with nothing chosen.
        setInputKind([tick], 'checkbox', () => three, write);
        expect(tick.cell?.checked).toBe(false);
        setInputKind([pick], 'dropdown', () => ({ t: 'nil' }), write);
        expect(pick.cell?.choice).toBeNull();
        setInputKind([pick], 'value', () => ({ t: 'nil' }), write);
        expect(pick.cell).toBeNull();
    });

    it('makes a shape Text, its characters kept whatever was typed, saved, read back and made a value again (R4)', () => {
        const postcode = blank();
        const bank = blank([postcode]);
        const ticked = blank([postcode, bank]);
        setCardText(postcode, '100-0001');
        setCardText(bank, 'みずほ銀行 本店 (普) 1234567', 'text');
        setCardText(ticked, 'TRUE');
        setInputKind([ticked], 'checkbox', () => ({ t: 'bool', v: true }), write);
        expect(setInputKind([postcode, bank, ticked], 'text', () => ({ t: 'num', n: '99', d: '1' }), write)).toBe(true);
        // The formula's own text, not what it worked out to; an input's value as written.
        expect([postcode.cell, bank.cell, ticked.cell]).toEqual([
            { kind: 'string', text: '100-0001' }, { kind: 'string', text: 'みずほ銀行 本店 (普) 1234567' }, { kind: 'string', text: '99' }
        ]);
        expect(inputKind(postcode)).toBe('text');
        // Saved and read back, an empty Text shape staying one.
        ticked.cell = { kind: 'string', text: '' };
        const back = readSavedCards(saveCards([postcode, bank, ticked]), makeId);
        expect(back.map((card) => card.cell)).toEqual([postcode.cell, bank.cell, { kind: 'string', text: '' }]);
        expect(engineShapes(oneSheet(...back)).map((shape) => shape.cell?.kind)).toEqual(['string', 'string', 'string']);
        // Made a value again: a String written as a formula.
        setInputKind([postcode], 'value', () => undefined, write);
        expect(postcode.cell).toEqual({ kind: 'formula', text: "'100-0001'" });
    });

    it('keeps a value without any guest\'s own form, and tells values alike however kept', () => {
        expect(plainValue({ t: 'list', items: [three] })).toEqual({ t: 'list', items: [{ t: 'num', n: '3', d: '1', exact: '3' }] });
        expect(sameValue(three, { t: 'num', n: '3', d: '1' })).toBe(true);
        expect(sameValue(three, { t: 'num', n: '3', d: '2' })).toBe(false);
        expect(write({ t: 'num', n: '1', d: '3', exact: '1/3' })).toBe('1/3');
    });

    it('saves inputs and reads them back, an ill-formed choice as none', () => {
        const tick = blank();
        const pick = blank([tick]);
        tick.name = 'done';
        pick.name = 'size';
        tick.cell = { kind: 'checkbox', text: '', checked: true };
        pick.cell = { kind: 'dropdown', text: "[ 'S' 'M' ] price", choice: { t: 'list', items: [{ t: 'str', v: 'S' }, { t: 'record', entries: [[{ t: 'str', v: 'k' }, { t: 'nil' }]] }] } };
        const saved = saveCards([tick, pick]);
        const read = readSavedCards(JSON.parse(JSON.stringify(saved)), makeId);
        expect(saveCards(read)).toEqual(saved);
        expect(readSavedCards([{ name: 'a', cell: { kind: 'dropdown', text: 'x', choice: { t: 'num', n: '1.5', d: '1' } } }], makeId)[0]!.cell)
            .toEqual({ kind: 'dropdown', text: 'x', choice: null });
        expect(readSavedValue({ t: 'list', items: [{ t: 'bool', v: 'yes' }] })).toBeNull();
        // A dropdown's options are renamed as a formula's are, and worked out as its extra formula.
        renameCard(oneSheet(tick, pick), tick, 'finished', rules);
        const pickShape = engineShapes([makeSheet('s', 'Sheet1', 'landscape', [tick, pick])])[1]!;
        expect(pickShape.extras).toEqual([['options', "[ 'S' 'M' ] price"]]);
    });
});

describe('conditional style', () => {
    it('applies the first rule whose formula gave TRUE, never one that gave FALSE, NIL or an error', () => {
        const card = blank();
        card.rules = [
            { when: 'a', fill: 'red-1', textColor: 'red-4' },
            { when: 'b', fill: 'green-1', textColor: 'green-4' },
            { when: 'c', fill: 'blue-4', textColor: 'white' }
        ];
        const results = (...values: ({ value: GuestValue } | { error: string })[]) =>
            new Map(values.map((value, index) => [ruleExtra(index), value]));
        const T = { value: { t: 'bool', v: true } as GuestValue };
        const F = { value: { t: 'bool', v: false } as GuestValue };
        const NIL = { value: { t: 'nil' } as GuestValue };
        expect(activeRule(card, results(F, T, T))?.fill).toBe('green-1');
        expect(activeRule(card, results(NIL, { error: 'x' }, T))?.fill).toBe('blue-4');
        expect(activeRule(card, results(F, NIL, { value: { t: 'num', n: '1', d: '1' } }))).toBeNull();
        expect(activeRule(card, undefined)).toBeNull();
    });

    it('saves rules, renames their references, and hands their formulas to the engine', () => {
        const price = blank();
        const stock = blank([price]);
        price.name = 'price';
        stock.name = 'stock';
        price.rules = [{ when: 'price 1000 GT', fill: 'red-1', textColor: 'red-4' }, { when: '', fill: 'grey-1', textColor: 'grey-4' }];
        const saved = saveCards([price, stock]);
        expect(saved[1]).not.toHaveProperty('rules');
        const read = readSavedCards(JSON.parse(JSON.stringify(saved)), makeId);
        expect(saveCards(read)).toEqual(saved);
        expect(readSavedCards([{ name: 'a', rules: [{ when: 'x', fill: 'pink', textColor: 'red-4' }, { when: 'y', fill: 'red-1', textColor: 'red-4' }, 3] }], makeId)[0]!.rules)
            .toEqual([{ when: 'y', fill: 'red-1', textColor: 'red-4' }]);
        renameCard(oneSheet(price, stock), price, 'cost', rules);
        expect(price.rules[0]!.when).toBe('cost 1000 GT');
        // A rule with no formula yet is not worked out.
        expect(engineShapes([makeSheet('s', 'Sheet1', 'landscape', [price, stock])])[0]!.extras).toEqual([['rule0', 'cost 1000 GT']]);
    });
});

describe('validation', () => {
    it('finds a value wrong only when its formula gives FALSE, and a formula wrong when it fails or gives neither', () => {
        const card = blank();
        card.name = 'qty';
        const verdict = (value: { value: GuestValue } | { error: string }) => checkVerdict(card, new Map([[CHECK_EXTRA, value]]));
        expect(verdict({ value: { t: 'bool', v: false } })).toBeNull();
        card.check = { when: 'qty 0 GT', message: '', refuse: false };
        expect(verdict({ value: { t: 'bool', v: true } })).toBeNull();
        expect(verdict({ value: { t: 'nil' } })).toBeNull();
        expect(verdict({ value: { t: 'bool', v: false } })).toEqual({ broken: true, message: 'The value does not meet qty 0 GT' });
        card.check = { ...card.check, message: 'A number above 0' };
        expect(verdict({ value: { t: 'bool', v: false } })?.message).toBe('A number above 0');
        expect(verdict({ error: 'Unknown word' })).toEqual({ broken: false, message: 'The validation formula has an error: Unknown word' });
        expect(verdict({ value: { t: 'num', n: '1', d: '1' } })?.broken).toBe(false);
    });

    it('saves a validation, renames its references and hands its formula to the engine', () => {
        const card = blank();
        card.name = 'qty';
        card.check = { when: 'qty 0 GT', message: 'above 0', refuse: true };
        const saved = saveCards([card]);
        expect(saveCards(readSavedCards(JSON.parse(JSON.stringify(saved)), makeId))).toEqual(saved);
        expect(readSavedCards([{ name: 'a', check: { when: 'x', refuse: 'yes' } }], makeId)[0]!.check).toEqual({ when: 'x', message: '', refuse: false });
        renameCard(oneSheet(card), card, 'count', rules);
        expect(card.check.when).toBe('count 0 GT');
        expect(engineShapes([makeSheet('s', 'Sheet1', 'landscape', [card])])[0]!.extras).toEqual([[CHECK_EXTRA, 'count 0 GT']]);
    });
});

describe('show when', () => {
    it('shows a shape only while its formula gives TRUE, and when it fails', () => {
        const card = blank();
        const shown = (value: { value: GuestValue } | { error: string }) => isShown(card, new Map([[SHOW_EXTRA, value]]));
        expect(shown({ value: { t: 'bool', v: false } })).toBe(true);
        card.showWhen = 'done';
        expect(shown({ value: { t: 'bool', v: true } })).toBe(true);
        expect(shown({ value: { t: 'bool', v: false } })).toBe(false);
        expect(shown({ value: { t: 'nil' } })).toBe(false);
        expect(shown({ value: { t: 'num', n: '1', d: '1' } })).toBe(false);
        expect(shown({ error: 'Unknown word' })).toBe(true);
        expect(isShown(card, undefined)).toBe(true);
    });

    it('saves Show when, renames its references and hands its formula to the engine', () => {
        const card = blank();
        card.showWhen = 'done';
        const saved = saveCards([card]);
        expect(saveCards(readSavedCards(JSON.parse(JSON.stringify(saved)), makeId))).toEqual(saved);
        expect(readSavedCards([{ name: 'a', showWhen: '  ' }], makeId)[0]!.showWhen).toBeUndefined();
        const done = blank();
        done.name = 'done';
        renameCard(oneSheet(card, done), done, 'finished', rules);
        expect(card.showWhen).toBe('finished');
        expect(engineShapes([makeSheet('s', 'Sheet1', 'landscape', [card])])[0]!.extras).toEqual([[SHOW_EXTRA, 'finished']]);
    });
});

describe('boards', () => {
    const num = (n: number): GuestValue => ({ t: 'num', n: String(n), d: '1' });
    const list = (...items: GuestValue[]): GuestValue => ({ t: 'list', items });
    const str = (v: string): GuestValue => ({ t: 'str', v });
    const show = (value: GuestValue): string => showValue(value, { notation: AJISAI_NOTATION });

    it('draws a List of rows as squares: 1 to 9 and colour names fill, 0, FALSE and NIL leave empty, the rest is written', () => {
        const grid = boardGrid(list(list(num(0), num(1), num(9)), list(str('red'), str('♔')), list({ t: 'bool', v: false }, { t: 'nil' }, num(12))), show);
        expect(grid?.rows).toBe(3);
        expect(grid?.columns).toBe(3);
        expect(grid?.squares[0]).toEqual([{ fill: null, text: '' }, { fill: BOARD_COLOURS[0], text: '' }, { fill: 'grey-4', text: '' }]);
        expect(grid?.squares[1]).toEqual([{ fill: 'red-3', text: '' }, { fill: null, text: '♔' }, { fill: null, text: '' }]);
        expect(grid?.squares[2]![2]).toEqual({ fill: null, text: '12' });
        expect(boardGrid(list(num(1), num(2)), show)?.rows).toBe(1);
        expect(boardGrid(num(1), show)).toBeNull();
        expect(boardGrid(list(), show)).toBeNull();
    });

    it('makes a shape a board whose picture is its formula, and back, keeping the formula', () => {
        const card = blank();
        card.cell = { kind: 'formula', text: '[ 1 2 ]' };
        expect(setInputKind([card], 'checkered', () => undefined, () => '')).toBe(true);
        expect(inputKind(card)).toBe('checkered');
        expect(card.cell).toEqual({ kind: 'board', text: '[ 1 2 ]', pick: null, checkered: true });
        expect(engineShapes([makeSheet('s', 'Sheet1', 'landscape', [card])])[0]!.extras).toEqual([[PICTURE_EXTRA, '[ 1 2 ]']]);
        card.cell = { ...card.cell, pick: { t: 'list', items: [num(1), num(2)] } };
        const saved = saveCards([card]);
        expect(saveCards(readSavedCards(JSON.parse(JSON.stringify(saved)), makeId))).toEqual(saved);
        setInputKind([card], 'board', () => undefined, () => '');
        expect(card.cell).toMatchObject({ kind: 'board', checkered: false, pick: { t: 'list' } });
        setInputKind([card], 'value', () => undefined, () => '');
        expect(card.cell).toEqual({ kind: 'formula', text: '[ 1 2 ]' });
        card.cell = { kind: 'checkbox', text: '', checked: true };
        setInputKind([card], 'board', () => ({ t: 'bool', v: true }), () => 'TRUE');
        expect(card.cell).toEqual({ kind: 'board', text: 'TRUE', pick: null, checkered: false });
    });
});

describe('board squares with a fill and a text', () => {
    it('reads a Record as a square\'s fill, text and text colour', () => {
        const key = (v: string): GuestValue => ({ t: 'str', v });
        const record = (...entries: [string, GuestValue][]): GuestValue => ({ t: 'record', entries: entries.map(([k, v]) => [key(k), v] as const) });
        const show = (value: GuestValue): string => showValue(value, { notation: AJISAI_NOTATION });
        const grid = boardGrid({ t: 'list', items: [record(['text', key('♙')], ['fill', key('yellow')]), record(['fill', { t: 'num', n: '2', d: '1' }], ['color', key('white')]), record(['size', key('x')])] }, show);
        expect(grid?.squares[0]).toEqual([
            { fill: 'orange-2', text: '♙' },
            { fill: BOARD_COLOURS[1], text: '', color: 'white' },
            { fill: null, text: show(record(['size', key('x')])) }
        ]);
    });
});

describe('buttons', () => {
    it('makes a shape a button labelled with its text, counting presses, saved', () => {
        const card = blank();
        card.name = 'reset';
        card.cell = { kind: 'text', text: 'New game' };
        setInputKind([card], 'button', () => undefined, () => '');
        expect(card.cell).toEqual({ kind: 'button', text: 'New game', presses: 0 });
        card.cell = { ...card.cell, presses: 3 };
        const saved = saveCards([card]);
        expect(saveCards(readSavedCards(JSON.parse(JSON.stringify(saved)), makeId))).toEqual(saved);
        expect(readSavedCards([{ name: 'b', cell: { kind: 'button', text: 'Go', presses: -1 } }], makeId)[0]!.cell).toEqual({ kind: 'button', text: 'Go', presses: 0 });
    });

    it('leaves an unlabelled button\'s label empty, so typing in its formula bar is not added to its name (K-06)', () => {
        const card = blank();
        card.name = 'ChessReset';
        setInputKind([card], 'button', () => undefined, () => '');
        expect(card.cell).toEqual({ kind: 'button', text: '', presses: 0 });
    });
});

describe('sliders and knobs', () => {
    it('makes a value a slider at its whole number, a knob keeping its range and notch, saved and read back', () => {
        const card = blank();
        card.cell = { kind: 'formula', text: '42' };
        setInputKind([card], 'slider', () => ({ t: 'num', n: '42', d: '1' }), () => '');
        expect(card.cell).toEqual({ kind: 'slider', text: '', notch: 42 });
        card.cell = { ...card.cell, text: '[ 0 1 1/100 ]', notch: 7 };
        setInputKind([card], 'knob', () => undefined, () => '');
        expect(card.cell).toEqual({ kind: 'knob', text: '[ 0 1 1/100 ]', notch: 7 });
        expect(inputKind(card)).toBe('knob');
        expect(movesStates(card)).toBe(true);
        const saved = saveCards([card]);
        expect(saveCards(readSavedCards(JSON.parse(JSON.stringify(saved)), makeId))).toEqual(saved);
        expect(readSavedCards([{ name: 'k', cell: { kind: 'slider', text: '', notch: -2 } }], makeId)[0]!.cell).toEqual({ kind: 'slider', text: '', notch: 0 });
    });

    it('works its range out beside its value, and gives a value back as a formula when made a value again', () => {
        const card = blank();
        card.name = 'vol';
        card.cell = { kind: 'slider', text: '[ 0 10 ]', notch: 3 };
        expect(engineShapes(oneSheet(card))[0]!.extras).toEqual([[RANGE_EXTRA, '[ 0 10 ]']]);
        setInputKind([card], 'value', () => ({ t: 'num', n: '3', d: '1' }), () => '3');
        expect(card.cell).toEqual({ kind: 'formula', text: '3' });
    });
});

describe('XY pads', () => {
    it('makes a shape an XY pad at its least values, saved without whether it is pressed', () => {
        const card = blank();
        setInputKind([card], 'pad', () => undefined, () => '');
        expect(card.cell).toEqual({ kind: 'pad', text: '', notch: 0, notchY: 0 });
        expect(movesStates(card)).toBe(true);
        card.cell = { ...card.cell!, text: '[ 0 1 0.01 ]', notch: 4, notchY: 9, touching: true };
        const read = readSavedCards(JSON.parse(JSON.stringify(saveCards([card]))), makeId)[0]!;
        expect(read.cell).toEqual({ kind: 'pad', text: '[ 0 1 0.01 ]', notch: 4, notchY: 9 });
    });
});

describe('background images', () => {
    const src = 'data:image/png;base64,iVBORw0KGgo=';

    it('keeps a picture\'s data URL with its fit, saved and read back, and refuses anything else', () => {
        const card = blank();
        card.image = { src, fit: 'fill', width: 40, height: 20 };
        const saved = saveCards([card]);
        expect(saveCards(readSavedCards(JSON.parse(JSON.stringify(saved)), makeId))).toEqual(saved);
        expect(readImage({ src, fit: 'odd', width: 0 })).toEqual({ src, fit: 'stretch', width: 1, height: 1 });
        expect(readImage({ src: 'https://example.com/a.png', fit: 'fit' })).toBeUndefined();
        expect(readImage({ src: 'data:image/svg+xml;base64,PHN2Zz4=', fit: 'fit' })).toBeUndefined();
        expect(readImage({ src: 'data:image/jpeg;base64,/9j/', fit: 'fit' })).toBeUndefined();
    });

    it('sizes a new shape for a picture in its proportions, at most 192 pixels on its longer side', () => {
        expect(imageCardSize(1600, 800)).toEqual({ columns: 24, rows: 12 });
        expect(imageCardSize(40, 80)).toEqual({ columns: 5, rows: 10 });
        expect(imageCardSize(2, 2)).toEqual({ columns: 1, rows: 1 });
    });
});

describe('states', () => {
    it('makes a shape a state from its formula, with a Next formula saved, renamed and handed to the engine', () => {
        const card = blank();
        card.name = 'count';
        card.cell = { kind: 'formula', text: '0' };
        setInputKind([card], 'state', () => undefined, () => '');
        expect(inputKind(card)).toBe('state');
        expect(card.cell).toEqual({ kind: 'state', text: '0' });
        card.next = 'count 1 ADD';
        card.cell = { ...card.cell, held: { t: 'num', n: '3', d: '1' } };
        const saved = saveCards([card]);
        expect(saveCards(readSavedCards(JSON.parse(JSON.stringify(saved)), makeId))).toEqual(saved);
        renameCard(oneSheet(card), card, 'tally', rules);
        expect(card.next).toBe('tally 1 ADD');
        expect(engineShapes([makeSheet('s', 'Sheet1', 'landscape', [card])])[0]!.extras).toEqual([[NEXT_EXTRA, 'tally 1 ADD']]);
        setInputKind([card], 'value', () => undefined, () => '');
        expect(card.next).toBeUndefined();
        expect(card.cell).toEqual({ kind: 'formula', text: '0' });
    });
});

describe('rule sounds', () => {
    const T: GuestValue = { t: 'bool', v: true };
    const F: GuestValue = { t: 'bool', v: false };
    const extras = (card: Card, ...values: GuestValue[]) =>
        new Map([[card.id, new Map(values.map((value, index) => [ruleExtra(index), { value }]))]]);

    it('rings each sound once when a rule turns TRUE, never on the first working out or while it stays TRUE', () => {
        const card = blank();
        card.rules = [
            { when: 'a', fill: 'red-1', textColor: 'red-4', sound: 'alarm' },
            { when: 'b', fill: 'red-1', textColor: 'red-4', sound: 'alarm' },
            { when: 'c', fill: 'blue-1', textColor: 'blue-4', sound: 'notice' },
            { when: 'd', fill: 'blue-1', textColor: 'blue-4' }
        ];
        const first = risingSounds([card], extras(card, T, F, F, T), null);
        expect(first.sounds).toEqual([]);
        const second = risingSounds([card], extras(card, T, T, T, T), first.truth);
        expect(second.sounds).toEqual(['notice', 'alarm']);
        expect(risingSounds([card], extras(card, T, T, T, T), second.truth).sounds).toEqual([]);
        // NIL, an error or FALSE is not TRUE: back to TRUE rings again.
        const off = risingSounds([card], new Map([[card.id, new Map<string, { value?: GuestValue; error?: string }>([
            [ruleExtra(0), { value: T }], [ruleExtra(1), { value: T }], [ruleExtra(2), { error: 'x' }]
        ])]]), second.truth);
        expect(off.sounds).toEqual([]);
        expect(risingSounds([card], extras(card, T, T, T), off.truth).sounds).toEqual(['notice']);
    });

    it('saves a rule\'s sound and drops one it does not know', () => {
        const card = blank();
        card.name = 'a';
        card.rules = [{ when: 'x', fill: 'red-1', textColor: 'red-4', sound: 'done' }];
        const saved = saveCards([card]);
        expect(saveCards(readSavedCards(JSON.parse(JSON.stringify(saved)), makeId))).toEqual(saved);
        expect(readSavedCards([{ name: 'b', rules: [{ when: 'x', fill: 'red-1', textColor: 'red-4', sound: 'siren' }] }], makeId)[0]!.rules)
            .toEqual([{ when: 'x', fill: 'red-1', textColor: 'red-4' }]);
    });
});

describe('clocks and keys', () => {
    const num = (n: number, d = 1): GuestValue => ({ t: 'num', n: String(n), d: String(d) });
    const str = (v: string): GuestValue => ({ t: 'str', v });

    it('reads how fast a clock ticks from its formula', () => {
        expect(clockRate('', undefined)).toEqual({ rate: DEFAULT_RATE });
        expect(clockRate('30', { value: num(30) })).toEqual({ rate: 30 });
        expect(clockRate('1 2 DIV', { value: num(1, 2) })).toEqual({ rate: 0.5 });
        expect(clockRate('x', { value: { t: 'float', v: 12.5 } })).toEqual({ rate: 12.5 });
        expect(clockRate('0', { value: num(0) })).toHaveProperty('problem');
        expect(clockRate('1000', { value: num(1000) })).toHaveProperty('problem');
        expect(clockRate("'a'", { value: str('a') })).toHaveProperty('problem');
        expect(clockRate('x', { error: 'Unknown word: x' })).toEqual({ problem: 'Its formula has an error: Unknown word: x' });
    });

    it('gives the ticks due, at most two at once, dropping the rest', () => {
        expect(dueTicks(0, 60, 0)).toEqual({ give: 0, drop: 0 });
        expect(dueTicks(1000 / 60 + 0.1, 60, 0)).toEqual({ give: 1, drop: 0 });
        expect(dueTicks(1000, 60, 58)).toEqual({ give: 2, drop: 0 });
        expect(dueTicks(1000, 60, 50)).toEqual({ give: 2, drop: 8 });
        expect(dueTicks(500, 60, 40)).toEqual({ give: 0, drop: 0 });
    });

    it('reads the keys a keys shape takes, never Escape', () => {
        expect(acceptedKeys('', undefined)).toEqual({ keys: DEFAULT_KEYS });
        expect(acceptedKeys('x', { value: { t: 'list', items: [str('KeyZ'), str('Escape'), str('Space')] } })).toEqual({ keys: ['KeyZ', 'Space'] });
        expect(acceptedKeys('x', { value: { t: 'list', items: [num(1)] } })).toHaveProperty('problem');
        expect(acceptedKeys('x', { value: str('KeyZ') })).toHaveProperty('problem');
    });

    it('makes clocks and keys shapes, saving neither ticks nor keys held', () => {
        const clock = blank();
        const keys = blank([clock]);
        setInputKind([clock], 'clock', () => undefined, () => '');
        setInputKind([keys], 'keys', () => undefined, () => '');
        expect(clock.cell).toEqual({ kind: 'clock', text: '', ticks: 0 });
        expect(keys.cell).toEqual({ kind: 'keys', text: '', keysHeld: [], keysPressed: [] });
        clock.cell = { kind: 'clock', text: '30', ticks: 99 };
        keys.cell = { kind: 'keys', text: '', keysHeld: ['ArrowLeft'], keysPressed: ['ArrowLeft'] };
        const saved = saveBook(oneSheet(clock, keys), 0);
        expect(saved.book.children[0]!.children!.map((card) => card.cell)).toEqual([{ kind: 'clock', text: '30' }, { kind: 'keys', text: '' }]);
        const back = readSavedBook(JSON.parse(JSON.stringify(saved)), makeId).sheets[0]!.children;
        expect(back.map((card) => card.cell)).toEqual([{ kind: 'clock', text: '30', ticks: 0 }, { kind: 'keys', text: '', keysHeld: [], keysPressed: [] }]);
        expect(engineShapes(oneSheet(clock)).find((shape) => shape.id === clock.id)?.extras).toEqual([['rate', '30']]);
    });

    it('makes serial port shapes, saving how fast they talk and the port they were open on, never the connection', () => {
        const port = blank();
        setInputKind([port], 'serial', () => undefined, () => '');
        expect(port.cell).toEqual({ kind: 'serial', text: '' });
        port.cell = { kind: 'serial', text: '115200', serialOpen: true, serialLine: 'T=21', serialCount: 4, serialPort: { vendor: 0x2341, product: 0x43 } };
        const saved = saveBook(oneSheet(port), 0);
        expect(saved.book.children[0]!.children![0]!.cell).toEqual({ kind: 'serial', text: '115200', serialPort: { vendor: 0x2341, product: 0x43 } });
        const back = readSavedBook(JSON.parse(JSON.stringify(saved)), makeId).sheets[0]!.children[0]!;
        expect(back.cell).toEqual({ kind: 'serial', text: '115200', serialPort: { vendor: 0x2341, product: 0x43 } });
        expect(inputKind(back)).toBe('serial');
        expect(movesStates(back)).toBe(true);
        expect(engineShapes(oneSheet(port)).find((shape) => shape.id === port.id)?.extras).toEqual([['baud', '115200']]);
        // USB ids out of range are not kept.
        const odd = readSavedBook({ ...saved, book: { ...saved.book, children: [{ ...saved.book.children[0]!, children: [{ ...saved.book.children[0]!.children![0]!, cell: { kind: 'serial', text: '', serialPort: { vendor: -1, product: 'x' } } }] }] } }, makeId);
        expect(odd.sheets[0]!.children[0]!.cell).toEqual({ kind: 'serial', text: '' });
    });

    it('reads how fast a serial port talks', () => {
        expect(serialBaud('', undefined)).toEqual({ baud: DEFAULT_BAUD });
        expect(serialBaud('x', { value: num(115200) })).toEqual({ baud: 115200 });
        expect(serialBaud('x', { value: num(0) })).toHaveProperty('problem');
        expect(serialBaud('x', { value: { t: 'num', n: '1', d: '2' } })).toHaveProperty('problem');
        expect(serialBaud('x', { value: str('fast') })).toHaveProperty('problem');
        expect(serialBaud('x', { error: 'Unknown word' })).toEqual({ problem: 'Its formula has an error: Unknown word' });
    });

    it('saves a state\'s seed and settings, and its value only where kept', () => {
        const state = blank();
        setCardText(state, '0');
        setInputKind([state], 'state', () => num(0), () => '0');
        state.next = 'state 1 ADD';
        state.seed = 7;
        state.undoAll = true;
        state.cell = { kind: 'state', text: '0', held: num(3), seed: 12345 };
        const kept = saveBook(oneSheet(state), 0).book.children[0]!.children![0]!;
        expect(kept).toMatchObject({ seed: 7, undoAll: true, cell: { kind: 'state', text: '0', held: num(3), seed: 12345 } });
        const started = saveBook(oneSheet(state), 0, {}, () => false).book.children[0]!.children![0]!;
        expect(started.cell).toEqual({ kind: 'state', text: '0' });
        const back = readSavedBook(JSON.parse(JSON.stringify(saveBook(oneSheet(state), 0))), makeId).sheets[0]!.children[0]!;
        expect(back.seed).toBe(7);
        expect(back.undoAll).toBe(true);
        expect(back.cell).toMatchObject({ seed: 12345 });
        // The engine draws from where the last move left off, else from the start seed.
        expect(engineShapes(oneSheet(back))[0]!.seed).toBe(12345);
        back.cell = { kind: 'state', text: '0' };
        expect(engineShapes(oneSheet(back))[0]!.seed).toBe(7);
    });
});

describe('what moves a state on', () => {
    const shape = (name: string, cell: Card['cell']): Card => {
        const card = blank();
        card.name = name;
        card.cell = cell;
        return card;
    };
    const book = (): Sheet[] => [
        makeSheet('s1', 'Sheet1', 'landscape', [
            shape('agame', { kind: 'state', text: '0' }), shape('akeys', { kind: 'keys', text: '' }), shape('clk', { kind: 'clock', text: '', ticks: 0 }), shape('n', { kind: 'formula', text: '1' })
        ]),
        makeSheet('s2', 'Sheet2', 'landscape', [shape('tick', { kind: 'button', text: '' })])
    ];

    it('counts clocks and keys among the inputs, as Ajisai reads them (upper-cased)', () => {
        const sheets = book();
        expect(stateMovers(['AGAME', 'AKEYS', 'TRIGGER', 'STEP'], sheets[0]!, sheets)).toEqual({ any: true, inputs: ['akeys'] });
        expect(stateMovers(['AGAME', 'CLK', 'SHEET2.TICK'], sheets[0]!, sheets)).toEqual({ any: false, inputs: ['clk', 'Sheet2.tick'] });
        // Reading no input, nor TRIGGER, nothing moves it.
        expect(stateMovers(['AGAME', 'N', 'ADD'], sheets[0]!, sheets)).toEqual({ any: false, inputs: [] });
        // A shape named TRIGGER is read as that shape.
        sheets[0]!.children.push(shape('trigger', { kind: 'formula', text: '1' }));
        expect(stateMovers(['TRIGGER'], sheets[0]!, sheets)).toEqual({ any: false, inputs: [] });
    });

    it('moves a state that reads TRIGGER by every input on its sheet but those unticked (R-5)', () => {
        const sheets = book();
        const [s1, s2] = sheets as [Sheet, Sheet];
        const [game, keys, clock] = s1.children as [Card, Card, Card];
        const tick = s2.children[0]!;
        const names = ['AGAME', 'TRIGGER'];
        expect(inputMoves(game, names, s1, clock, s1)).toBe(true);
        expect(inputMoves(game, names, s1, keys, s1)).toBe(true);
        // TRIGGER is its own sheet's: another sheet's input moves it only when read by name.
        expect(inputMoves(game, names, s1, tick, s2)).toBe(false);
        expect(inputMoves(game, [...names, 'SHEET2.TICK'], s1, tick, s2)).toBe(true);
        // Unticked, the clock moves it no more, TRIGGER or not; the keys still do.
        game.still = [clock.id];
        expect(inputMoves(game, names, s1, clock, s1)).toBe(false);
        expect(inputMoves(game, [...names, 'CLK'], s1, clock, s1)).toBe(false);
        expect(inputMoves(game, names, s1, keys, s1)).toBe(true);
    });

    it('reaches through formula shapes, stopping at inputs, states and text (waves)', () => {
        const sheets = book();
        sheets[0]!.children.push(shape('g', { kind: 'formula', text: 'n Sheet2.tick agame' }), shape('h', { kind: 'formula', text: 'g' }), shape('label', { kind: 'text', text: 'clk' }));
        const namesOf = (text: string): readonly string[] => rules.references(text)!.map((name) => name.toUpperCase());
        const ids = (names: string[]): string[] => [...reachedShapes(names, sheets[0]!, sheets, namesOf)]
            .map((id) => sheets.flatMap((sheet) => sheet.children).find((card) => card.id === id)!.name).sort();
        expect(ids(['H'])).toEqual(['agame', 'g', 'h', 'n', 'tick']);
        // Text is not followed, nor is a state's start formula.
        expect(ids(['LABEL', 'AGAME'])).toEqual(['agame', 'label']);
        // Without the guest's reading, only the shapes named.
        expect([...reachedShapes(['H'], sheets[0]!, sheets)].length).toBe(1);
        // A state that reads no input, nor TRIGGER, moves by change; one that reads an input, by that input.
        expect(movesByChange(['H', 'AGAME'], sheets[0]!, sheets)).toBe(true);
        expect(movesByChange(['H', 'CLK'], sheets[0]!, sheets)).toBe(false);
        expect(movesByChange(['TRIGGER'], sheets[0]!, sheets)).toBe(false);
    });
});

describe('outlines counted by their corners', () => {
    it('offers every outline once, by its count of corners from 1 to 12', () => {
        expect(CORNER_CHOICES).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
        expect([1, 2, 5].map(outlineName)).toEqual(['1 corner', '2 corners', '5 corners']);
    });
    it('makes two corners a lens, its corners at the top and bottom, touching all four sides', () => {
        const lens = outlineCorners(2);
        expect(lens[0]).toEqual([0.5, 0]);
        expect(lens).toContainEqual([0.5, 1]);
        expect(Math.min(...lens.map(([x]) => x))).toBe(0);
        expect(Math.max(...lens.map(([x]) => x))).toBe(1);
    });
});

describe('Delete with one shape selected (S-02)', () => {
    const table = (text: string): Card => {
        const card = blank();
        card.cell = { kind: 'table', text, table: [['task', 'start'], ['a', '2027-01-04']] };
        return card;
    };
    it('empties the chosen square of a typed table, never the table', () => {
        expect(deleteTarget(table(''), true)).toBe('square');
    });
    it('leaves a table a formula gives as it is', () => {
        expect(deleteTarget(table('tasks'), true)).toBe('computed-square');
    });
    it('deletes a table with no square chosen', () => {
        expect(deleteTarget(table(''), false)).toBe('shape');
    });
    it('empties a value shape that holds something, else deletes it', () => {
        const card = blank();
        card.cell = { kind: 'formula', text: '1 2 ADD' };
        expect(deleteTarget(card, false)).toBe('contents');
        card.cell = { kind: 'formula', text: '' };
        expect(deleteTarget(card, false)).toBe('shape');
    });
});

describe('offering names while a formula is typed', () => {
    it('takes names in formulas, not in text or labels', () => {
        const card = (cell: Card['cell']): Card => {
            const made = blank();
            made.cell = cell;
            return made;
        };
        expect(takesNames(card(null))).toBe(true);
        expect(takesNames(card({ kind: 'formula', text: '1' }))).toBe(true);
        expect(takesNames(card({ kind: 'string', text: 'hello' }))).toBe(false);
        expect(takesNames(card({ kind: 'checkbox', text: 'ok', checked: false } as Card['cell']))).toBe(false);
    });
});
