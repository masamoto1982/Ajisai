// The Sheet view of the User dictionary (spec/gui-semantics.md, Sheet): grid
// paper of small squares, A1 to whatever is used, where each User Word stands
// on a rectangle of squares merged into one cell — its value if it takes
// nothing and leaves one, its stack effect otherwise —
// and the formula bar above the grid shows the selected cell's name, its
// body as the formula and its type. The sheet keeps no dictionary of its own:
// a cell is the dictionary's Word, editing a formula runs `DEF`, an empty cell
// filled in is a new `DEF`, renaming is `DEF` then `DEL`. Where each Word
// stands, and how large, is the one thing the sheet holds, and it is a view
// (user-sheet-layout).

import type { AjisaiInterpreter, ExecuteResult, SheetCellInfo, SheetCellValue, SheetTable, UserWordInfo } from '../wasm-interpreter-types';
import { isFailure, toError } from './interpreter-execution-utils';
import {
    areaIsFree,
    columnName,
    columnSquares,
    DEFAULT_SIZE,
    fitTable,
    fitText,
    formatAddress,
    formatArea,
    gridExtent,
    parseAddress,
    parsePlace,
    placeWords,
    type AreaSize,
    type CellAddress,
    type CellArea,
    type SheetLayout
} from './user-sheet-layout';
import {
    cellLiteral,
    groupTables,
    orderColumns,
    padColumn,
    readDataColumn,
    removeRow,
    setCell,
    splitTableName,
    tableKey,
    writeDataColumn
} from './user-sheet-table';
import { deleteUserWord } from './vocabulary-state-controller';

export interface UserSheetCallbacks {
    readonly onWordClick: (word: string) => void;
    readonly onDictionaryChanged: () => Promise<void>;
    /** A cell moved: the layout is saved with the session. */
    readonly onLayoutChanged: () => void;
    readonly showInfo: (text: string, append: boolean) => void;
    readonly showError: (error: Error) => void;
    // Every call into the interpreter takes its turn with runs.
    readonly runExclusive: <T>(task: () => Promise<T>) => Promise<T>;
}

export interface UserSheet {
    readonly render: (words: UserWordInfo[]) => void;
    readonly layout: () => SheetLayout;
    readonly restoreLayout: (layout: SheetLayout) => void;
    /** Each table's columns in the order the sheet shows them, by table name. */
    readonly tableColumns: () => Readonly<Record<string, readonly string[]>>;
    readonly restoreTableColumns: (order: Readonly<Record<string, readonly string[]>>) => void;
}

/** One Word's edit in a batch the sheet runs as one: its new body, and the old one to put back. */
interface ColumnEdit {
    readonly name: string;
    readonly formula: string;
    readonly before: string;
    readonly contract: string | null;
}

/** Rows of a table laid out on the grid before it scrolls inside its cell. */
const TABLE_ROWS_SHOWN = 15;

/** The source a sheet edit runs: the Word's `#:contract` line, then its DEF. */
export const sheetDefinitionSource = (
    name: string,
    formula: string,
    contract: string | null
): string => {
    const definition = `[ ${formula.trim()} ] '${name}' DEF`;
    return contract ? `#:contract ${name} ${contract}\n${definition}` : definition;
};

/** A name a sheet cell may take: one token, which a quoted String can hold. */
export const isSheetName = (name: string): boolean => /^[^\s'[\]#]+$/.test(name);

// Run a sheet edit on the session interpreter. A refused DEF puts its operands
// back on the stack; an edit of the sheet is not a stack edit, so the stack is
// restored as it was, as `deleteUserWord` does for a refused DEL.
export const runSheetEdit = async (
    interpreter: AjisaiInterpreter,
    source: string
): Promise<ExecuteResult> => {
    const stackBefore = interpreter.snapshot_stack();
    const result = await interpreter.execute(source);
    if (isFailure(result)) interpreter.restore_stack_snapshot(stackBefore);
    return result;
};

/**
 * Rename a Word: define the new name with the same body and declaration,
 * then delete the old one. A Word other Words call cannot be deleted, so it
 * cannot be renamed either; the new name is taken back and the refusal is
 * the answer, with the stack and dictionary as they were.
 */
export const renameSheetWord = async (
    interpreter: AjisaiInterpreter,
    from: string,
    to: string,
    formula: string,
    contract: string | null
): Promise<ExecuteResult> => {
    const defined = await runSheetEdit(interpreter, sheetDefinitionSource(to, formula, contract));
    if (isFailure(defined)) return defined;
    const deleted = await deleteUserWord(interpreter, from);
    if (isFailure(deleted)) await deleteUserWord(interpreter, to);
    return deleted;
};

const describeEffect = (inputs: number | null, outputs: number | null): string =>
    inputs === null || outputs === null
        ? 'variable stack effect'
        : `takes ${inputs}, leaves ${outputs}`;

/** How many digits a number past 64 bits carries, as its cell says it. */
export const digitsLabel = (digits: number): string => `${digits.toLocaleString('en-US')} digits`;

/** An exact value past this many characters is folded until asked for. */
const EXACT_SHOWN = 120;

// The exact value beside a cell's text. One too long to read at a glance,
// a fraction a thousand digits wide, waits behind a disclosure.
const exactElement = (exact: string): HTMLElement => {
    if (exact.length <= EXACT_SHOWN) return element('span', 'sheet-detail-exact', `= ${exact}`);
    const folded = element('details', 'sheet-detail-exact');
    folded.append(
        element('summary', '', `= exact value (${exact.length.toLocaleString('en-US')} characters)`),
        element('span', '', exact)
    );
    return folded;
};

/** A table's shape in a few words, for a cell too narrow to hold it. */
export const describeTable = (table: SheetTable): string =>
    `${table.columns.join(', ')} · ${table.rows} row${table.rows === 1 ? '' : 's'}`;

const tableElement = (table: SheetTable): HTMLElement => {
    const holder = document.createElement('div');
    holder.className = 'sheet-table-view';
    const grid = document.createElement('table');
    const head = document.createElement('tr');
    for (const column of table.columns) {
        const th = document.createElement('th');
        th.scope = 'col';
        th.textContent = column;
        head.append(th);
    }
    const thead = document.createElement('thead');
    thead.append(head);
    const tbody = document.createElement('tbody');
    for (const row of table.cells) {
        const tr = document.createElement('tr');
        for (const text of row) {
            const td = document.createElement('td');
            td.textContent = text;
            tr.append(td);
        }
        tbody.append(tr);
    }
    grid.append(thead, tbody);
    holder.append(grid);
    if (table.cells.length < table.rows) {
        const more = document.createElement('p');
        more.className = 'sheet-table-more';
        more.textContent = `${table.cells.length} of ${table.rows} rows shown`;
        holder.append(more);
    }
    return holder;
};

const textInput = (className: string, label: string): HTMLInputElement => {
    const input = document.createElement('input');
    input.type = 'text';
    input.className = className;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', label);
    return input;
};

const element = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    text = ''
): HTMLElementTagNameMap[K] => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
};

