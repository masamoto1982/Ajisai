// The Sheet (spec/gui-semantics.md, Sheet): a canvas on which cards of grid
// paper stand where the author puts them, as shapes do in a drawing
// program. A card's squares merge into cells, each cell holds a value or an
// Ajisai formula, and what the canvas shows is what the cards are: there is
// no separate print or layout view to arrange.
//
// The rules are `card-model.ts`'s; this module draws them and takes the
// pointer and the keys. What a formula works out to is the interpreter's
// (`evaluate_book`), asked apart from the session, in turn with runs.

import type { AjisaiInterpreter, BookCellValue } from '../wasm-interpreter-types';
import {
    alignCards,
    arrangeApart,
    areaBetween,
    areaContains,
    cardRect,
    cellAreas,
    cellAt,
    coverMerges,
    distributeCards,
    formatAddress,
    formatArea,
    bookCards,
    isSheetName,
    mergeArea,
    newCard,
    newSheet,
    readSavedBook,
    rectHolds,
    rectsOverlap,
    renameCard,
    resizeCard,
    saveBook,
    setCellText,
    sheetNameFree,
    sizeOverlaps,
    snapRect,
    SQUARE,
    toBook,
    unmergeArea,
    type Alignment,
    type Card,
    type CellAddress,
    type CellArea,
    type SavedBook,
    type Sheet
} from './card-model';
import { createHistory } from './card-history';
import { showPopupMenu, type MenuEntry } from './menu-bar';

export interface CardCanvasCallbacks {
    /** The cards changed: they are saved with the session. */
    readonly onChanged: () => void;
    // Every call into the interpreter takes its turn with runs.
    readonly runExclusive: <T>(task: () => Promise<T>) => Promise<T>;
}

export interface CardCanvas {
    /** Work every cell out again: the dictionary its formulas call changed. */
    readonly refresh: () => void;
    readonly save: () => SavedBook;
    /** The workbook saved with the session; none saved (a first visit) starts with one sheet of one blank card. */
    readonly restore: (saved: unknown) => void;
    /** What the menus and the toolbar do, each on the selection. */
    readonly commands: CardCommands;
}

export interface CardCommands {
    readonly undo: () => void;
    readonly redo: () => void;
    readonly newCard: () => void;
    readonly newSheet: () => void;
    readonly merge: () => void;
    readonly unmerge: () => void;
    readonly clearCells: () => void;
    readonly deleteCard: () => void;
    /** Line the chosen cards up. */
    readonly align: (how: Alignment) => void;
    /** Space the chosen cards evenly. */
    readonly distribute: (axis: 'horizontal' | 'vertical') => void;
}

interface Selection {
    readonly cardId: string;
    readonly anchor: CellAddress;
    readonly focus: CellAddress;
}

const el = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className?: string,
    text?: string
): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
};

const gridArea = (area: CellArea): string =>
    `${area.row + 1} / ${area.column + 1} / span ${area.rows} / span ${area.columns}`;

// A value reads as a number when it starts as one does; numbers sit right,
// as a spreadsheet sets them.
/** How far, in pixels, a press must travel before it moves the card it took. */
const MOVE_THRESHOLD = 4;

// Tool icons, drawn as strokes in the text colour (24 × 24).
const ICONS = {
    newCard: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 8v8M8 12h8"/>',
    merge: '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M8 12h8M8 12l2-2M8 12l2 2M16 12l-2-2M16 12l-2 2"/>',
    unmerge: '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M12 5v14M10 12H6M6 12l2-2M6 12l2 2M14 12h4M18 12l-2-2M18 12l-2 2"/>',
    deleteCard: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
    add: '<path d="M12 5v14M5 12h14"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
    list: '<path d="M4 6h16M4 12h16M4 18h16"/>'
} as const;

/** A tool drawn as an icon, named for assistive technology and in its tooltip. */
const iconButton = (label: string, title: string, paths: string): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'canvas-tool';
    button.title = title;
    button.setAttribute('aria-label', label);
    button.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
    return button;
};

const looksNumeric = (text: string): boolean => /^(≈?-?[0-9]|-?[0-9])/.test(text);

