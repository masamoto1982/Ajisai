// The Sheet's cards (spec/gui-semantics.md, Sheet): each card is a named
// sheet of grid paper, its squares merged into cells as freely as the author
// likes, and each cell holds a value or a formula written in Ajisai itself.
// Cards stand on the canvas as shapes do in a drawing program, on a grid of
// the same squares as their own, and never over one another.
//
// This module is the model and nothing else: no DOM, so every rule here is
// tested on its own. What a cell's formula works out to is the
// interpreter's (`evaluate_book`); a card is sent to it as `toBook` writes it.

/** A square's place on its card: column 0 is A, row 0 is 1. */
export interface CellAddress {
    readonly column: number;
    readonly row: number;
}

/** A rectangle of squares: its top-left square and how many it spans. */
export interface CellArea extends CellAddress {
    readonly columns: number;
    readonly rows: number;
}

/**
 * What a cell is. Every cell today is an entry: what is typed into it, a value
 * (`120`, `'tea'`) or a formula (`B2 B3 MUL`). The kind is kept with every
 * cell so that other kinds (a button, a checkbox, a selector) join it later
 * without changing how a card is saved.
 */
export type CellKind = 'entry';

export interface CardCell {
    readonly kind: CellKind;
    readonly text: string;
}

export interface Card {
    /** Stable across renames: what the canvas keys a card's element by. */
    readonly id: string;
    name: string;
    /** The card's top-left on the canvas, in pixels. */
    x: number;
    y: number;
    rows: number;
    columns: number;
    /** Merged rectangles, none meeting another. */
    merges: CellArea[];
    /** What each cell holds, by the address of its top-left square. */
    cells: Record<string, CardCell>;
}

/** One square's side, in pixels: the grid paper's pitch. */
export const SQUARE = 28;
export const MAX_COLUMNS = 26 * 27; // A..ZZ
export const MAX_ROWS = 9999;
/**
 * A new card's size: two by two, four squares, as the hydrangea (紫陽花) is
 * also called 四葩, four petals, and as Ajisai descends from Forth.
 */
export const DEFAULT_CARD = { rows: 2, columns: 2 } as const;

// ── Addresses ───────────────────────────────────────────────────────────────

/** 0 is A, 25 is Z, 26 is AA. */
export const columnName = (column: number): string => {
    const letter = (n: number): string => String.fromCharCode(65 + n);
    return column < 26 ? letter(column) : letter(Math.floor(column / 26) - 1) + letter(column % 26);
};

export const formatAddress = ({ column, row }: CellAddress): string => `${columnName(column)}${row + 1}`;

/** `B3` as column 1, row 2; anything that is not an address answers null. */
export const parseAddress = (text: string): CellAddress | null => {
    const match = /^([A-Z]{1,2})([1-9][0-9]{0,3})$/.exec(text.toUpperCase());
    const letters = match?.[1];
    const digits = match?.[2];
    if (letters === undefined || digits === undefined) return null;
    const column = letters.length === 1
        ? letters.charCodeAt(0) - 65
        : (letters.charCodeAt(0) - 64) * 26 + letters.charCodeAt(1) - 65;
    return { column, row: Number(digits) - 1 };
};

/** `B2:G3`, or `B2` for a single square. */
export const formatArea = (area: CellArea): string => {
    const start = formatAddress(area);
    return area.columns === 1 && area.rows === 1
        ? start
        : `${start}:${formatAddress({ column: area.column + area.columns - 1, row: area.row + area.rows - 1 })}`;
};

/** The rectangle between two squares, either way round. */
export const areaBetween = (a: CellAddress, b: CellAddress): CellArea => ({
    column: Math.min(a.column, b.column),
    row: Math.min(a.row, b.row),
    columns: Math.abs(a.column - b.column) + 1,
    rows: Math.abs(a.row - b.row) + 1
});