const MOVES: Readonly<Record<string, readonly [number, number]>> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1]
};

/** Pointer travel, in pixels, before a press on a Word becomes a move. */
const DRAG_SLOP = 4;

const key = (column: number, row: number): string => `${column},${row}`;

// Place an element on the grid paper: the first track is the row heads and
// the first row the column heads, so square (0, 0) is grid line 2.
const setArea = (node: HTMLElement, area: CellArea): void => {
    node.style.gridColumn = `${area.column + 2} / span ${area.columns}`;
    node.style.gridRow = `${area.row + 2} / span ${area.rows}`;
};

const squares = (count: number): string => `calc(var(--sheet-square) * ${count})`;

export const createUserSheet = (
    interpreter: AjisaiInterpreter,
    container: HTMLElement,
    callbacks: UserSheetCallbacks
): UserSheet => {
    const { onWordClick, onDictionaryChanged, onLayoutChanged, showInfo, showError, runExclusive } = callbacks;
    // A cell's value under its content identity, which changes whenever the
    // Word or anything it calls is redefined: an unchanged cell is not run
    // again when the sheet is redrawn.
    let values = new Map<string, Promise<SheetCellValue>>();
    let generation = 0;
    // Where each Word was put, as saved; Words never put anywhere are absent.
    let layout: Record<string, string> = {};
    // Where each Word stands, as the last render placed them.
    let areas: Record<string, CellArea> = {};
    // The Word on each square, by `column,row`.
    let owner = new Map<string, string>();
    let words: UserWordInfo[] = [];
    let infos = new Map<string, SheetCellInfo | null>();
    // The size each value asked for, under the identity it was worked out for.
    const fitted = new Map<string, { readonly identity: string; readonly size: AreaSize }>();
    let selected = 'A1';
    let extent = { columns: 24, rows: 30 };
    // Each table's columns, by table name, in the order they are shown.
    let tableColumns: Record<string, string[]> = {};
    // The column of each table the formula bar shows, by table key.
    const focusedColumn = new Map<string, string>();
    // A data cell to open for typing once its table is drawn again.
    let resumeEdit: { readonly name: string; readonly row: number } | null = null;
    // True while a redraw swaps the grid out: a field it takes away loses
    // the focus then, which is not the reader leaving it.
    let redrawing = false;

    // The formula bar: the name box, the formula, and what the cell holds.
    const bar = element('div', 'sheet-bar');
    const nameInput = textInput('sheet-name-box', 'Cell name');
    const formulaInput = textInput('sheet-formula', 'Formula');
    const details = element('div', 'sheet-details');
    // The selected cell's value laid out as a table, when it is one.
    const tableView = element('div', 'sheet-table-slot');
    // What the last edit of the sheet answered. The sheet can fill the page
    // with Output out of sight, so it says itself why an edit was refused.
    const message = element('div', 'sheet-message');
    message.setAttribute('role', 'status');
    bar.append(nameInput, formulaInput, details, tableView, message);
    const gridHolder = element('div', 'sheet-grid-holder');
    const grid = element('div', 'sheet-grid');
    gridHolder.append(grid);
    container.replaceChildren(bar, gridHolder);

    const tell = (text: string, append = false): void => {
        message.textContent = text;
        message.classList.remove('is-quiet');
        showInfo(text, append);
    };

    const wordOn = (at: CellAddress | null): string | undefined =>
        at === null ? undefined : owner.get(key(at.column, at.row));
    // What stands on a square: a Word, or a table under its key (`T.`).
    const wordAt = (address: string): string | undefined => wordOn(parseAddress(address));
    const tableOfKey = (unit: string | undefined): string | undefined =>
        unit !== undefined && unit.endsWith('.') && tableColumns[unit.slice(0, -1)] ? unit.slice(0, -1) : undefined;
    // The Word the formula bar edits: the Word on the square, or the
    // focused column of the table there.
    const editedWord = (unit: string | undefined = wordAt(selected)): string | undefined => {
        const table = tableOfKey(unit);
        if (table === undefined) return unit;
        const columns = tableColumns[table] ?? [];
        const focused = focusedColumn.get(unit!);
        return focused !== undefined && columns.includes(focused) ? focused : columns[0];
    };
    const infoOf = (name: string | undefined): SheetCellInfo | null => {
        if (name === undefined) return null;
        if (!infos.has(name)) infos.set(name, interpreter.describe_sheet_cell(name));
        return infos.get(name) ?? null;
    };
    // A square inside a Word is that Word's top-left.
    const anchor = (address: string): string => {
        const name = wordAt(address);
        const area = name === undefined ? undefined : areas[name];
        return area ? formatAddress(area) : address;
    };
    const isFixed = (name: string): boolean => {
        const place = layout[name];
        return place !== undefined && parsePlace(place)?.size != null;
    };

    const report = (result: ExecuteResult, fallback: string): boolean => {
        if (!isFailure(result)) return true;
        tell(result.message || fallback);
        return false;
    };

    const edit = async (task: () => Promise<ExecuteResult>, fallback: string): Promise<boolean> => {
        message.classList.add('is-quiet');
        try {
            const ok = report(await runExclusive(task), fallback);
            if (ok) await onDictionaryChanged();
            return ok;
        } catch (error) {
            const failure = toError(error);
            message.textContent = failure.message;
            message.classList.remove('is-quiet');
            showError(failure);
            return false;
        }
    };

    const checkName = (name: string): boolean => {
        if (isSheetName(name)) return true;
        tell(`'${name}' cannot name a cell: a name is one word with no quote, bracket or #.`);
        return false;
    };

    const define = (name: string, formula: string, contract: string | null): Promise<boolean> => {
        if (!checkName(name)) return Promise.resolve(false);
        if (!formula.trim()) {
            tell(`The formula of '${name}' is empty.`);
            return Promise.resolve(false);
        }
        return edit(
            () => runSheetEdit(interpreter, sheetDefinitionSource(name, formula, contract)),
            `Could not define '${name}'.`
        );
    };

    // Put a Word somewhere else, or at another size, when nothing else is
    // there. A Word whose size was drawn by hand keeps a drawn size; any
    // other keeps following its value.
    const relocate = (name: string, area: CellArea, fixed = isFixed(name)): boolean => {
        const others = Object.entries(areas).filter(([other]) => other !== name).map(([, a]) => a);
        if (!areaIsFree(area, others)) {
            tell(`'${name}' cannot go to ${formatArea(area)}: another cell is there.`);
            return false;
        }
        layout = { ...layout, [name]: fixed ? formatArea(area) : formatAddress(area) };
        selected = formatAddress(area);
        onLayoutChanged();
        render(words);
        return true;
    };

    // Whether the cell now holds what the formula bar says.
    const commitFormula = async (): Promise<boolean> => {
        const address = selected;
        const name = editedWord();
        const formula = formulaInput.value;
        if (name !== undefined) {
            const info = infoOf(name);
            if (!info || formula.trim() === info.formula.trim()) return true;
            const ok = await define(name, formula, interpreter.lookup_word_description(name));
            if (!ok) formulaInput.value = info.formula;
            return ok;
        }
        if (!formula.trim()) return true;
        const wanted = (nameInput.value.trim() || address).toUpperCase();
        const elsewhere = areas[wanted];
        if (infoOf(wanted) && elsewhere !== undefined && formatAddress(elsewhere) !== address) {
            tell(`'${wanted}' is already the cell at ${formatAddress(elsewhere)}; edit it there or name this cell otherwise.`);
            return false;
        }
        // Placed first, so the redraw the DEF causes draws it here.
        const before = layout;
        layout = { ...layout, [wanted]: address };
        const ok = await define(wanted, formula, null);
        if (ok) onLayoutChanged();
        else layout = before;
        return ok;
    };

    const commitName = async (): Promise<void> => {
        const address = selected;
        const from = editedWord();
        const to = nameInput.value.trim().toUpperCase();
        if (from === undefined) {
            if (formulaInput.value.trim()) await commitFormula();
            return;
        }
        if (!to || to === from) {
            nameInput.value = from;
            return;
        }
        const info = infoOf(from);
        if (!info || !checkName(to)) return refreshBar();
        if (infoOf(to)) {
            tell(`'${to}' already names a Word.`);
            return refreshBar();
        }
        const contract = interpreter.lookup_word_description(from);
        const before = layout;
        const rest = { ...layout };
        delete rest[from];
        const area = areas[from];
        // The renamed Word stays where the old one stood, at the same size.
        layout = { ...rest, [to]: area && isFixed(from) ? formatArea(area) : address };
        // A renamed column keeps its place among the table's columns.
        const table = splitTableName(from)?.table;
        const order = table === undefined ? undefined : tableColumns[table];
        if (order) tableColumns = { ...tableColumns, [table!]: order.map((column) => (column === from ? to : column)) };
        const ok = await edit(
            () => renameSheetWord(interpreter, from, to, info.formula, contract),
            `Could not rename '${from}'.`
        );
        if (ok) onLayoutChanged();
        else {
            layout = before;
            refreshBar();
        }
    };

    const deleteSelected = async (): Promise<void> => {
        const name = editedWord();
        if (name === undefined) return;
        if (await edit(() => deleteUserWord(interpreter, name), `Could not delete '${name}'.`)) {
            tell(`Word '${name}' deleted`, true);
        }
    };

    // A value can ask for more squares than it was given before it was
    // known; one redraw takes every such answer at once.
    let refitPending = false;
    const refit = (): void => {
        if (refitPending) return;
        refitPending = true;
        setTimeout(() => {
            refitPending = false;
            render(words);
        }, 0);
    };

    const noteFit = (name: string, identity: string, size: AreaSize): void => {
        const before = fitted.get(name);
        fitted.set(name, { identity, size });
        const area = areas[name];
        if (isFixed(name) || !area) return;
        if (before?.identity === identity && before.size.columns === size.columns && before.size.rows === size.rows) return;
        if (area.columns !== size.columns || area.rows !== size.rows) refit();
    };

    const tableIdentity = (table: string): string =>
        (tableColumns[table] ?? []).map((name) => infoOf(name)?.identity ?? `name:${name}`).join('|');

    const sizeOf = (name: string): AreaSize => {
        const table = tableOfKey(name);
        if (table !== undefined) {
            const fit = fitted.get(name);
            if (fit && fit.identity === tableIdentity(table)) return fit.size;
            return { columns: Math.min(1 + 3 * (tableColumns[table]?.length ?? 1), 24), rows: 5 };
        }
        const info = infoOf(name);
        if (!info) return DEFAULT_SIZE;
        if (!(info.inputs === 0 && info.outputs === 1)) return fitText(name, describeEffect(info.inputs, info.outputs));
        const fit = fitted.get(name);
        return fit && fit.identity === (info.identity ?? `name:${name}`) ? fit.size : DEFAULT_SIZE;
    };

    // A Word's value, worked out once per content identity.
    const valueOf = (name: string, info: SheetCellInfo): Promise<SheetCellValue> => {
        const identity = info.identity ?? `name:${name}`;
        let pending = values.get(identity);
        if (!pending) {
            pending = runExclusive(() => interpreter.evaluate_sheet_cell(name));
            values.set(identity, pending);
        }
        return pending;
    };

    const showValue = (
        target: HTMLElement,
        name: string,
        info: SheetCellInfo,
        onValue?: (value: SheetCellValue) => void,
        tableAsShape = false
    ): void => {
        if (!(info.inputs === 0 && info.outputs === 1)) {
            target.textContent = describeEffect(info.inputs, info.outputs);
            target.classList.add('is-muted');
            return;
        }
        target.textContent = '…';
        const current = generation;
        void valueOf(name, info).then((result) => {
            if (current !== generation) return;
            target.classList.toggle('is-error', result.error !== undefined);
            target.textContent = tableAsShape && result.table
                ? describeTable(result.table)
                : result.error ?? result.value;
            // A number past 64 bits says how wide it has grown, so a slow
            // cell shows why. On the grid the mark sits in the Word's
            // corner, clear of a value cut short.
            if (result.digits) {
                (target.closest('.sheet-word') ?? target).append(element('span', 'sheet-digits', digitsLabel(result.digits)));
            }
            onValue?.(result);
        });
    };

    // The formula bar for the selected cell. A field being typed into is
    // left alone, so a redraw does not take the text from under the cursor.
    const refreshBar = (): void => {
        const unit = wordAt(selected);
        const name = editedWord(unit);
        const info = infoOf(name);
        const typing = document.activeElement;
        const area = unit === undefined ? undefined : areas[unit];
        const shownAddress = area && (area.columns > 1 || area.rows > 1) ? formatArea(area) : selected;
        nameInput.placeholder = selected;
        if (typing !== nameInput) nameInput.value = name ?? '';
        if (typing !== formulaInput) formulaInput.value = info?.formula ?? '';
        formulaInput.placeholder = name === undefined
            ? 'formula, e.g. [ 120 80 300 ] or PRICE 3 MUL'
            : '';
        details.replaceChildren();
        tableView.replaceChildren();
        if (name === undefined || !info) {
            details.append(element('span', 'sheet-address', selected));
            return;
        }
        const insert = element('button', 'sheet-insert', `Insert ${name}`);
        insert.type = 'button';
        insert.title = 'Write this word into the Input';
        insert.addEventListener('click', () => onWordClick(name));
        const value = element('span', 'sheet-detail-value');
        const type = element('span', 'sheet-type', info.signature ?? '');
        details.append(element('span', 'sheet-address', shownAddress), value, type, insert);
        const shownFor = selected;
        showValue(value, name, info, (result) => {
            if (selected !== shownFor) return;
            if (result.table) {
                value.textContent = describeTable(result.table);
                // A table its rectangle shows whole needs no second copy.
                const whole = area && area.rows >= 2 + result.table.cells.length && result.table.cells.length === result.table.rows;
                if (!whole) tableView.replaceChildren(tableElement(result.table));
            } else if (result.exact !== undefined && result.exact !== result.value) {
                // What the cell rounds or writes as a decimal, written exactly.
                value.after(exactElement(result.exact));
            }
            if (result.error !== undefined || !result.suggestedType || info.signature) return;
            const suggest = element('button', 'sheet-type-suggestion', `${result.suggestedType}?`);
            suggest.type = 'button';
            suggest.title = `Declare ${name} as -> ${result.suggestedType} (adds a #:contract line)`;
            suggest.addEventListener('click', () => {
                void define(name, info.formula, `-> ${result.suggestedType}`);
            });
            type.replaceChildren(suggest);
        });
    };

    const cellElement = (address: string): HTMLElement | null =>
        grid.querySelector<HTMLElement>(`[data-address="${address}"]`);

    const select = (address: string, focus = true): void => {
        const target = anchor(address);
        cellElement(selected)?.classList.remove('is-selected');
        cellElement(selected)?.setAttribute('tabindex', '-1');
        selected = target;
        const now = cellElement(target);
        now?.classList.add('is-selected');
        now?.setAttribute('tabindex', '0');
        if (focus) now?.focus();
        refreshBar();
    };

    const selectedArea = (): CellArea => {
        const name = wordAt(selected);
        const at = parseAddress(selected) ?? { column: 0, row: 0 };
        return (name === undefined ? undefined : areas[name]) ?? { ...at, columns: 1, rows: 1 };
    };

    // An arrow leaves a Word from its edge, so a merged rectangle is one step.
    const move = (dx: number, dy: number): void => {
        const area = selectedArea();
        const column = dx > 0 ? area.column + area.columns : dx < 0 ? area.column - 1 : area.column;
        const row = dy > 0 ? area.row + area.rows : dy < 0 ? area.row - 1 : area.row;
        select(formatAddress({
            column: Math.min(Math.max(column, 0), extent.columns - 1),
            row: Math.min(Math.max(row, 0), extent.rows - 1)
        }));
    };

    // Alt+arrow moves the selected Word a square; Alt+Shift+arrow grows or
    // shrinks it from its bottom-right corner, as the handle does.
    const shift = (dx: number, dy: number, resize: boolean): void => {
        const name = wordAt(selected);
        const area = name === undefined ? undefined : areas[name];
        if (name === undefined || !area) return;
        const next = resize
            ? { ...area, columns: area.columns + dx, rows: area.rows + dy }
            : { ...area, column: area.column + dx, row: area.row + dy };
        if (next.columns < 1 || next.rows < 1) return;
        if (relocate(name, next, resize || isFixed(name))) cellElement(selected)?.focus();
    };

    const onCellKey = (event: KeyboardEvent): void => {
        const step = MOVES[event.key];
        if (step && event.altKey) {
            event.preventDefault();
            shift(step[0], step[1], event.shiftKey);
        } else if (step) {
            event.preventDefault();
            move(step[0], step[1]);
        } else if (event.key === 'Enter' || event.key === 'F2') {
            event.preventDefault();
            formulaInput.focus();
        } else if (event.key === 'Delete') {
            event.preventDefault();
            void deleteSelected();
        } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
            // Typing into a selected cell starts its formula, as a spreadsheet does.
            event.preventDefault();
            formulaInput.value = event.key;
            formulaInput.focus();
        }
    };

    // ── Pointer geometry: which square lies under a point ──────────────────

    const squareUnder = (clientX: number, clientY: number): CellAddress => {
        const corner = grid.querySelector<HTMLElement>('.sheet-corner');
        const head = grid.querySelector<HTMLElement>('.sheet-column');
        const rect = grid.getBoundingClientRect();
        const left = corner?.offsetWidth ?? 0;
        const top = corner?.offsetHeight ?? 0;
        const size = head?.offsetWidth || 24;
        return {
            column: Math.min(Math.max(Math.floor((clientX - rect.left - left) / size), 0), extent.columns - 1),
            row: Math.min(Math.max(Math.floor((clientY - rect.top - top) / size), 0), extent.rows - 1)
        };
    };

    // The outline a move or a resize would land on, while the pointer is down.
    const ghost = element('div', 'sheet-ghost');
    const showGhost = (name: string, area: CellArea): boolean => {
        const others = Object.entries(areas).filter(([other]) => other !== name).map(([, a]) => a);
        const free = areaIsFree(area, others);
        setArea(ghost, area);
        ghost.classList.toggle('is-refused', !free);
        if (!ghost.isConnected) grid.append(ghost);
        return free;
    };

    // Drag a Word by its body to move it, by its corner handle to size it.
    const track = (
        name: string,
        start: PointerEvent,
        landing: (at: CellAddress) => CellArea,
        land: (area: CellArea) => void
    ): void => {
        const target = start.currentTarget as HTMLElement;
        let moved = false;
        const onMove = (event: PointerEvent): void => {
            if (!moved && Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < DRAG_SLOP) return;
            moved = true;
            showGhost(name, landing(squareUnder(event.clientX, event.clientY)));
        };
        const onUp = (event: PointerEvent): void => {
            target.removeEventListener('pointermove', onMove);
            target.removeEventListener('pointerup', onUp);
            target.removeEventListener('pointercancel', onUp);
            ghost.remove();
            if (moved && event.type === 'pointerup') land(landing(squareUnder(event.clientX, event.clientY)));
        };
        target.setPointerCapture(start.pointerId);
        target.addEventListener('pointermove', onMove);
        target.addEventListener('pointerup', onUp);
        target.addEventListener('pointercancel', onUp);
    };

    const startMove = (name: string, event: PointerEvent): void => {
        const area = areas[name];
        if (!area || event.button !== 0 || event.pointerType !== 'mouse') return;
        if (document.activeElement === formulaInput) return;
        const grabbed = squareUnder(event.clientX, event.clientY);
        const dx = grabbed.column - area.column;
        const dy = grabbed.row - area.row;
        track(
            name,
            event,
            (at) => ({ ...area, column: Math.max(at.column - dx, 0), row: Math.max(at.row - dy, 0) }),
            (next) => {
                if (next.column !== area.column || next.row !== area.row) relocate(name, next);
            }
        );
    };

    const startResize = (name: string, event: PointerEvent): void => {
        const area = areas[name];
        if (!area) return;
        event.preventDefault();
        event.stopPropagation();
        track(
            name,
            event,
            (at) => ({
                ...area,
                columns: Math.max(at.column - area.column + 1, 1),
                rows: Math.max(at.row - area.row + 1, 1)
            }),
            (next) => {
                if (next.columns !== area.columns || next.rows !== area.rows) relocate(name, next, true);
            }
        );
    };

    // ── Drawing the grid paper ─────────────────────────────────────────────

    // While a formula is being written, a press on a cell writes that cell's
    // name into it, and the formula keeps the focus.
    const writeNameIntoFormula = (event: MouseEvent, name: string | undefined, address: string): void => {
        if (document.activeElement !== formulaInput || name === undefined || anchor(address) === selected) return;
        event.preventDefault();
        const at = formulaInput.selectionStart ?? formulaInput.value.length;
        const end = formulaInput.selectionEnd ?? at;
        const before = formulaInput.value.slice(0, at);
        const pad = before === '' || before.endsWith(' ') ? '' : ' ';
        formulaInput.setRangeText(`${pad}${name} `, at, end, 'end');
    };

    const squareElement = (address: string, area: CellArea): HTMLElement => {
        const cell = element('div', 'sheet-cell');
        cell.dataset.address = address;
        cell.setAttribute('aria-label', address);
        setArea(cell, area);
        cell.tabIndex = address === selected ? 0 : -1;
        cell.classList.toggle('is-selected', address === selected);
        cell.addEventListener('mousedown', (event) => writeNameIntoFormula(event, wordAt(address), address));
        cell.addEventListener('click', () => { if (document.activeElement !== formulaInput) select(address); });
        cell.addEventListener('dblclick', () => formulaInput.focus());
        cell.addEventListener('keydown', onCellKey);
        return cell;
    };

    // A table on the grid: one row of squares for its heads and one for each
    // row, each column as many squares wide as it needs.
    const gridTable = (table: SheetTable): HTMLElement => {
        const holder = element('div', 'sheet-word-table');
        const inner = document.createElement('table');
        const colgroup = document.createElement('colgroup');
        for (const [index, head] of table.columns.entries()) {
            const col = document.createElement('col');
            col.style.width = squares(columnSquares(head, table.cells.map((row) => row[index] ?? '')));
            colgroup.append(col);
        }
        const tr = document.createElement('tr');
        for (const column of table.columns) {
            const th = element('th', '', column);
            th.scope = 'col';
            tr.append(th);
        }
        const thead = document.createElement('thead');
        thead.append(tr);
        const tbody = document.createElement('tbody');
        for (const row of table.cells) {
            const line = document.createElement('tr');
            for (const text of row) line.append(element('td', '', text));
            tbody.append(line);
        }
        inner.append(colgroup, thead, tbody);
        holder.append(inner);
        if (table.cells.length < table.rows) {
            holder.append(element('p', 'sheet-table-more', `${table.cells.length} of ${table.rows} rows`));
        }
        return holder;
    };

    // Several Words redefined as one edit: if one is refused, the ones
    // already redefined are put back, so a row is added or removed from
    // every data column or from none.
    const defineAll = (edits: readonly ColumnEdit[], fallback: string): Promise<boolean> => {
        const changed = edits.filter((change) => change.formula.trim() !== change.before.trim());
        if (changed.length === 0) return Promise.resolve(true);
        return edit(async () => {
            const done: ColumnEdit[] = [];
            let last: ExecuteResult | null = null;
            for (const change of changed) {
                last = await runSheetEdit(interpreter, sheetDefinitionSource(change.name, change.formula, change.contract));
                if (isFailure(last)) {
                    for (const back of done.reverse()) {
                        await runSheetEdit(interpreter, sheetDefinitionSource(back.name, back.before, back.contract));
                    }
                    return last;
                }
                done.push(change);
            }
            return last!;
        }, fallback);
    };

    interface Column {
        readonly name: string;
        readonly head: string;
        readonly formula: string;
        /** The literals of a data column; null for a formula column. */
        readonly data: string[] | null;
        readonly value: SheetCellValue;
    }

    const columnEdit = (column: Column, cells: readonly string[]): ColumnEdit => ({
        name: column.name,
        formula: writeDataColumn(cells),
        before: column.formula,
        contract: interpreter.lookup_word_description(column.name)
    });

    // A typed cell: row `row` of a data column, or the row after the last,
    // which adds a row to every data column.
    const commitCell = async (columns: readonly Column[], rows: number, target: Column, row: number, typed: string): Promise<boolean> => {
        const literal = cellLiteral(typed);
        if (literal === null) {
            tell(`'${typed}' cannot be a cell: a String cannot hold a quote followed by a space.`);
            return false;
        }
        if (row < rows) {
            const cells = target.data ?? [];
            if (cells[row] === literal || (cells[row] === undefined && literal === 'NIL')) return true;
            return defineAll([columnEdit(target, setCell(cells, row, literal))], `Could not change '${target.name}'.`);
        }
        if (literal === 'NIL') return true;
        const edits = columns.flatMap((column) => column.data === null ? [] : [
            columnEdit(column, [...padColumn(column.data, rows), column === target ? literal : 'NIL'])
        ]);
        return defineAll(edits, 'Could not add the row.');
    };

    const deleteTableRow = (columns: readonly Column[], row: number): Promise<boolean> =>
        defineAll(
            columns.flatMap((column) => column.data === null ? [] : [columnEdit(column, removeRow(column.data, row))]),
            'Could not delete the row.'
        );

    // A data cell open for typing: Enter keeps it and opens the cell below,
    // Tab the cell to the right, Escape leaves it as it was.
    const openCell = (td: HTMLElement, columns: readonly Column[], rows: number, column: Column, row: number): void => {
        if (td.querySelector('input')) return;
        const shownText = td.textContent ?? '';
        const input = textInput('sheet-inline', `${column.name} row ${row + 1}`);
        input.value = column.data?.[row] ?? '';
        td.replaceChildren(input);
        input.focus();
        input.select();
        let done = false;
        const finish = (next: { readonly name: string; readonly row: number } | null): void => {
            if (done) return;
            done = true;
            // Leaving a cell by clicking another hands the turn to that one.
            if (next !== null || (resumeEdit?.name === column.name && resumeEdit.row === row)) resumeEdit = next;
            const drawn = generation;
            void commitCell(columns, rows, column, row, input.value).then((ok) => {
                if (!ok && resumeEdit === next) resumeEdit = null;
                if (generation !== drawn) return;
                // Text that changed nothing redraws nothing: the cell gets its
                // text back, and a cell to move on to is opened here.
                td.textContent = shownText;
                if (next !== null) render(words);
            });
        };
        input.addEventListener('keydown', (event) => {
            event.stopPropagation();
            if (event.key === 'Enter') {
                event.preventDefault();
                finish({ name: column.name, row: row + 1 });
            } else if (event.key === 'Tab') {
                event.preventDefault();
                const data = columns.filter((other) => other.data !== null);
                const next = data[(data.indexOf(column) + (event.shiftKey ? data.length - 1 : 1)) % data.length];
                finish(next ? { name: next.name, row } : null);
            } else if (event.key === 'Escape') {
                done = true;
                resumeEdit = null;
                td.textContent = shownText;
                cellElement(selected)?.focus();
            }
        });
        // A redraw takes the field away; the cell it was open on is opened
        // again in the new drawing (`resumeEdit`), so that is no leaving.
        input.addEventListener('blur', () => { if (!redrawing && input.isConnected) finish(null); });
    };

    // A table on the grid: its name, a row of column heads, one row of
    // squares per row, an empty row to type a new one into, and under it
    // every member that leaves no Vector.
    const tableUnitElement = (table: string, key: string, area: CellArea): HTMLElement => {
        const cell = squareElement(formatAddress(area), area);
        cell.classList.add('sheet-word', 'sheet-table-unit', 'is-filled');
        cell.setAttribute('aria-label', `table ${table}, ${formatArea(area)}`);
        cell.addEventListener('pointerdown', (event) => {
            if ((event.target as HTMLElement).closest('td, th, input, button')) return;
            startMove(key, event);
        });
        cell.append(element('span', 'sheet-cell-name', table));
        const body = element('div', 'sheet-word-table');
        body.textContent = '…';
        cell.append(body);
        const names = tableColumns[table] ?? [];
        const current = generation;
        const identity = tableIdentity(table);
        void Promise.all(names.map(async (name): Promise<Column | null> => {
            const info = infoOf(name);
            if (!info) return null;
            const head = splitTableName(name)?.column ?? name;
            const value: SheetCellValue = info.inputs === 0 && info.outputs === 1
                ? await valueOf(name, info)
                : { error: describeEffect(info.inputs, info.outputs) };
            return { name, head, formula: info.formula, data: readDataColumn(info.formula), value };
        })).then((found) => {
            if (current !== generation) return;
            const members = found.filter((column): column is Column => column !== null);
            const columns = members.filter((column) => column.value.items !== undefined);
            const footers = members.filter((column) => column.value.items === undefined);
            const rows = Math.max(0, ...columns.map((column) => column.value.itemCount ?? 0));
            const shown = Math.max(0, ...columns.map((column) => column.value.items?.length ?? 0));
            const hasData = columns.some((column) => column.data !== null);
            const widths = columns.map((column) => columnSquares(column.head, column.value.items ?? []));

            const grid = document.createElement('table');
            const colgroup = document.createElement('colgroup');
            const gutter = document.createElement('col');
            gutter.style.width = squares(1);
            colgroup.append(gutter);
            for (const width of widths) {
                const col = document.createElement('col');
                col.style.width = squares(width);
                colgroup.append(col);
            }
            const focus = (name: string): void => {
                focusedColumn.set(key, name);
                if (selected === formatAddress(area)) refreshBar();
                else select(formatAddress(area), false);
            };
            const headRow = document.createElement('tr');
            headRow.append(element('th', 'sheet-row-gutter'));
            for (const column of columns) {
                const th = element('th', column.data === null ? 'is-formula' : 'is-data', column.head);
                th.scope = 'col';
                th.title = `${column.name}: ${column.formula}`;
                th.addEventListener('mousedown', (event) => {
                    if (document.activeElement !== formulaInput) return;
                    event.preventDefault();
                    event.stopPropagation();
                    formulaInput.setRangeText(`${column.name} `, formulaInput.selectionStart ?? 0, formulaInput.selectionEnd ?? 0, 'end');
                });
                th.addEventListener('click', (event) => {
                    event.stopPropagation();
                    focus(column.name);
                });
                headRow.append(th);
            }
            const thead = document.createElement('thead');
            thead.append(headRow);
            const tbody = document.createElement('tbody');
            const pending: Array<() => void> = [];
            const dataCell = (column: Column, row: number, text: string): HTMLTableCellElement => {
                const td = element('td', column.data === null ? 'is-formula' : 'is-data', text);
                td.addEventListener('click', (event) => {
                    event.stopPropagation();
                    focusedColumn.set(key, column.name);
                    if (column.data === null) {
                        focus(column.name);
                        return;
                    }
                    if (selected !== formatAddress(area)) select(formatAddress(area), false);
                    resumeEdit = { name: column.name, row };
                    openCell(td, columns, rows, column, row);
                });
                if (column.data !== null && resumeEdit?.name === column.name && resumeEdit.row === row) {
                    pending.push(() => openCell(td, columns, rows, column, row));
                }
                return td;
            };
            for (let row = 0; row < shown; row += 1) {
                const tr = document.createElement('tr');
                const number = element('th', 'sheet-row-gutter', String(row + 1));
                number.scope = 'row';
                if (hasData) {
                    const remove = element('button', 'sheet-row-delete', '×');
                    remove.type = 'button';
                    remove.title = `Delete row ${row + 1} from every data column`;
                    remove.setAttribute('aria-label', `Delete row ${row + 1} of ${table}`);
                    remove.addEventListener('click', (event) => {
                        event.stopPropagation();
                        void deleteTableRow(columns, row);
                    });
                    number.append(remove);
                }
                tr.append(number);
                for (const column of columns) tr.append(dataCell(column, row, column.value.items?.[row] ?? ''));
                tbody.append(tr);
            }
            if (hasData && shown === rows) {
                const tr = document.createElement('tr');
                tr.className = 'sheet-new-row';
                tr.append(element('th', 'sheet-row-gutter', '+'));
                for (const column of columns) tr.append(dataCell(column, rows, ''));
                tbody.append(tr);
            }
            grid.append(colgroup, thead, tbody);
            body.replaceChildren(grid);
            if (shown < rows) body.append(element('p', 'sheet-table-more', `${shown} of ${rows} rows`));
            for (const footer of footers) {
                const line = element('div', 'sheet-table-footer');
                const label = element('span', 'sheet-cell-name', splitTableName(footer.name)?.column ?? footer.name);
                const value = element('span', 'sheet-cell-value', footer.value.error ?? footer.value.value ?? '');
                value.classList.toggle('is-error', footer.value.error !== undefined && footer.value.value === undefined);
                line.append(label, value);
                line.title = `${footer.name}: ${footer.formula}`;
                line.addEventListener('click', (event) => {
                    event.stopPropagation();
                    focus(footer.name);
                });
                cell.append(line);
            }
            const lines = Math.min(shown, TABLE_ROWS_SHOWN) + (hasData && shown === rows ? 1 : 0);
            noteFit(key, identity, {
                columns: Math.min(Math.max(1 + widths.reduce((sum, width) => sum + width, 0), 3), 24),
                rows: 2 + Math.max(lines, 1) + footers.length + (shown < rows ? 1 : 0)
            });
            for (const open of pending) open();
        });
        const handle = element('span', 'sheet-resize');
        handle.title = 'Drag to size this table; double-click to fit it to its rows again';
        handle.addEventListener('pointerdown', (event) => startResize(key, event));
        handle.addEventListener('dblclick', (event) => {
            event.stopPropagation();
            if (!isFixed(key)) return;
            layout = { ...layout, [key]: formatAddress(area) };
            onLayoutChanged();
            render(words);
        });
        cell.append(handle);
        return cell;
    };

    const wordElement = (name: string, area: CellArea): HTMLElement => {
        const address = formatAddress(area);
        const cell = squareElement(address, area);
        cell.classList.add('sheet-word', 'is-filled');
        cell.setAttribute('aria-label', `${name}, ${formatArea(area)}`);
        const info = infoOf(name);
        if (!info) return cell;
        cell.title = `${name}: ${info.formula}`;
        cell.addEventListener('pointerdown', (event) => startMove(name, event));
        // One row holds the value alone; the name is in the tooltip and the
        // name box.
        if (area.rows > 1 && name !== address) cell.append(element('span', 'sheet-cell-name', name));
        const value = element('span', 'sheet-cell-value');
        cell.append(value);
        const identity = info.identity ?? `name:${name}`;
        showValue(value, name, info, (result) => {
            noteFit(name, identity, result.table ? fitTable(name, result.table) : fitText(name, result.error ?? result.value));
            if (result.table && area.rows >= 3) value.replaceWith(gridTable(result.table));
        }, true);
        const handle = element('span', 'sheet-resize');
        handle.title = 'Drag to size this cell; double-click to fit it to its value again';
        handle.addEventListener('pointerdown', (event) => startResize(name, event));
        handle.addEventListener('dblclick', (event) => {
            event.stopPropagation();
            if (!isFixed(name)) return;
            layout = { ...layout, [name]: address };
            onLayoutChanged();
            render(words);
        });
        cell.append(handle);
        return cell;
    };

    const render = (next: UserWordInfo[]): void => {
        words = next;
        generation += 1;
        const kept = values;
        infos = new Map();
        const names = next.map(([name]) => name);
        // Words named `T.c` stand together as table `T`, under the key `T.`.
        const groups = groupTables(names);
        const keptOrder = tableColumns;
        tableColumns = {};
        let orderChanged = false;
        for (const [table, members] of groups) {
            const order = orderColumns(members, keptOrder[table]);
            tableColumns[table] = order;
            const before = keptOrder[table];
            if (!before || before.length !== order.length || before.some((name, index) => name !== order[index])) orderChanged = true;
        }
        if (Object.keys(keptOrder).some((table) => !groups.has(table))) orderChanged = true;
        const units: string[] = [];
        for (const name of names) {
            const split = splitTableName(name);
            if (!split) units.push(name);
            else if (!units.includes(tableKey(split.table))) units.push(tableKey(split.table));
        }
        const placement = placeWords(units, layout, sizeOf);
        layout = placement.layout;
        areas = placement.areas;
        owner = new Map();
        for (const [name, area] of Object.entries(areas)) {
            for (let column = area.column; column < area.column + area.columns; column += 1) {
                for (let row = area.row; row < area.row + area.rows; row += 1) owner.set(key(column, row), name);
            }
        }
        extent = gridExtent(Object.values(areas));
        if (!parseAddress(selected)) selected = 'A1';
        selected = anchor(selected);

        grid.style.gridTemplateColumns = `var(--sheet-row-head) repeat(${extent.columns}, var(--sheet-square))`;
        grid.style.gridTemplateRows = `var(--sheet-square) repeat(${extent.rows}, var(--sheet-square))`;
        const nodes: HTMLElement[] = [element('div', 'sheet-corner')];
        for (let column = 0; column < extent.columns; column += 1) {
            const head = element('div', 'sheet-column', columnName(column));
            head.style.gridColumn = String(column + 2);
            nodes.push(head);
        }
        for (let row = 0; row < extent.rows; row += 1) {
            const head = element('div', 'sheet-row', String(row + 1));
            head.style.gridRow = String(row + 2);
            nodes.push(head);
            for (let column = 0; column < extent.columns; column += 1) {
                if (owner.has(key(column, row))) continue;
                nodes.push(squareElement(formatAddress({ column, row }), { column, row, columns: 1, rows: 1 }));
            }
        }
        for (const [name, area] of Object.entries(areas)) {
            const table = tableOfKey(name);
            nodes.push(table === undefined ? wordElement(name, area) : tableUnitElement(table, name, area));
        }
        // A redraw under a selected cell keeps the keyboard on the grid.
        const hadFocus = grid.contains(document.activeElement);
        redrawing = true;
        try {
            grid.replaceChildren(...nodes);
        } finally {
            redrawing = false;
        }
        if (hadFocus) cellElement(selected)?.focus();
        // Only values and sizes a cell still asks for are kept.
        if (orderChanged) onLayoutChanged();
        const used = new Set(names.map((name) => infoOf(name)?.identity ?? `name:${name}`));
        values = new Map([...kept].filter(([identity]) => used.has(identity)));
        for (const name of [...fitted.keys()]) if (!(name in areas)) fitted.delete(name);
        refreshBar();
    };

    // Escape puts back what the cell holds and returns to the grid; the text
    // is put back first, so leaving the field commits nothing.
    const refreshBarFrom = (field: HTMLInputElement): void => {
        const name = editedWord();
        nameInput.value = name ?? '';
        formulaInput.value = infoOf(name)?.formula ?? '';
        field.blur();
        refreshBar();
        cellElement(selected)?.focus();
    };

    nameInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            void commitName();
        } else if (event.key === 'Escape') {
            refreshBarFrom(nameInput);
        }
    });
    nameInput.addEventListener('change', () => { void commitName(); });
    formulaInput.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            void commitFormula().then((ok) => { if (ok) cellElement(selected)?.focus(); });
        } else if (event.key === 'Escape') {
            refreshBarFrom(formulaInput);
        }
    });
    formulaInput.addEventListener('change', () => { void commitFormula(); });

    return {
        render,
        layout: () => layout,
        restoreLayout: (saved) => {
            layout = { ...saved };
        },
        tableColumns: () => tableColumns,
        restoreTableColumns: (order) => {
            tableColumns = Object.fromEntries(Object.entries(order).map(([table, columns]) => [table, [...columns]]));
        }
    };
};