export const createCardCanvas = (
    interpreter: AjisaiInterpreter,
    root: HTMLElement,
    callbacks: CardCanvasCallbacks
): CardCanvas => {
    const { onChanged: saveSession, runExclusive } = callbacks;
    // The workbook: its sheets in tab order, and the one shown.
    let sheets: Sheet[] = [];
    let active = 0;
    const sheet = (): Sheet => sheets[active]!;
    let nextId = 0;
    const makeId = (): string => `card-${(nextId += 1)}`;
    let selection: Selection | null = null;
    // The cards chosen whole, as shapes are in a drawing program: by a box
    // dragged around them, or Ctrl+click. While any are, no cell is selected.
    let picked = new Set<string>();
    // Each filled cell's value, by card id and address.
    let values = new Map<string, BookCellValue>();
    let generation = 0;
    // Undo and redo: the workbook's sheets as saved, after each change.
    const history = createHistory();
    const snapshot = (): string => JSON.stringify(saveBook(sheets, 0).sheets);
    /** A change: recorded for undo, then saved with the session. */
    const onChanged = (): void => {
        history.record(snapshot());
        paintUndo();
        saveSession();
    };

    // ── The page: a toolbar, the formula bar, and the canvas ─────────────────
    // As a spreadsheet lays it out: a row of tools with the selected card's
    // name and size, then the selection's name box and its formula, then the
    // canvas.
    root.replaceChildren();
    const toolbar = el('div', 'canvas-toolbar');
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', 'Sheet tools');
    const undoBtn = iconButton('Undo', 'Undo (Ctrl+Z)', ICONS.undo);
    const redoBtn = iconButton('Redo', 'Redo (Ctrl+Y)', ICONS.redo);
    const newCardBtn = iconButton('New card', 'Add a card of grid paper', ICONS.newCard);
    const mergeBtn = iconButton('Merge', 'Merge the selected squares into one cell', ICONS.merge);
    const unmergeBtn = iconButton('Unmerge', 'Split the selected merged cells back into squares', ICONS.unmerge);
    const formulaBar = el('div', 'canvas-formula-bar');
    const nameBox = el('output', 'canvas-name-box');
    const formula = el('input', 'canvas-formula');
    formula.type = 'text';
    formula.spellcheck = false;
    formula.autocomplete = 'off';
    formula.placeholder = 'Select a cell, then type a value or a formula';
    formula.setAttribute('aria-label', 'Formula');
    // The selected card's name and size, edited in place: the card itself
    // stays grid paper, with nothing on it but its cells.
    const field = (label: string, input: HTMLInputElement): HTMLLabelElement => {
        const wrap = el('label', 'canvas-card-field');
        wrap.append(el('span', undefined, label), input);
        return wrap;
    };
    const cardName = el('input', 'canvas-card-name');
    cardName.spellcheck = false;
    cardName.autocomplete = 'off';
    const cardRows = el('input', 'canvas-card-size');
    const cardColumns = el('input', 'canvas-card-size');
    for (const input of [cardRows, cardColumns]) {
        input.type = 'number';
        input.min = '1';
    }
    cardRows.max = '9999';
    cardColumns.max = String(26 * 27);
    const deleteCardBtn = iconButton('Delete card', 'Delete the selected card', ICONS.deleteCard);
    const message = el('div', 'canvas-message');
    message.setAttribute('aria-live', 'polite');
    const cardBar = el('div', 'canvas-card-bar');
    cardBar.append(field('Card', cardName), field('Rows', cardRows), field('Columns', cardColumns), deleteCardBtn);
    toolbar.append(undoBtn, redoBtn, el('span', 'canvas-toolbar-divider'), newCardBtn, el('span', 'canvas-toolbar-divider'), mergeBtn, unmergeBtn, el('span', 'canvas-toolbar-divider'), cardBar, message);
    const fx = el('span', 'canvas-fx', 'fx');
    fx.setAttribute('aria-hidden', 'true');
    formulaBar.append(nameBox, fx, formula);
    const scroller = el('div', 'canvas-scroll');
    scroller.tabIndex = 0;
    scroller.setAttribute('aria-label', 'Cards');
    const surface = el('div', 'canvas-surface');
    scroller.append(surface);
    // The sheets' tabs, under the canvas: add a sheet, list them all, then
    // a tab each; the shown sheet's tab opens its menu.
    const tabBar = el('div', 'canvas-tabs');
    const addSheetBtn = iconButton('Add sheet', 'Add a sheet', ICONS.add);
    const sheetListBtn = iconButton('All sheets', 'List every sheet', ICONS.list);
    const tabList = el('div', 'canvas-tab-list');
    tabList.setAttribute('role', 'tablist');
    tabList.setAttribute('aria-label', 'Sheets');
    tabBar.append(addSheetBtn, sheetListBtn, tabList);
    root.append(toolbar, formulaBar, scroller, tabBar);

    const say = (text: string): void => { message.textContent = text; };

    const findCard = (id: string | undefined): Card | undefined => sheet().cards.find((card) => card.id === id);
    const selectedCard = (): Card | undefined =>
        findCard(selection?.cardId ?? (picked.size === 1 ? [...picked][0] : undefined));
    /** The cards a card command acts on: those chosen whole, else the selected cell's, in the sheet's order. */
    const chosenCards = (): Card[] => {
        if (picked.size === 0) {
            const card = selectedCard();
            return card ? [card] : [];
        }
        return sheet().cards.filter((card) => picked.has(card.id));
    };
    const selectedArea = (): CellArea | null => {
        const card = selectedCard();
        if (!card || !selection) return null;
        return coverMerges(card, areaBetween(selection.anchor, selection.focus));
    };

    const changed = (): void => {
        onChanged();
        recompute();
    };

    // ── Working the cells out ────────────────────────────────────────────────
    const recompute = (): void => {
        // A refresh can come before the saved book is restored; there is
        // nothing to work out until it is.
        if (sheets.length === 0) return;
        const run = (generation += 1);
        // Every sheet's cards are worked out together: a formula reads a
        // card by its name from any sheet.
        const all = bookCards(sheets);
        const book = toBook(all);
        const ids = all.map((card) => card.id);
        void runExclusive(async () => interpreter.evaluate_book(book))
            .then((results) => {
                if (run !== generation) return;
                values = new Map(results.map((result) => [`${ids[result.card]}!${result.address}`, result]));
                paintValues();
            })
            .catch((error: unknown) => {
                if (run === generation) say(`The cards could not be worked out: ${String(error)}`);
            });
    };

    // Whether the square beside a cell, on the side its value runs on to, is
    // empty and unmerged, so the value may run over it.
    const roomBeside = (card: Card, cell: HTMLElement, toTheRight: boolean): boolean => {
        if (cell.classList.contains('is-merged')) return false;
        const at = { column: Number(cell.dataset.column) + (toTheRight ? 1 : -1), row: Number(cell.dataset.row) };
        if (at.column < 0 || at.column >= card.columns) return false;
        const area = cellAt(card, at);
        return area.columns === 1 && area.rows === 1 && card.cells[formatAddress(at)] === undefined;
    };

    const paintValues = (): void => {
        for (const cell of surface.querySelectorAll<HTMLElement>('.card-cell')) {
            const card = findCard(cell.dataset.card);
            const address = cell.dataset.address ?? '';
            const shown = cell.firstElementChild as HTMLElement | null;
            if (!card || !shown) continue;
            const result = values.get(`${card.id}!${address}`);
            const hasText = card.cells[address] !== undefined;
            cell.classList.toggle('is-error', result?.error !== undefined);
            if (!hasText || !result) {
                shown.textContent = '';
                cell.removeAttribute('title');
                cell.classList.remove('is-number');
            } else if (result.error !== undefined) {
                shown.textContent = '!';
                cell.title = result.error;
                cell.classList.remove('is-number');
            } else {
                shown.textContent = result.value;
                cell.title = result.value.startsWith('≈') ? result.exact : '';
                cell.classList.toggle('is-number', looksNumeric(result.value));
            }
            const filled = hasText && result !== undefined && result.error === undefined;
            // A number runs left when it can and right otherwise, text right.
            const number = cell.classList.contains('is-number');
            const left = filled && number && roomBeside(card, cell, false);
            const right = filled && !left && roomBeside(card, cell, true);
            cell.classList.toggle('spills', left || right);
            cell.classList.toggle('spills-right', right);
        }
        paintFormulaBar();
    };

    // ── Drawing ──────────────────────────────────────────────────────────────
    const sizeSurface = (): void => {
        let width = 0;
        let height = 0;
        for (const card of sheet().cards) {
            const rect = cardRect(card);
            width = Math.max(width, rect.x + Math.max(rect.width, 240));
            height = Math.max(height, rect.y + Math.max(rect.height, 200));
        }
        surface.style.width = `${width + 20 * SQUARE}px`;
        surface.style.height = `${height + 12 * SQUARE}px`;
    };

    const frontOf = (card: Card): HTMLElement => {
        const grid = el('div', 'card-grid');
        grid.style.gridTemplateColumns = `repeat(${card.columns}, ${SQUARE}px)`;
        grid.style.gridTemplateRows = `repeat(${card.rows}, ${SQUARE}px)`;
        for (const area of cellAreas(card)) {
            const cell = el('div', 'card-cell');
            const address = formatAddress(area);
            cell.dataset.card = card.id;
            cell.dataset.address = address;
            cell.dataset.column = String(area.column);
            cell.dataset.row = String(area.row);
            cell.style.gridArea = gridArea(area);
            if (area.columns > 1 || area.rows > 1) cell.classList.add('is-merged');
            cell.append(el('span', 'card-cell-value'));
            grid.append(cell);
        }
        const area = selection?.cardId === card.id ? selectedArea() : null;
        if (area) {
            const mark = el('div', 'card-selection');
            mark.style.gridArea = gridArea(area);
            grid.append(mark);
        }
        return grid;
    };

    const cardElement = (card: Card): HTMLElement => {
        const element = el('div', 'card');
        element.dataset.card = card.id;
        element.style.left = `${card.x}px`;
        element.style.top = `${card.y}px`;
        element.append(frontOf(card));
        // A selected card is marked outside its edge, never inside: a ring of
        // the header's moving gradient and handles at its corners and edge
        // midpoints, so its cells keep their own colours.
        if (selection?.cardId === card.id || picked.has(card.id)) {
            element.classList.add('is-active');
            element.append(el('div', 'card-ring'));
            for (const at of ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se']) {
                const handle = el('div', 'card-handle');
                handle.dataset.at = at;
                element.append(handle);
            }
        }
        return element;
    };

    const draw = (): void => {
        surface.replaceChildren(...sheet().cards.map(cardElement));
        paintTabs();
        sizeSurface();
        paintValues();
        paintCardBar();
    };

    // ── The selected card's name and size ───────────────────────────────────
    const paintCardBar = (): void => {
        const card = selectedCard();
        for (const control of [cardName, cardRows, cardColumns, deleteCardBtn]) control.disabled = !card;
        const fill = (input: HTMLInputElement, value: string): void => {
            if (document.activeElement !== input) input.value = value;
        };
        fill(cardName, card?.name ?? '');
        fill(cardRows, card ? String(card.rows) : '');
        fill(cardColumns, card ? String(card.columns) : '');
    };

    const commitName = (): void => {
        const card = selectedCard();
        if (!card) return;
        const name = cardName.value.trim();
        if (name === card.name) return;
        if (!renameCard(bookCards(sheets), card, name)) {
            say(`'${name}' cannot name a card: use one word with no . or :, not shaped like an address, and not the name of another card.`);
            cardName.value = card.name;
            return;
        }
        say('');
        draw();
        changed();
    };

    const commitSize = (): void => {
        const card = selectedCard();
        if (!card) return;
        const rows = Number(cardRows.value);
        const columns = Number(cardColumns.value);
        if (!Number.isFinite(rows) || !Number.isFinite(columns) || rows < 1 || columns < 1) {
            cardRows.value = String(card.rows);
            cardColumns.value = String(card.columns);
            return;
        }
        if (rows === card.rows && columns === card.columns) return;
        if (sizeOverlaps(sheet().cards, card, rows, columns)) {
            cardRows.value = String(card.rows);
            cardColumns.value = String(card.columns);
            say(`${card.name} cannot grow to ${rows} × ${columns}: it would lie over another card.`);
            return;
        }
        say('');
        resizeCard(card, rows, columns);
        if (selection && (selection.anchor.row >= card.rows || selection.anchor.column >= card.columns
            || selection.focus.row >= card.rows || selection.focus.column >= card.columns)) {
            selection = { cardId: card.id, anchor: { column: 0, row: 0 }, focus: { column: 0, row: 0 } };
        }
        draw();
        changed();
    };

    cardName.addEventListener('change', commitName);
    cardRows.addEventListener('change', commitSize);
    cardColumns.addEventListener('change', commitSize);
    for (const input of [cardName, cardRows, cardColumns]) {
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                input.blur();
                scroller.focus({ preventScroll: true });
            } else if (event.key === 'Escape') {
                event.preventDefault();
                const card = selectedCard();
                input.value = !card ? '' : input === cardName ? card.name
                    : String(input === cardRows ? card.rows : card.columns);
                scroller.focus({ preventScroll: true });
            }
        });
    }
    const deleteCard = (): void => {
        const gone = chosenCards();
        if (gone.length === 0) return;
        sheet().cards = sheet().cards.filter((other) => !gone.includes(other));
        selection = null;
        picked = new Set();
        const names = gone.map((card) => card.name).join(', ');
        say(`Deleted ${names}; a formula that read ${gone.length === 1 ? 'it' : 'them'} now says so.`);
        draw();
        changed();
    };
    deleteCardBtn.addEventListener('click', deleteCard);

    // ── The formula bar ──────────────────────────────────────────────────────
    const paintFormulaBar = (): void => {
        const card = selectedCard();
        const area = selectedArea();
        // A phone shows the formula bar only while there is a cell to edit.
        root.classList.toggle('has-selection', Boolean(card && area && selection));
        if (!card || !area || !selection) {
            nameBox.textContent = '';
            if (document.activeElement !== formula) formula.value = '';
            formula.disabled = true;
            return;
        }
        formula.disabled = false;
        nameBox.textContent = `${card.name}.${formatArea(area)}`;
        if (document.activeElement !== formula) {
            formula.value = card.cells[formatAddress(cellAt(card, selection.anchor))]?.text ?? '';
        }
    };

    const writeCell = (card: Card, at: CellAddress, text: string): void => {
        const before = card.cells[formatAddress(cellAt(card, at))]?.text ?? '';
        if (before === text) return;
        setCellText(card, at, text);
        changed();
    };

    formula.addEventListener('keydown', (event) => {
        const card = selectedCard();
        if (!card || !selection) return;
        if (event.key === 'Enter') {
            event.preventDefault();
            writeCell(card, selection.anchor, formula.value);
            scroller.focus();
            moveSelection(0, 1, false);
        } else if (event.key === 'Escape') {
            event.preventDefault();
            formula.value = card.cells[formatAddress(cellAt(card, selection.anchor))]?.text ?? '';
            scroller.focus();
        }
    });
    formula.addEventListener('change', () => {
        const card = selectedCard();
        if (card && selection) writeCell(card, selection.anchor, formula.value);
    });

    // ── Selecting and editing cells ──────────────────────────────────────────
    const select = (next: Selection | null): void => {
        selection = next;
        picked = new Set();
        draw();
    };

    /** Chooses `cards` whole, leaving no cell selected. */
    const pick = (cards: readonly Card[]): void => {
        editor?.blur();
        selection = null;
        picked = new Set(cards.map((card) => card.id));
        draw();
    };

    const moveSelection = (columns: number, rows: number, extend: boolean): void => {
        const card = selectedCard();
        if (!card || !selection) return;
        // From the edge of the cell the move leaves, so a merged cell is
        // stepped over whole.
        const from = cellAt(card, selection.focus);
        const column = columns > 0 ? from.column + from.columns : columns < 0 ? from.column - 1 : selection.focus.column;
        const row = rows > 0 ? from.row + from.rows : rows < 0 ? from.row - 1 : selection.focus.row;
        const focus = {
            column: Math.min(Math.max(column, 0), card.columns - 1),
            row: Math.min(Math.max(row, 0), card.rows - 1)
        };
        select({ cardId: card.id, anchor: extend ? selection.anchor : focus, focus });
    };

    let editor: HTMLInputElement | null = null;

    const startEdit = (initial?: string): void => {
        const card = selectedCard();
        if (!card || !selection) return;
        const area = cellAt(card, selection.anchor);
        const grid = surface.querySelector<HTMLElement>(`.card[data-card="${card.id}"] .card-grid`);
        if (!grid) return;
        const input = el('input', 'card-cell-editor');
        input.style.gridArea = gridArea(area);
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.value = initial ?? card.cells[formatAddress(area)]?.text ?? '';
        grid.append(input);
        editor = input;
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
        let finished = false;
        const finish = (commit: boolean, move: [number, number] | null): void => {
            if (finished) return;
            finished = true;
            editor = null;
            if (commit) writeCell(card, area, input.value);
            input.remove();
            scroller.focus();
            if (move) moveSelection(move[0], move[1], false);
            else draw();
        };
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter') {
                event.preventDefault();
                finish(true, [0, event.shiftKey ? -1 : 1]);
            } else if (event.key === 'Tab') {
                event.preventDefault();
                finish(true, [event.shiftKey ? -1 : 1, 0]);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                finish(false, null);
            }
            event.stopPropagation();
        });
        input.addEventListener('input', () => { formula.value = input.value; });
        input.addEventListener('blur', () => finish(true, null));
    };

    const clearSelected = (): void => {
        const card = selectedCard();
        const area = selectedArea();
        if (!card || !area) return;
        let any = false;
        for (const cell of cellAreas(card)) {
            const address = formatAddress(cell);
            if (areaContains(area, cell) && card.cells[address]) {
                delete card.cells[address];
                any = true;
            }
        }
        if (any) changed();
    };

    scroller.addEventListener('keydown', (event) => {
        if (editor || event.target !== scroller) return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (!selection) {
            if (picked.size === 0) return;
            if (event.key === 'Delete' || event.key === 'Backspace') {
                event.preventDefault();
                deleteCard();
            } else if (event.key === 'Escape') {
                pick([]);
            }
            return;
        }
        const moves: Record<string, [number, number]> = {
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0]
        };
        const move = moves[event.key];
        if (move) {
            event.preventDefault();
            moveSelection(move[0], move[1], event.shiftKey);
        } else if (event.key === 'Enter' || event.key === 'F2') {
            event.preventDefault();
            startEdit();
        } else if (event.key === 'Tab') {
            event.preventDefault();
            moveSelection(event.shiftKey ? -1 : 1, 0, false);
        } else if (event.key === 'Delete' || event.key === 'Backspace') {
            event.preventDefault();
            clearSelected();
        } else if (event.key === 'Escape') {
            select(null);
        } else if (event.key.length === 1) {
            event.preventDefault();
            startEdit(event.key);
        }
    });

    const cellUnder = (x: number, y: number): { card: Card; at: CellAddress } | null => {
        const target = document.elementFromPoint(x, y)?.closest<HTMLElement>('.card-cell');
        const card = findCard(target?.dataset.card);
        if (!card || !target) return null;
        return { card, at: { column: Number(target.dataset.column), row: Number(target.dataset.row) } };
    };

    /** Where a pointer is on the canvas surface. */
    const surfacePoint = (event: PointerEvent): { x: number; y: number } => {
        const box = surface.getBoundingClientRect();
        return { x: event.clientX - box.left, y: event.clientY - box.top };
    };

    /** Follows a press until it is let go: `move` for each move, `up` with whether it travelled past the threshold. */
    const follow = (
        event: PointerEvent,
        move: (moved: PointerEvent, travelled: boolean) => void,
        up: (travelled: boolean, last: PointerEvent) => void
    ): void => {
        let travelled = false;
        const onMove = (moved: PointerEvent): void => {
            if (!travelled && Math.hypot(moved.clientX - event.clientX, moved.clientY - event.clientY) < MOVE_THRESHOLD) return;
            travelled = true;
            move(moved, travelled);
        };
        const onUp = (last: PointerEvent): void => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            up(travelled, last);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    };

    // The right button opens the arrange menu when it is let go, wherever the
    // platform would open its own, so a drag with it can choose cards first.
    surface.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        // A long press on a touch screen has no button to let go.
        if ((event as PointerEvent).pointerType === 'touch' || lastPressWasTouch) {
            const hit = cellUnder(event.clientX, event.clientY);
            if (hit && !picked.has(hit.card.id)) pick([hit.card]);
            openArrangeMenu({ x: event.clientX, y: event.clientY });
        }
    });
    let lastPressWasTouch = false;

    surface.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 && event.button !== 2) return;
        lastPressWasTouch = event.pointerType === 'touch';
        // A press elsewhere finishes the edit in progress first.
        editor?.blur();
        const right = event.button === 2;
        const hit = cellUnder(event.clientX, event.clientY);
        if (!hit) {
            // On a touch screen a drag over the empty canvas scrolls it.
            if (event.pointerType === 'touch') {
                select(null);
                return;
            }
            event.preventDefault();
            scroller.focus({ preventScroll: true });
            startBand(event);
            return;
        }
        event.preventDefault();
        scroller.focus({ preventScroll: true });
        const card = hit.card;
        if (right) {
            // A right-click on a card not yet chosen chooses it alone.
            if (!picked.has(card.id) && selection?.cardId !== card.id) pick([card]);
            follow(event, () => {}, (_travelled, last) => openArrangeMenu({ x: last.clientX, y: last.clientY }));
            return;
        }
        if (event.ctrlKey || event.metaKey) {
            // Ctrl+click adds a card to the chosen, or takes it out.
            const next = new Set(picked);
            if (selection && next.size === 0) next.add(selection.cardId);
            if (next.has(card.id)) next.delete(card.id);
            else next.add(card.id);
            pick(sheet().cards.filter((each) => next.has(each.id)));
            return;
        }
        const startX = event.clientX;
        const startY = event.clientY;
        if (picked.has(card.id) && picked.size > 1) {
            // A press on one of several chosen cards moves them all; let go
            // without moving, it selects the cell instead.
            let moving: ((move: PointerEvent | null) => void) | null = null;
            follow(event, (move) => {
                moving ??= startMove(chosenCards(), card, startX, startY);
                moving(move);
            }, (travelled) => {
                if (moving) moving(null);
                if (!travelled) select({ cardId: card.id, anchor: hit.at, focus: hit.at });
            });
            return;
        }
        const extend = event.shiftKey && selection?.cardId === card.id;
        select({ cardId: card.id, anchor: extend && selection ? selection.anchor : hit.at, focus: hit.at });
        // A card is taken by any of its cells, as a shape is in a drawing
        // program: a press selects the cell, and moving on from it moves the
        // card. With Shift held, dragging selects the rectangle between.
        let moving: ((move: PointerEvent | null) => void) | null = null;
        follow(event, (move) => {
            if (!event.shiftKey) {
                moving ??= startMove([card], card, startX, startY);
                moving(move);
                return;
            }
            const over = cellUnder(move.clientX, move.clientY);
            if (!over || over.card.id !== card.id || !selection) return;
            if (over.at.column === selection.focus.column && over.at.row === selection.focus.row) return;
            select({ ...selection, focus: over.at });
        }, () => moving?.(null));
    });

    /**
     * A drag over the empty canvas draws a box and chooses the cards wholly
     * inside it, with either button, as a drawing program does; a click there
     * with the left button chooses nothing, and with the right opens the
     * arrange menu for the cards already chosen.
     */
    const startBand = (event: PointerEvent): void => {
        const from = surfacePoint(event);
        const band = el('div', 'canvas-band');
        const boxTo = (to: { x: number; y: number }) => ({
            x: Math.min(from.x, to.x),
            y: Math.min(from.y, to.y),
            width: Math.abs(to.x - from.x),
            height: Math.abs(to.y - from.y)
        });
        follow(event, (move) => {
            const box = boxTo(surfacePoint(move));
            if (!band.isConnected) surface.append(band);
            Object.assign(band.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, height: `${box.height}px` });
        }, (travelled, last) => {
            band.remove();
            if (travelled) {
                const box = boxTo(surfacePoint(last));
                pick(sheet().cards.filter((card) => rectHolds(box, cardRect(card))));
            } else if (event.button === 2) {
                openArrangeMenu({ x: last.clientX, y: last.clientY });
            } else {
                select(null);
            }
        });
    };

    surface.addEventListener('dblclick', (event) => {
        if (cellUnder(event.clientX, event.clientY)) startEdit();
    });

    // ── Moving cards ─────────────────────────────────────────────────────────
    /**
     * Starts moving `cards` together, `lead` taken at (`startX`, `startY`):
     * the answer follows the pointer with each move it is given and puts the
     * cards down when given `null`. The lead comes to rest on the grid, and
     * the rest keep their places beside it. Cards never lie over one
     * another: over another card they are marked, and let go there they go
     * back where they were.
     */
    const startMove = (cards: readonly Card[], lead: Card, startX: number, startY: number): ((move: PointerEvent | null) => void) => {
        const origins = cards.map((card) => ({ x: card.x, y: card.y }));
        const elements = cards.map((card) => surface.querySelector<HTMLElement>(`.card[data-card="${card.id}"]`));
        for (const element of elements) element?.classList.add('is-moving');
        // No card goes past the canvas's top or left edge.
        const least = { x: Math.min(...origins.map((o) => o.x)), y: Math.min(...origins.map((o) => o.y)) };
        const others = sheet().cards.filter((other) => !cards.includes(other)).map(cardRect);
        let shift = { x: 0, y: 0 };
        let blocked = false;
        return (move: PointerEvent | null): void => {
            if (move) {
                const at = snapRect({ ...cardRect(lead), x: lead.x + move.clientX - startX, y: lead.y + move.clientY - startY });
                shift = { x: Math.max(at.x - lead.x, -least.x), y: Math.max(at.y - lead.y, -least.y) };
                blocked = cards.some((card) => {
                    const rect = { ...cardRect(card), x: card.x + shift.x, y: card.y + shift.y };
                    return others.some((other) => rectsOverlap(rect, other));
                });
                elements.forEach((element, index) => {
                    if (!element) return;
                    element.style.left = `${origins[index]!.x + shift.x}px`;
                    element.style.top = `${origins[index]!.y + shift.y}px`;
                    element.classList.toggle('is-blocked', blocked);
                });
                return;
            }
            for (const element of elements) element?.classList.remove('is-moving', 'is-blocked');
            if (blocked) {
                elements.forEach((element, index) => {
                    if (!element) return;
                    element.style.left = `${origins[index]!.x}px`;
                    element.style.top = `${origins[index]!.y}px`;
                });
                say('Cards cannot overlap: drop a card where it lies over no other.');
                return;
            }
            say('');
            if (shift.x === 0 && shift.y === 0) return;
            cards.forEach((card, index) => {
                card.x = origins[index]!.x + shift.x;
                card.y = origins[index]!.y + shift.y;
            });
            sizeSurface();
            onChanged();
        };
    };

    // ── Arranging cards ──────────────────────────────────────────────────────
    /** Keeps an arrangement only if it leaves every card clear of every other. */
    const arranged = (cards: readonly Card[], arrange: () => boolean): void => {
        const outcome = arrangeApart(sheet().cards, arrange);
        if (outcome === 'overlap') {
            say(`The ${cards.length} cards cannot be arranged so: some would lie over another card.`);
            return;
        }
        if (outcome === 'unchanged') return;
        say('');
        draw();
        onChanged();
    };
    const align = (how: Alignment): void => {
        const cards = chosenCards();
        if (cards.length < 2) {
            say('Choose two or more cards to align: drag a box around them on the empty canvas, or Ctrl+click each.');
            return;
        }
        arranged(cards, () => alignCards(cards, how));
    };
    const distribute = (axis: 'horizontal' | 'vertical'): void => {
        const cards = chosenCards();
        if (cards.length < 3) {
            say('Choose three or more cards to space evenly: drag a box around them on the empty canvas, or Ctrl+click each.');
            return;
        }
        arranged(cards, () => distributeCards(cards, axis));
    };
    /** The right-click menu: align, space evenly, delete, as far as the chosen cards allow. */
    const openArrangeMenu = (at: { x: number; y: number }): void => {
        const count = chosenCards().length;
        if (count === 0) return;
        const entries: MenuEntry[] = [];
        if (count >= 2) {
            entries.push(
                { label: 'Align left edges', run: () => align('left') },
                { label: 'Align centres', run: () => align('center') },
                { label: 'Align right edges', run: () => align('right') },
                'separator',
                { label: 'Align top edges', run: () => align('top') },
                { label: 'Align middles', run: () => align('middle') },
                { label: 'Align bottom edges', run: () => align('bottom') },
                'separator'
            );
        }
        if (count >= 3) {
            entries.push(
                { label: 'Space evenly across', run: () => distribute('horizontal') },
                { label: 'Space evenly down', run: () => distribute('vertical') },
                'separator'
            );
        }
        entries.push({ label: count === 1 ? 'Delete card' : `Delete ${count} cards`, run: deleteCard });
        showPopupMenu(at, 'Arrange', entries);
    };

    // ── Undo and redo ────────────────────────────────────────────────────────
    function paintUndo(): void {
        undoBtn.disabled = !history.canUndo();
        redoBtn.disabled = !history.canRedo();
    }

    /**
     * Puts the workbook back as `state` holds it, showing the first sheet the
     * step changed, so an undo is never out of sight.
     */
    const applyState = (state: string | null): void => {
        if (state === null) return;
        editor?.blur();
        const before = saveBook(sheets, 0).sheets.map((each) => JSON.stringify(each));
        const target = JSON.parse(state) as unknown[];
        const changedAt = target.findIndex((each, index) => JSON.stringify(each) !== before[index]);
        ({ sheets } = readSavedBook({ sheets: target, active: 0 }, makeId));
        active = Math.min(changedAt === -1 ? active : changedAt, sheets.length - 1);
        selection = null;
        picked = new Set();
        say('');
        draw();
        recompute();
        paintUndo();
        saveSession();
    };
    const undo = (): void => applyState(history.undo());
    const redo = (): void => applyState(history.redo());
    undoBtn.addEventListener('click', undo);
    redoBtn.addEventListener('click', redo);
    // Ctrl+Z and Ctrl+Y (Ctrl+Shift+Z too) anywhere on the Sheet but in a
    // field, which keeps its own undo for the text being typed.
    root.addEventListener('keydown', (event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        const target = event.target as HTMLElement;
        if (target.closest('input, textarea, [contenteditable="true"]')) return;
        const key = event.key.toLowerCase();
        if (key === 'z' && !event.shiftKey) undo();
        else if (key === 'y' || (key === 'z' && event.shiftKey)) redo();
        else return;
        event.preventDefault();
    });

    // ── Sheets and their tabs ────────────────────────────────────────────────
    const showSheetAt = (index: number): void => {
        if (index === active) return;
        editor?.blur();
        active = index;
        selection = null;
        picked = new Set();
        say('');
        draw();
        scroller.scrollTo({ left: 0, top: 0 });
        onChanged();
    };

    const addSheet = (): void => {
        sheets.push(newSheet(sheets, makeId));
        showSheetAt(sheets.length - 1);
        changed();
    };

    const renameSheetAt = (index: number, tab: HTMLElement): void => {
        const target = sheets[index];
        const label = tab.querySelector('.canvas-tab-name');
        if (!target || !label) return;
        const input = el('input', 'canvas-tab-input');
        input.value = target.name;
        input.setAttribute('aria-label', 'Sheet name');
        input.maxLength = 40;
        label.replaceWith(input);
        input.focus();
        input.select();
        let done = false;
        const finish = (keep: boolean): void => {
            if (done) return;
            done = true;
            const name = input.value.trim();
            if (keep && name !== target.name) {
                if (isSheetName(name) && sheetNameFree(sheets, target, name)) {
                    target.name = name;
                    say('');
                    onChanged();
                } else {
                    say(`'${name}' cannot name a sheet: use 1 to 40 characters that no other sheet's name has.`);
                }
            }
            paintTabs();
        };
        input.addEventListener('keydown', (event) => {
            event.stopPropagation();
            if (event.key === 'Enter') finish(true);
            else if (event.key === 'Escape') finish(false);
        });
        input.addEventListener('blur', () => finish(true));
        input.addEventListener('click', (event) => event.stopPropagation());
    };

    const deleteSheet = (): void => {
        if (sheets.length < 2) return;
        const gone = sheet();
        const count = gone.cards.length;
        if (count > 0 && !window.confirm(`Delete ${gone.name} and its ${count} card${count === 1 ? '' : 's'}? A formula that reads them will say so.`)) return;
        sheets.splice(active, 1);
        active = Math.min(active, sheets.length - 1);
        selection = null;
        say(`Deleted ${gone.name}.`);
        draw();
        changed();
    };

    const openSheetMenu = (tab: HTMLElement): void => {
        showPopupMenu(tab, 'Sheet', [
            { label: 'Rename', run: () => renameSheetAt(active, tab) },
            ...(sheets.length > 1 ? [{ label: 'Delete', run: deleteSheet }] : [])
        ]);
    };

    function paintTabs(): void {
        tabList.replaceChildren(...sheets.map((each, index) => {
            const tab = el('button', 'canvas-tab');
            tab.type = 'button';
            tab.setAttribute('role', 'tab');
            tab.setAttribute('aria-selected', String(index === active));
            tab.append(el('span', 'canvas-tab-name', each.name));
            if (index === active) {
                const caret = el('span', 'canvas-tab-caret', '▾');
                caret.setAttribute('aria-hidden', 'true');
                tab.append(caret);
                caret.addEventListener('click', (event) => {
                    event.stopPropagation();
                    openSheetMenu(tab);
                });
                tab.title = 'Double-click to rename; ▾ opens the sheet\'s menu';
            }
            tab.addEventListener('click', () => showSheetAt(index));
            tab.addEventListener('keydown', (event) => {
                if (index === active && (event.key === 'Enter' || event.key === ' ')) {
                    event.preventDefault();
                    openSheetMenu(tab);
                }
            });
            tab.addEventListener('dblclick', () => {
                if (index === active) renameSheetAt(index, tab);
            });
            tab.addEventListener('contextmenu', (event) => {
                event.preventDefault();
                showSheetAt(index);
                const shown = tabList.children[index];
                if (shown instanceof HTMLElement) openSheetMenu(shown);
            });
            return tab;
        }));
    }

    addSheetBtn.addEventListener('click', addSheet);
    sheetListBtn.addEventListener('click', () => {
        showPopupMenu(sheetListBtn, 'All sheets', sheets.map((each, index) => ({
            label: index === active ? `${each.name} ✓` : each.name,
            run: () => showSheetAt(index)
        })));
    });

    // ── The toolbar ──────────────────────────────────────────────────────────
    const addCard = (): void => {
        say('');
        const card = newCard(sheet().cards, makeId(), bookCards(sheets));
        sheet().cards.push(card);
        selection = { cardId: card.id, anchor: { column: 0, row: 0 }, focus: { column: 0, row: 0 } };
        picked = new Set();
        draw();
        changed();
        surface.querySelector(`.card[data-card="${card.id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        scroller.focus({ preventScroll: true });
    };
    const merge = (): void => {
        const card = selectedCard();
        const area = selectedArea();
        if (!card || !area || (area.columns === 1 && area.rows === 1)) {
            say('Select two or more squares to merge: Shift+drag across them, or Shift+click the far corner.');
            return;
        }
        mergeArea(card, area);
        selection = { cardId: card.id, anchor: area, focus: area };
        draw();
        changed();
        scroller.focus({ preventScroll: true });
    };
    const unmerge = (): void => {
        const card = selectedCard();
        const area = selectedArea();
        if (!card || !area) return;
        unmergeArea(card, area);
        draw();
        changed();
        scroller.focus({ preventScroll: true });
    };
    newCardBtn.addEventListener('click', addCard);
    mergeBtn.addEventListener('click', merge);
    unmergeBtn.addEventListener('click', unmerge);

    return {
        refresh: () => recompute(),
        save: () => saveBook(sheets, active),
        restore: (saved) => {
            ({ sheets, active } = readSavedBook(saved, makeId));
            history.reset(snapshot());
            paintUndo();
            selection = null;
            draw();
            recompute();
        },
        commands: { undo, redo, newCard: addCard, newSheet: addSheet, merge, unmerge, clearCells: clearSelected, deleteCard, align, distribute }
    };
};
