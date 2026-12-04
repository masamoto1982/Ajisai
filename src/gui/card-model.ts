// The Sheet's cards (spec/gui-semantics.md, Sheet): each card is one named
// cell, a rectangle of grid paper the author shapes by its handles, holding
// a value or a formula written in Ajisai itself. Cards stand on the canvas
// as shapes do in a drawing program, on a grid of the squares they are
// measured in, and never over one another. A formula reads another card by
// its name.
//
// This module is the model and nothing else: no DOM, so every rule here is
// tested on its own. What a card's formula works out to is the
// interpreter's (`evaluate_book`); the cards are sent to it as `toBook`
// writes them.

/** A square's place, as the interpreter's addresses count it: column 0 is A, row 0 is 1. */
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
 * (`120`, `'tea'`) or a formula (`price qty MUL`). The kind is kept with
 * every cell so that other kinds (a button, a checkbox, a selector) join it
 * later without changing how a card is saved.
 */
export type CellKind = 'entry';

export interface CardCell {
    readonly kind: CellKind;
    readonly text: string;
}

/** A card: one cell, named, placed and shaped on the canvas. */
export interface Card {
    /** Stable across renames: what the canvas keys a card's element by. */
    readonly id: string;
    name: string;
    /** The card's top-left on the canvas, in pixels. */
    x: number;
    y: number;
    /** Its height and width, in squares of the grid. */
    rows: number;
    columns: number;
    /**
     * Its outline: a polygon of this many corners (3 to 12) filling its
     * width and height, 4 being a rectangle, or 0 for an ellipse.
     */
    corners: number;
    /** What the card holds; none while it is empty. */
    cell: CardCell | null;
}

/** One square's side, in pixels: the grid's pitch. */
export const SQUARE = 28;
export const MAX_COLUMNS = 26 * 27;
export const MAX_ROWS = 9999;
/** A new card's shape: one cell three squares wide, as a spreadsheet's cell is wider than it is high. */
export const DEFAULT_CARD = { rows: 1, columns: 3, corners: 4 } as const;

/** The outlines a card may take: a polygon of 3 to 12 corners, or 0, an ellipse. */
export const CORNER_CHOICES: readonly number[] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 0];

export const isCorners = (value: unknown): value is number =>
    typeof value === 'number' && CORNER_CHOICES.includes(value);

/**
 * A card's outline as a CSS `clip-path` over its box, or `null` for a
 * rectangle: an ellipse filling the box, or a regular polygon whose corners
 * lie on a circle, one at the top (a flat top when the count is even),
 * stretched so it touches all four sides of the box.
 */
export const cardOutline = (corners: number): string | null => {
    if (corners === 4) return null;
    if (corners === 0) return 'ellipse(50% 50% at 50% 50%)';
    const start = -Math.PI / 2 + (corners % 2 === 0 ? Math.PI / corners : 0);
    const points = Array.from({ length: corners }, (_, i) => {
        const angle = start + (2 * Math.PI * i) / corners;
        return [Math.cos(angle), Math.sin(angle)] as const;
    });
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const percent = (at: number, from: number, to: number): string => `${(Math.round(((at - from) / (to - from)) * 10000) / 100)}%`;
    return `polygon(${points.map(([x, y]) => `${percent(x, left, right)} ${percent(y, top, bottom)}`).join(', ')})`;
};

// ── Addresses (of the squares a saved card from before cards were cells held) ──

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

const areaBetween = (a: CellAddress, b: CellAddress): CellArea => ({
    column: Math.min(a.column, b.column),
    row: Math.min(a.row, b.row),
    columns: Math.abs(a.column - b.column) + 1,
    rows: Math.abs(a.row - b.row) + 1
});

const areaContains = (area: CellArea, { column, row }: CellAddress): boolean =>
    column >= area.column && column < area.column + area.columns
    && row >= area.row && row < area.row + area.rows;

const areasMeet = (a: CellArea, b: CellArea): boolean =>
    a.column < b.column + b.columns && b.column < a.column + a.columns
    && a.row < b.row + b.rows && b.row < a.row + a.rows;

// ── The cell ────────────────────────────────────────────────────────────────

export const setCardText = (card: Card, text: string): void => {
    card.cell = text.trim() === '' ? null : { kind: 'entry', text };
};

/** A card's new shape, in squares: at least one, at most the grid's bounds. */
export const resizeCard = (card: Card, rows: number, columns: number): void => {
    card.rows = Math.min(Math.max(1, Math.floor(rows)), MAX_ROWS);
    card.columns = Math.min(Math.max(1, Math.floor(columns)), MAX_COLUMNS);
};

// ── Names ───────────────────────────────────────────────────────────────────

/**
 * Whether `name` can name a card: one word, with no `.` or `:`, no quote,
 * bracket or `#`, not starting with a digit, and not shaped like an address,
 * which the interpreter would read as one.
 */