export const areaContains = (area: CellArea, { column, row }: CellAddress): boolean =>
    column >= area.column && column < area.column + area.columns
    && row >= area.row && row < area.row + area.rows;

export const areasMeet = (a: CellArea, b: CellArea): boolean =>
    a.column < b.column + b.columns && b.column < a.column + a.columns
    && a.row < b.row + b.rows && b.row < a.row + a.rows;

const single = (at: CellAddress): CellArea => ({ ...at, columns: 1, rows: 1 });

// ── Cells and merges ────────────────────────────────────────────────────────

/** The cell a square belongs to: the merge that holds it, or the square alone. */
export const cellAt = (card: Card, at: CellAddress): CellArea =>
    card.merges.find((merge) => areaContains(merge, at)) ?? single(at);

/**
 * `area` grown until it cuts no merge in two, as a spreadsheet grows a
 * selection that touches a merged cell.
 */
export const coverMerges = (card: Card, area: CellArea): CellArea => {
    let current = area;
    for (;;) {
        const grown = card.merges.reduce((acc, merge) => {
            if (!areasMeet(acc, merge)) return acc;
            const column = Math.min(acc.column, merge.column);
            const row = Math.min(acc.row, merge.row);
            return {
                column,
                row,
                columns: Math.max(acc.column + acc.columns, merge.column + merge.columns) - column,
                rows: Math.max(acc.row + acc.rows, merge.row + merge.rows) - row
            };
        }, current);
        if (grown.column === current.column && grown.row === current.row
            && grown.columns === current.columns && grown.rows === current.rows) return current;
        current = grown;
    }
};

/** Every cell of a card, merged or single, in reading order. */
export const cellAreas = (card: Card): CellArea[] => {
    const areas: CellArea[] = [];
    for (let row = 0; row < card.rows; row += 1) {
        for (let column = 0; column < card.columns; column += 1) {
            const area = cellAt(card, { column, row });
            if (area.column === column && area.row === row) areas.push(area);
        }
    }
    return areas;
};

/**
 * Merge `area` (grown to cover any merge it touches) into one cell. The cell
 * keeps the first text in reading order among the cells it swallows, as a
 * spreadsheet keeps the top-left; the others are cleared.
 */
export const mergeArea = (card: Card, area: CellArea): void => {
    const target = coverMerges(card, area);
    if (target.columns === 1 && target.rows === 1) return;
    let kept: CardCell | undefined;
    for (let row = target.row; row < target.row + target.rows; row += 1) {
        for (let column = target.column; column < target.column + target.columns; column += 1) {
            const address = formatAddress({ column, row });
            const cell = card.cells[address];
            if (cell !== undefined) {
                kept ??= cell;
                delete card.cells[address];
            }
        }
    }
    card.merges = card.merges.filter((merge) => !areasMeet(merge, target));
    card.merges.push(target);
    if (kept !== undefined) card.cells[formatAddress(target)] = kept;
};

/** Split every merge that meets `area` back into squares; the text stays top-left. */
export const unmergeArea = (card: Card, area: CellArea): void => {
    card.merges = card.merges.filter((merge) => !areasMeet(merge, area));
};

export const setCellText = (card: Card, at: CellAddress, text: string): void => {
    const address = formatAddress(cellAt(card, at));
    if (text.trim() === '') delete card.cells[address];
    else card.cells[address] = { kind: 'entry', text };
};

/** A card's new size: what falls outside it, cells and merges, is gone. */
export const resizeCard = (card: Card, rows: number, columns: number): void => {
    card.rows = Math.min(Math.max(1, Math.floor(rows)), MAX_ROWS);
    card.columns = Math.min(Math.max(1, Math.floor(columns)), MAX_COLUMNS);
    const inside: CellArea = { column: 0, row: 0, columns: card.columns, rows: card.rows };
    card.merges = card.merges.filter((merge) =>
        merge.column + merge.columns <= card.columns && merge.row + merge.rows <= card.rows);
    for (const address of Object.keys(card.cells)) {
        const at = parseAddress(address);
        if (!at || !areaContains(inside, at)) delete card.cells[address];
    }
};

