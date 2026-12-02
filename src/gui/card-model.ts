// The Sheet's cards (spec/gui-semantics.md, Sheet): each card is a named
// sheet of grid paper, its squares merged into cells as freely as the author
// likes, and each cell holds a value or a formula written in Ajisai itself.
// Cards stand anywhere on the canvas, as shapes do in a drawing program, and
// their edges snap to one another when brought close.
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
    /** Whether the back (name and size) is showing. */
    flipped: boolean;
}

/** One square's side, in pixels: the grid paper's pitch. */
export const SQUARE = 28;
export const MAX_COLUMNS = 26 * 27; // A..ZZ
export const MAX_ROWS = 9999;
export const DEFAULT_CARD = { rows: 12, columns: 8 } as const;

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

/** A line the canvas draws while a card snaps: along `axis` at `at`, from `from` to `to`. */
export interface Guide {
    readonly axis: 'x' | 'y';
    readonly at: number;
    readonly from: number;
    readonly to: number;
}

export const cardRect = (card: Card): Rect => ({
    x: card.x,
    y: card.y,
    width: card.columns * SQUARE,
    height: card.rows * SQUARE
});

/** How close, in pixels, an edge must come to another before it snaps. */
export const SNAP_DISTANCE = 8;

/**
 * Where a card dragged to `moving` comes to rest: each axis moved by the
 * smallest shift (within `distance`) that lays one of its edges on an edge of
 * another card, so cards brought side by side join edge to edge and cards
 * brought into line align; and the guides that show which edges met.
 */
export const snapRect = (
    moving: Rect,
    others: readonly Rect[],
    distance: number = SNAP_DISTANCE
): { x: number; y: number; guides: Guide[] } => {
    const axis = (
        start: number,
        size: number,
        edges: (other: Rect) => readonly number[]
    ): number | null => {
        let best: number | null = null;
        for (const other of others) {
            for (const edge of edges(other)) {
                for (const own of [start, start + size]) {
                    const shift = edge - own;
                    if (Math.abs(shift) <= distance && (best === null || Math.abs(shift) < Math.abs(best))) best = shift;
                }
            }
        }
        return best;
    };
    const dx = axis(moving.x, moving.width, (o) => [o.x, o.x + o.width]);
    const dy = axis(moving.y, moving.height, (o) => [o.y, o.y + o.height]);
    const x = Math.max(0, moving.x + (dx ?? 0));
    const y = Math.max(0, moving.y + (dy ?? 0));
    const placed: Rect = { x, y, width: moving.width, height: moving.height };
    const guides: Guide[] = [];
    for (const other of others) {
        for (const at of [placed.x, placed.x + placed.width]) {
            if (dx !== null && (at === other.x || at === other.x + other.width)) {
                guides.push({
                    axis: 'x',
                    at,
                    from: Math.min(placed.y, other.y),
                    to: Math.max(placed.y + placed.height, other.y + other.height)
                });
            }
        }
        for (const at of [placed.y, placed.y + placed.height]) {
            if (dy !== null && (at === other.y || at === other.y + other.height)) {
                guides.push({
                    axis: 'y',
                    at,
                    from: Math.min(placed.x, other.x),
                    to: Math.max(placed.x + placed.width, other.x + other.width)
                });
            }
        }
    }
    return { x, y, guides };
};

/** Where a new card goes: right of every card, level with the highest. */
export const freshCardPlace = (cards: readonly Card[]): { x: number; y: number } => {
    if (cards.length === 0) return { x: SQUARE, y: SQUARE };
    const right = Math.max(...cards.map((card) => card.x + card.columns * SQUARE));
    const top = Math.min(...cards.map((card) => card.y));
    return { x: right + SQUARE, y: top };
};

export const newCard = (cards: readonly Card[], id: string): Card => ({
    id,
    name: freshCardName(cards),
    ...freshCardPlace(cards),
    ...DEFAULT_CARD,
    merges: [],
    cells: {},
    flipped: false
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
    readonly flipped?: boolean;
}

export const saveCards = (cards: readonly Card[]): SavedCard[] =>
    cards.map((card) => ({
        name: card.name,
        x: card.x,
        y: card.y,
        rows: card.rows,
        columns: card.columns,
        merges: card.merges.map(formatArea),
        cells: { ...card.cells },
        ...(card.flipped ? { flipped: true } : {})
    }));

const finite = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/**
 * Saved cards read back as untrusted: a card keeps what is well formed (a
 * name no other card has, a size, merges that fit and meet no other, cells
 * inside it) and anything else is dropped.
 */
export const readSavedCards = (value: unknown, makeId: () => string): Card[] => {
    if (!Array.isArray(value)) return [];
    const cards: Card[] = [];
    for (const item of value as unknown[]) {
        if (item === null || typeof item !== 'object') continue;
        const saved = item as Record<string, unknown>;
        const name = typeof saved.name === 'string' ? saved.name : '';
        if (!isCardName(name) || cards.some((card) => card.name.toUpperCase() === name.toUpperCase())) continue;
        const card: Card = {
            id: makeId(),
            name,
            x: Math.max(0, finite(saved.x, 0)),
            y: Math.max(0, finite(saved.y, 0)),
            rows: DEFAULT_CARD.rows,
            columns: DEFAULT_CARD.columns,
            merges: [],
            cells: {},
            flipped: saved.flipped === true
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
        cards.push(card);
    }
    return cards;
};

/** The cards as `evaluate_book` reads them. */
export const toBook = (cards: readonly Card[]): string =>
    JSON.stringify(cards.map((card) => ({
        name: card.name,
        rows: card.rows,
        columns: card.columns,
        cells: Object.entries(card.cells).map(([address, cell]) => ({ address, text: cell.text }))
    })));