export const isCardName = (name: string): boolean =>
    /^[^\s.:'[\]#]+$/u.test(name) && parseAddress(name) === null && !/^[0-9]/.test(name);

/** The first `card1`, `card2`, ... that no card is named (names ignore case). */
export const freshCardName = (cards: readonly Card[], stem = 'card'): string => {
    const taken = new Set(cards.map((card) => card.name.toUpperCase()));
    for (let n = 1; ; n += 1) {
        const name = `${stem}${n}`;
        if (!taken.has(name.toUpperCase())) return name;
    }
};

/**
 * `text` with each word outside quotes passed through `map` (which answers
 * the word unchanged to keep it).
 */
const mapWords = (text: string, map: (word: string) => string): string => {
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
        while (end < text.length && !/\s/.test(text[end]!) && text[end] !== "'") end += 1;
        out += map(text.slice(i, end));
        i = end;
    }
    return out;
};

/**
 * `text` with each reference to the card `from` (`from`, or `from.A1` as
 * the interpreter also reads it) written as one to `to`; quoted text is
 * left alone.
 */
export const renameReferences = (text: string, from: string, to: string): string => {
    const upper = from.toUpperCase();
    return mapWords(text, (word) => {
        const head = word.toUpperCase();
        if (head === upper) return to;
        return head.startsWith(`${upper}.`) ? `${to}.${word.slice(upper.length + 1)}` : word;
    });
};

export const renameCard = (cards: Card[], card: Card, name: string): boolean => {
    if (!isCardName(name)) return false;
    if (cards.some((other) => other !== card && other.name.toUpperCase() === name.toUpperCase())) return false;
    const from = card.name;
    card.name = name;
    for (const each of cards) {
        if (!each.cell) continue;
        const text = renameReferences(each.cell.text, from, name);
        if (text !== each.cell.text) each.cell = { ...each.cell, text };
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
    cell: null
});

/** Gives `card` the outline of `corners` corners (0, an ellipse); answers whether it changed. */
export const setCorners = (card: Card, corners: number): boolean => {
    if (!isCorners(corners) || corners === card.corners) return false;
    card.corners = corners;
    return true;
};

// ── Saving and working out ──────────────────────────────────────────────────

/** A card as the session saves it. */
export interface SavedCard {
    readonly name: string;
    readonly x: number;
    readonly y: number;
    readonly rows: number;
    readonly columns: number;
    readonly corners: number;
    readonly cell: CardCell | null;
}

export const saveCards = (cards: readonly Card[]): SavedCard[] =>
    cards.map((card) => ({
        name: card.name,
        x: card.x,
        y: card.y,
        rows: card.rows,
        columns: card.columns,
        corners: card.corners,
        cell: card.cell
    }));

const finite = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const textOf = (cell: unknown): string | undefined => {
    const text = cell !== null && typeof cell === 'object' ? (cell as Record<string, unknown>).text : undefined;
    return typeof text === 'string' ? text : undefined;
};

/**
 * The cells of a card saved before cards were cells: a sheet of squares
 * merged into cells. Answers each filled cell's area and text in reading
 * order, its own references to `B3` written as `name.B3`.
 */
const legacyCells = (saved: Record<string, unknown>, name: string, rows: number, columns: number): { area: CellArea; text: string }[] => {
    const merges: CellArea[] = [];
    for (const text of Array.isArray(saved.merges) ? saved.merges as unknown[] : []) {
        if (typeof text !== 'string') continue;
        const [a, b] = text.split(':').map(parseAddress);
        if (!a || !b) continue;
        const area = areaBetween(a, b);
        const fits = area.column + area.columns <= columns && area.row + area.rows <= rows;
        if (fits && !merges.some((merge) => areasMeet(merge, area))) merges.push(area);
    }
    const cells = saved.cells !== null && typeof saved.cells === 'object' ? saved.cells as Record<string, unknown> : {};
    const found: { area: CellArea; text: string }[] = [];
    for (const [address, cell] of Object.entries(cells)) {
        const at = parseAddress(address);
        const text = textOf(cell);
        if (!at || at.column >= columns || at.row >= rows || text === undefined || text.trim() === '') continue;
        const area = merges.find((merge) => areaContains(merge, at)) ?? { ...at, columns: 1, rows: 1 };
        if (area.column !== at.column || area.row !== at.row) continue;
        const own = mapWords(text, (word) => (parseAddress(word) ? `${name}.${word.toUpperCase()}` : word));
        found.push({ area, text: own });
    }
    return found.sort((a, b) => a.area.row - b.area.row || a.area.column - b.area.column);
};