// ── Names ───────────────────────────────────────────────────────────────────

/**
 * Whether `name` can name a card: one word, with no `.` or `:` (they separate
 * a card from an address in a reference), no quote, bracket or `#`, and not
 * shaped like an address, which a reader would take for one.
 */
export const isCardName = (name: string): boolean =>
    /^[^\s.:'[\]#]+$/u.test(name) && parseAddress(name) === null && !/^[0-9]/.test(name);

/** The first `card1`, `card2`, ... that no card is named (names ignore case). */
export const freshCardName = (cards: readonly Card[]): string => {
    const taken = new Set(cards.map((card) => card.name.toUpperCase()));
    for (let n = 1; ; n += 1) {
        const name = `card${n}`;
        if (!taken.has(name.toUpperCase())) return name;
    }
};

/**
 * `text` with each reference to the card `from` (`from.B3`, `from.A1:B2`)
 * written as one to `to`; quoted text is left alone.
 */
export const renameReferences = (text: string, from: string, to: string): string => {
    const prefix = `${from.toUpperCase()}.`;
    let out = '';
    let i = 0;
    while (i < text.length) {
        const ch = text[i]!;
        if (ch === "'") {
            const close = text.indexOf("'", i + 1);
            const end = close === -1 ? text.length : close + 1;
            out += text.slice(i, end);
            i = end;
            continue;
        }
        if (/\s/.test(ch)) {
            out += ch;
            i += 1;
            continue;
        }
        let end = i;
        while (end < text.length && !/\s/.test(text[end]!)) end += 1;
        const word = text.slice(i, end);
        out += word.toUpperCase().startsWith(prefix) ? `${to}.${word.slice(prefix.length)}` : word;
        i = end;
    }
    return out;
};

export const renameCard = (cards: Card[], card: Card, name: string): boolean => {
    if (!isCardName(name)) return false;
    if (cards.some((other) => other !== card && other.name.toUpperCase() === name.toUpperCase())) return false;
    const from = card.name;
    card.name = name;
    for (const each of cards) {
        for (const [address, cell] of Object.entries(each.cells)) {
            const text = renameReferences(cell.text, from, name);
            if (text !== cell.text) each.cells[address] = { ...cell, text };
        }
    }
    return true;
};

// ── Placement on the canvas ─────────────────────────────────────────────────

export interface Rect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

export const cardRect = (card: Card): Rect => ({
    x: card.x,
    y: card.y,
    width: card.columns * SQUARE,
    height: card.rows * SQUARE
});

/** Whether two rectangles share any area; rectangles that only touch do not. */
export const rectsOverlap = (a: Rect, b: Rect): boolean =>
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/** Whether any two of `cards` lie over one another. */
export const cardsOverlap = (cards: readonly Card[]): boolean =>
    cards.some((card, index) => cards.slice(index + 1).some((other) => rectsOverlap(cardRect(card), cardRect(other))));

/** Whether `card` at `rows` × `columns` would lie over another of `cards`. */
export const sizeOverlaps = (cards: readonly Card[], card: Card, rows: number, columns: number): boolean => {
    const grown: Rect = {
        x: card.x,
        y: card.y,
        width: Math.min(Math.max(1, Math.floor(columns)), MAX_COLUMNS) * SQUARE,
        height: Math.min(Math.max(1, Math.floor(rows)), MAX_ROWS) * SQUARE
    };
    return cards.some((other) => other !== card && rectsOverlap(grown, cardRect(other)));
};

/** Whether `outer` holds all of `inner`, edges included. */
export const rectHolds = (outer: Rect, inner: Rect): boolean =>
    inner.x >= outer.x && inner.y >= outer.y
    && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;

/** The nearest point of the canvas grid, whose squares are a card's squares. */
export const snapToGrid = (at: number): number => Math.max(0, Math.round(at / SQUARE) * SQUARE);

/**
 * Where a card dragged to `moving` comes to rest: on the nearest point of the
 * grid, so its squares line up with every other card's and cards brought
 * side by side join edge to edge. Cards never lie over one another: the
 * canvas refuses a place where one would (see `cardsOverlap`).
 */
export const snapRect = (moving: Rect): { x: number; y: number } => ({ x: snapToGrid(moving.x), y: snapToGrid(moving.y) });

// ── Arranging cards, as a drawing program arranges shapes ──────────────────

/** An alignment: left, centre or right edges in a column; top, middle or bottom edges in a row. */
export type Alignment = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom';

/**
 * Lines `cards` up by the edge or the centre `how` names, against the box
 * that holds them all, each coming to rest on the grid. Answers whether any
 * card moved.
 */
export const alignCards = (cards: readonly Card[], how: Alignment): boolean => {
    if (cards.length < 2) return false;
    const rects = cards.map(cardRect);
    const left = Math.min(...rects.map((r) => r.x));
    const top = Math.min(...rects.map((r) => r.y));
    const right = Math.max(...rects.map((r) => r.x + r.width));
    const bottom = Math.max(...rects.map((r) => r.y + r.height));
    let moved = false;
    cards.forEach((card, index) => {
        const r = rects[index]!;
        const x = how === 'left' ? left : how === 'right' ? right - r.width
            : how === 'center' ? snapToGrid((left + right - r.width) / 2) : card.x;
        const y = how === 'top' ? top : how === 'bottom' ? bottom - r.height
            : how === 'middle' ? snapToGrid((top + bottom - r.height) / 2) : card.y;
        if (x !== card.x || y !== card.y) moved = true;
        card.x = x;
        card.y = y;
    });
    return moved;
};

/**
 * Spaces `cards` evenly along `axis`: the first and the last, by their place
 * on that axis, stay put, and the ones between are set so the gaps between
 * neighbours are equal, as near as the grid allows. Answers whether any card
 * moved.
 */
export const distributeCards = (cards: readonly Card[], axis: 'horizontal' | 'vertical'): boolean => {
    if (cards.length < 3) return false;
    const key = axis === 'horizontal' ? 'x' : 'y';
    const size = (card: Card): number => (axis === 'horizontal' ? card.columns : card.rows) * SQUARE;
    const order = [...cards].sort((a, b) => a[key] - b[key]);
    const first = order[0]!;
    const last = order[order.length - 1]!;
    const span = last[key] + size(last) - first[key];
    const filled = order.reduce((sum, card) => sum + size(card), 0);
    const gap = (span - filled) / (order.length - 1);
    let moved = false;
    let at = first[key] + size(first) + gap;
    for (const card of order.slice(1, -1)) {
        const place = snapToGrid(at);
        if (place !== card[key]) moved = true;
        card[key] = place;
        at += size(card) + gap;
    }
    return moved;
};

/**
 * Runs `arrange` (an alignment or a spacing of some of `cards`, the cards of
 * one sheet) and keeps what it did only if no two cards then lie over one
 * another; otherwise every card goes back where it was. Answers whether
 * cards moved, stayed, or could not move without overlapping.
 */
export const arrangeApart = (cards: readonly Card[], arrange: () => boolean): 'moved' | 'unchanged' | 'overlap' => {
    const before = cards.map((card) => ({ x: card.x, y: card.y }));
    if (!arrange()) return 'unchanged';
    if (!cardsOverlap(cards)) return 'moved';
    cards.forEach((card, index) => Object.assign(card, before[index]));
    return 'overlap';
};

/** Where a new card goes: right of every card, level with the highest. */
export const freshCardPlace = (cards: readonly Card[]): { x: number; y: number } => {
    if (cards.length === 0) return { x: SQUARE, y: SQUARE };
    const right = Math.max(...cards.map((card) => card.x + card.columns * SQUARE));
    const top = Math.min(...cards.map((card) => card.y));
    return { x: right + SQUARE, y: top };
};

/**
 * A new card, placed among `cards` (the cards of its sheet) and named apart
 * from `named` (every card of the workbook, which `cards` are by default).
 */
export const newCard = (cards: readonly Card[], id: string, named: readonly Card[] = cards): Card => ({
    id,
    name: freshCardName(named),
    ...freshCardPlace(cards),
    ...DEFAULT_CARD,
    merges: [],
    cells: {}
});

// ── Saving and working out ──────────────────────────────────────────────────

/** A card as the session saves it. */
export interface SavedCard {
    readonly name: string;
    readonly x: number;
    readonly y: number;
    readonly rows: number;
    readonly columns: number;
    readonly merges: readonly string[];
    readonly cells: Readonly<Record<string, CardCell>>;
}

export const saveCards = (cards: readonly Card[]): SavedCard[] =>
    cards.map((card) => ({
        name: card.name,
        x: card.x,
        y: card.y,
        rows: card.rows,
        columns: card.columns,
        merges: card.merges.map(formatArea),
        cells: { ...card.cells }
    }));

const finite = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/**
 * Saved cards read back as untrusted: a card keeps what is well formed (a
 * name no other card has, here or among `taken`, a size, merges that fit and
 * meet no other, cells inside it, a place on the grid over no other card) and
 * anything else is dropped or, for a place, put right.
 */
export const readSavedCards = (value: unknown, makeId: () => string, taken: readonly Card[] = []): Card[] => {
    if (!Array.isArray(value)) return [];
    const cards: Card[] = [];
    for (const item of value as unknown[]) {
        if (item === null || typeof item !== 'object') continue;
        const saved = item as Record<string, unknown>;
        const name = typeof saved.name === 'string' ? saved.name : '';
        const named = (card: Card): boolean => card.name.toUpperCase() === name.toUpperCase();
        if (!isCardName(name) || cards.some(named) || taken.some(named)) continue;
        const card: Card = {
            id: makeId(),
            name,
            x: snapToGrid(finite(saved.x, 0)),
            y: snapToGrid(finite(saved.y, 0)),
            rows: DEFAULT_CARD.rows,
            columns: DEFAULT_CARD.columns,
            merges: [],
            cells: {}
        };
        resizeCard(card, finite(saved.rows, DEFAULT_CARD.rows), finite(saved.columns, DEFAULT_CARD.columns));
        for (const text of Array.isArray(saved.merges) ? saved.merges as unknown[] : []) {
            if (typeof text !== 'string') continue;
            const [a, b] = text.split(':').map(parseAddress);
            if (!a || !b) continue;
            const area = areaBetween(a, b);
            const fits = area.column + area.columns <= card.columns && area.row + area.rows <= card.rows;
            if (fits && !card.merges.some((merge) => areasMeet(merge, area))) card.merges.push(area);
        }
        const cells = saved.cells !== null && typeof saved.cells === 'object' ? saved.cells as Record<string, unknown> : {};
        for (const [address, cell] of Object.entries(cells)) {
            const at = parseAddress(address);
            if (!at || at.column >= card.columns || at.row >= card.rows) continue;
            const text = cell !== null && typeof cell === 'object' ? (cell as Record<string, unknown>).text : undefined;
            if (typeof text === 'string') setCellText(card, at, text);
        }
        // A card saved over another goes where a new card would.
        if (cards.some((other) => rectsOverlap(cardRect(card), cardRect(other)))) Object.assign(card, freshCardPlace(cards));
        cards.push(card);
    }
    return cards;
};

// ── Sheets ──────────────────────────────────────────────────────────────────

/**
 * A sheet of the workbook: a canvas of its own, shown on its tab. Card names
 * are unique across the workbook, so a reference names a card the same way
 * from any sheet.
 */
export interface Sheet {
    readonly id: string;
    name: string;
    cards: Card[];
}

export const MAX_SHEET_NAME = 40;

/** Whether `name` can name a sheet: some text, at most 40 characters, with no line break or space at either end. */
export const isSheetName = (name: string): boolean =>
    name.length > 0 && name.length <= MAX_SHEET_NAME && name.trim() === name && !/\p{Cc}/u.test(name);

/** Whether `sheet` (or a new sheet, for `null`) may take `name`: no other sheet has it, ignoring case. */
export const sheetNameFree = (sheets: readonly Sheet[], sheet: Sheet | null, name: string): boolean =>
    !sheets.some((other) => other !== sheet && other.name.toUpperCase() === name.toUpperCase());

/** The first `Sheet1`, `Sheet2`, ... that no sheet is named. */
export const freshSheetName = (sheets: readonly Sheet[]): string => {
    for (let n = 1; ; n += 1) {
        const name = `Sheet${n}`;
        if (sheetNameFree(sheets, null, name)) return name;
    }
};

/** Every card of the workbook, sheet by sheet. */
export const bookCards = (sheets: readonly Sheet[]): Card[] => sheets.flatMap((sheet) => sheet.cards);

/** A new sheet, holding one new card named apart from every card of the workbook. */
export const newSheet = (sheets: readonly Sheet[], makeId: () => string): Sheet => ({
    id: makeId(),
    name: freshSheetName(sheets),
    cards: [newCard([], makeId(), bookCards(sheets))]
});

/** The workbook as the session saves it: its sheets in tab order, and the one shown. */
export interface SavedBook {
    readonly sheets: readonly { readonly name: string; readonly cards: readonly SavedCard[] }[];
    readonly active: number;
}

export const saveBook = (sheets: readonly Sheet[], active: number): SavedBook => ({
    sheets: sheets.map((sheet) => ({ name: sheet.name, cards: saveCards(sheet.cards) })),
    active
});

/**
 * A saved workbook read back as untrusted: a sheet keeps a well-formed name
 * no other sheet has, and its cards as `readSavedCards` keeps them, named
 * apart from every card before them. A bare list of cards, as sessions saved
 * before there were sheets, is one sheet. A workbook with no sheet left
 * starts with one, holding one blank card.
 */
export const readSavedBook = (value: unknown, makeId: () => string): { sheets: Sheet[]; active: number } => {
    const sheets: Sheet[] = [];
    let active = 0;
    if (Array.isArray(value)) {
        sheets.push({ id: makeId(), name: 'Sheet1', cards: readSavedCards(value, makeId) });
    } else if (value !== null && typeof value === 'object') {
        const saved = value as Record<string, unknown>;
        for (const item of Array.isArray(saved.sheets) ? saved.sheets as unknown[] : []) {
            if (item === null || typeof item !== 'object') continue;
            const name = (item as Record<string, unknown>).name;
            if (typeof name !== 'string' || !isSheetName(name) || !sheetNameFree(sheets, null, name)) continue;
            sheets.push({ id: makeId(), name, cards: readSavedCards((item as Record<string, unknown>).cards, makeId, bookCards(sheets)) });
        }
        if (typeof saved.active === 'number' && Number.isInteger(saved.active)) active = saved.active;
    }
    if (sheets.length === 0) sheets.push(newSheet([], makeId));
    return { sheets, active: Math.min(Math.max(0, active), sheets.length - 1) };
};

/** The cards as `evaluate_book` reads them. */
export const toBook = (cards: readonly Card[]): string =>
    JSON.stringify(cards.map((card) => ({
        name: card.name,
        rows: card.rows,
        columns: card.columns,
        cells: Object.entries(card.cells).map(([address, cell]) => ({ address, text: cell.text }))
    })));
