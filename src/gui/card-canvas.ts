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
    areaBetween,
    areaContains,
    cardRect,
    cellAreas,
    cellAt,
    coverMerges,
    formatAddress,
    formatArea,
    mergeArea,
    newCard,
    readSavedCards,
    renameCard,
    resizeCard,
    saveCards,
    setCellText,
    sizeOverlaps,
    snapRect,
    SQUARE,
    toBook,
    unmergeArea,
    type Card,
    type CellAddress,
    type CellArea,
    type Guide,
    type SavedCard
} from './card-model';

export interface CardCanvasCallbacks {
    /** The cards changed: they are saved with the session. */
    readonly onChanged: () => void;
    /** The Console control: Input, Output, Stack and Dictionary again. */
    readonly onConsole: () => void;
    // Every call into the interpreter takes its turn with runs.
    readonly runExclusive: <T>(task: () => Promise<T>) => Promise<T>;
}

export interface CardCanvas {
    /** Work every cell out again: the dictionary its formulas call changed. */
    readonly refresh: () => void;
    readonly save: () => SavedCard[];
    /** Cards saved with the session; none saved (a first visit) starts with one blank card. */
    readonly restore: (saved: unknown) => void;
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

const looksNumeric = (text: string): boolean => /^(≈?-?[0-9]|-?[0-9])/.test(text);

export const createCardCanvas = (
    interpreter: AjisaiInterpreter,
    root: HTMLElement,
    callbacks: CardCanvasCallbacks
): CardCanvas => {
    const { onChanged, onConsole, runExclusive } = callbacks;
    let cards: Card[] = [];
    let nextId = 0;
    const makeId = (): string => `card-${(nextId += 1)}`;
    let selection: Selection | null = null;
    // Each filled cell's value, by card id and address.
    let values = new Map<string, BookCellValue>();
    let generation = 0;

    // ── The page: a toolbar with the formula bar, and the canvas ────────────
    root.replaceChildren();
    const toolbar = el('div', 'canvas-toolbar');
    const newCardBtn = el('button', 'btn', 'New card');
    const mergeBtn = el('button', 'btn', 'Merge');
    const unmergeBtn = el('button', 'btn', 'Unmerge');
    const nameBox = el('output', 'canvas-name-box');
    const formula = el('input', 'canvas-formula');
    const consoleBtn = el('button', 'btn canvas-console-btn', 'Console');
    for (const button of [newCardBtn, mergeBtn, unmergeBtn, consoleBtn]) button.type = 'button';
    newCardBtn.title = 'Add a card of grid paper';
    mergeBtn.title = 'Merge the selected squares into one cell';
    unmergeBtn.title = 'Split the selected merged cells back into squares';
    consoleBtn.title = 'Show Input, Output, Stack and Dictionary';
    formula.type = 'text';
    formula.spellcheck = false;
    formula.autocomplete = 'off';
    formula.placeholder = 'Select a cell, then type a value or a formula';
    formula.setAttribute('aria-label', 'Formula');
    // The selected card's name and size, edited in place: the card itself
    // stays grid paper, with nothing on it but its cells.
    const cardBar = el('div', 'canvas-card-bar');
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
    const deleteCardBtn = el('button', 'btn', 'Delete card');
    deleteCardBtn.type = 'button';
    const message = el('div', 'canvas-message');
    message.setAttribute('aria-live', 'polite');
    cardBar.append(field('Card', cardName), field('Rows', cardRows), field('Columns', cardColumns), deleteCardBtn, message);
    toolbar.append(newCardBtn, mergeBtn, unmergeBtn, nameBox, formula, consoleBtn);
    const scroller = el('div', 'canvas-scroll');
    scroller.tabIndex = 0;
    scroller.setAttribute('aria-label', 'Cards');
    const surface = el('div', 'canvas-surface');
    scroller.append(surface);
    root.append(toolbar, cardBar, scroller);

    const say = (text: string): void => { message.textContent = text; };

    const findCard = (id: string | undefined): Card | undefined => cards.find((card) => card.id === id);
    const selectedCard = (): Card | undefined => findCard(selection?.cardId);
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
        const run = (generation += 1);
        const book = toBook(cards);
        const ids = cards.map((card) => card.id);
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
    const guidesLayer = el('div', 'canvas-guides');

    const drawGuides = (guides: readonly Guide[]): void => {
        guidesLayer.replaceChildren(...guides.map((guide) => {
            const line = el('div', `canvas-guide canvas-guide-${guide.axis}`);
            if (guide.axis === 'x') {
                Object.assign(line.style, { left: `${guide.at}px`, top: `${guide.from}px`, height: `${guide.to - guide.from}px` });
            } else {
                Object.assign(line.style, { top: `${guide.at}px`, left: `${guide.from}px`, width: `${guide.to - guide.from}px` });
            }
            return line;
        }));
    };

    const sizeSurface = (): void => {
        let width = 0;
        let height = 0;
        for (const card of cards) {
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
            const mark = el('div', 'card-selection utsuroi');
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
        return element;
    };

    const draw = (): void => {
        surface.replaceChildren(...cards.map(cardElement), guidesLayer);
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
        if (!renameCard(cards, card, name)) {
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
        if (sizeOverlaps(cards, card, rows, columns)) {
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
    deleteCardBtn.addEventListener('click', () => {
        const card = selectedCard();
        if (!card) return;
        cards = cards.filter((other) => other !== card);
        selection = null;
        say(`Deleted ${card.name}; a formula that read it now says so.`);
        draw();
        changed();
    });

    // ── The formula bar ──────────────────────────────────────────────────────
    const paintFormulaBar = (): void => {
        const card = selectedCard();
        const area = selectedArea();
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
        if (editor || event.target !== scroller || !selection) return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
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

    surface.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        // A press elsewhere finishes the edit in progress first.
        editor?.blur();
        const target = event.target as HTMLElement;
        const hit = cellUnder(event.clientX, event.clientY);
        if (!hit) {
            if (!target.closest('.card')) select(null);
            return;
        }
        event.preventDefault();
        scroller.focus({ preventScroll: true });
        const extend = event.shiftKey && selection?.cardId === hit.card.id;
        select({ cardId: hit.card.id, anchor: extend && selection ? selection.anchor : hit.at, focus: hit.at });
        // A card is taken by any of its cells, as a shape is in a drawing
        // program: a press selects the cell, and moving on from it moves the
        // card. With Shift held, dragging selects the rectangle between.
        const startX = event.clientX;
        const startY = event.clientY;
        let moving: ((move: PointerEvent | null) => void) | null = null;
        const onMove = (move: PointerEvent): void => {
            if (moving) {
                moving(move);
                return;
            }
            if (!event.shiftKey) {
                if (Math.hypot(move.clientX - startX, move.clientY - startY) < MOVE_THRESHOLD) return;
                const element = surface.querySelector<HTMLElement>(`.card[data-card="${hit.card.id}"]`);
                if (!element) return;
                moving = startMove(hit.card, element, startX, startY);
                moving(move);
                return;
            }
            const over = cellUnder(move.clientX, move.clientY);
            if (!over || over.card.id !== hit.card.id || !selection) return;
            if (over.at.column === selection.focus.column && over.at.row === selection.focus.row) return;
            select({ ...selection, focus: over.at });
        };
        const onUp = (): void => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            moving?.(null);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
    });

    surface.addEventListener('dblclick', (event) => {
        if (cellUnder(event.clientX, event.clientY)) startEdit();
    });

    // ── Moving cards ─────────────────────────────────────────────────────────
    /**
     * Starts moving `card`, taken at (`startX`, `startY`): the answer follows
     * the pointer with each move it is given and puts the card down when
     * given `null`.
     */
    const startMove = (card: Card, element: HTMLElement, startX: number, startY: number): ((move: PointerEvent | null) => void) => {
        const origin = { x: card.x, y: card.y };
        const others = cards.filter((other) => other !== card).map(cardRect);
        element.classList.add('is-moving');
        let placed = origin;
        let blocked = false;
        return (move: PointerEvent | null): void => {
            if (move) {
                const at = { ...cardRect(card), x: origin.x + move.clientX - startX, y: origin.y + move.clientY - startY };
                const snapped = snapRect(at, others);
                // A card over another is shown where it would go, marked, and
                // goes back where it was if let go there.
                blocked = snapped.overlaps;
                placed = { x: snapped.x, y: snapped.y };
                element.style.left = `${placed.x}px`;
                element.style.top = `${placed.y}px`;
                element.classList.toggle('is-blocked', blocked);
                drawGuides(blocked ? [] : snapped.guides);
                return;
            }
            element.classList.remove('is-moving', 'is-blocked');
            drawGuides([]);
            if (blocked) {
                element.style.left = `${origin.x}px`;
                element.style.top = `${origin.y}px`;
                say('Cards cannot overlap: drop a card where it lies over no other.');
                return;
            }
            say('');
            if (placed.x !== origin.x || placed.y !== origin.y) {
                card.x = placed.x;
                card.y = placed.y;
                sizeSurface();
                onChanged();
            }
        };
    };

    // ── The toolbar ──────────────────────────────────────────────────────────
    newCardBtn.addEventListener('click', () => {
        say('');
        const card = newCard(cards, makeId());
        cards.push(card);
        selection = { cardId: card.id, anchor: { column: 0, row: 0 }, focus: { column: 0, row: 0 } };
        draw();
        changed();
        surface.querySelector(`.card[data-card="${card.id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        scroller.focus({ preventScroll: true });
    });
    mergeBtn.addEventListener('click', () => {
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
    });
    unmergeBtn.addEventListener('click', () => {
        const card = selectedCard();
        const area = selectedArea();
        if (!card || !area) return;
        unmergeArea(card, area);
        draw();
        changed();
        scroller.focus({ preventScroll: true });
    });
    consoleBtn.addEventListener('click', () => onConsole());

    return {
        refresh: () => recompute(),
        save: () => saveCards(cards),
        restore: (saved) => {
            cards = readSavedCards(saved, makeId);
            if (cards.length === 0) cards.push(newCard([], makeId()));
            selection = null;
            draw();
            recompute();
        }
    };
};