/**
 * Saved cards read back as untrusted: a card keeps what is well formed (a
 * name no other card has, here or among `taken`, a shape, its cell, a place
 * on the grid over no other card) and anything else is dropped or, for a
 * place, put right. A card saved before cards were cells becomes one card
 * for each cell it filled, where that cell was, the first keeping its name;
 * `moved` collects each old `name.B3` and the card it became, so references
 * to it can be rewritten once every sheet is read.
 */
export const readSavedCards = (
    value: unknown,
    makeId: () => string,
    taken: readonly Card[] = [],
    moved: Map<string, string> = new Map()
): Card[] => {
    if (!Array.isArray(value)) return [];
    const cards: Card[] = [];
    const nameFree = (name: string): boolean =>
        ![...cards, ...taken].some((card) => card.name.toUpperCase() === name.toUpperCase());
    const place = (card: Card): void => {
        // A card saved over another goes where a new card would.
        if (cards.some((other) => rectsOverlap(cardRect(card), cardRect(other)))) Object.assign(card, freshCardPlace(cards));
        cards.push(card);
    };
    for (const item of value as unknown[]) {
        if (item === null || typeof item !== 'object') continue;
        const saved = item as Record<string, unknown>;
        const name = typeof saved.name === 'string' ? saved.name : '';
        if (!isCardName(name) || !nameFree(name)) continue;
        const x = snapToGrid(finite(saved.x, 0));
        const y = snapToGrid(finite(saved.y, 0));
        const corners = isCorners(saved.corners) ? saved.corners : DEFAULT_CARD.corners;
        const shape: Card = { id: '', name, x, y, rows: DEFAULT_CARD.rows, columns: DEFAULT_CARD.columns, corners, cell: null };
        resizeCard(shape, finite(saved.rows, DEFAULT_CARD.rows), finite(saved.columns, DEFAULT_CARD.columns));
        if (!('cells' in saved) && !('merges' in saved)) {
            const text = textOf(saved.cell);
            place({ ...shape, id: makeId(), cell: text !== undefined && text.trim() !== '' ? { kind: 'entry', text } : null });
            continue;
        }
        const filled = legacyCells(saved, name, shape.rows, shape.columns);
        if (filled.length === 0) {
            place({ ...shape, id: makeId() });
            continue;
        }
        filled.forEach(({ area, text }, index) => {
            const own = index === 0 ? name : freshCardName([...cards, ...taken], `${name}_`);
            moved.set(`${name}.${formatAddress(area)}`.toUpperCase(), own);
            place({
                id: makeId(),
                name: own,
                x: x + area.column * SQUARE,
                y: y + area.row * SQUARE,
                rows: area.rows,
                columns: area.columns,
                corners: DEFAULT_CARD.corners,
                cell: { kind: 'entry', text }
            });
        });
    }
    return cards;
};

/** `cards`' formulas with each old `name.B3` in `moved` written as the card it became. */
const rewriteMoved = (cards: readonly Card[], moved: ReadonlyMap<string, string>): void => {
    if (moved.size === 0) return;
    for (const card of cards) {
        if (!card.cell) continue;
        const text = mapWords(card.cell.text, (word) => moved.get(word.toUpperCase()) ?? word);
        if (text !== card.cell.text) card.cell = { ...card.cell, text };
    }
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
    const moved = new Map<string, string>();
    let active = 0;
    if (Array.isArray(value)) {
        sheets.push({ id: makeId(), name: 'Sheet1', cards: readSavedCards(value, makeId, [], moved) });
    } else if (value !== null && typeof value === 'object') {
        const saved = value as Record<string, unknown>;
        for (const item of Array.isArray(saved.sheets) ? saved.sheets as unknown[] : []) {
            if (item === null || typeof item !== 'object') continue;
            const name = (item as Record<string, unknown>).name;
            if (typeof name !== 'string' || !isSheetName(name) || !sheetNameFree(sheets, null, name)) continue;
            sheets.push({ id: makeId(), name, cards: readSavedCards((item as Record<string, unknown>).cards, makeId, bookCards(sheets), moved) });
        }
        if (typeof saved.active === 'number' && Number.isInteger(saved.active)) active = saved.active;
    }
    rewriteMoved(bookCards(sheets), moved);
    if (sheets.length === 0) sheets.push(newSheet([], makeId));
    return { sheets, active: Math.min(Math.max(0, active), sheets.length - 1) };
};

/**
 * The cards as `evaluate_book` reads them: each card one cell at `A1`, a
 * word that names a card written as that card's `A1`, as the interpreter
 * reads a reference.
 */
export const toBook = (cards: readonly Card[]): string => {
    const names = new Set(cards.map((card) => card.name.toUpperCase()));
    return JSON.stringify(cards.map((card) => ({
        name: card.name,
        rows: card.rows,
        columns: card.columns,
        cells: card.cell
            ? [{ address: 'A1', text: mapWords(card.cell.text, (word) => (names.has(word.toUpperCase()) ? `${word}.A1` : word)) }]
            : []
    })));
};
