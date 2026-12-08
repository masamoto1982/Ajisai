// The Sheet (spec/gui-semantics.md, Sheet): a canvas on which cards stand
// where the author puts them, as shapes do in a drawing program. A card is
// one cell, shaped by its handles on an unseen grid, holding a value or an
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
    bookCards,
    cardOutline,
    cardRect,
    cardsFitPage,
    pageRect,
    type Orientation,
    CORNER_CHOICES,
    cssColor,
    DEFAULT_STYLE,
    DENSITIES,
    distributeCards,
    FONT_NAMES,
    FONTS,
    HUES,
    LINE_STYLES,
    LINE_WIDTHS,
    lineDashes,
    newCardAt,
    outlineCorners,
    outlineName,
    OUTLINE_NAMES,
    styleCards,
    TEXT_SIZE_NAMES,
    TEXT_SIZE_PX,
    TEXT_SIZES,
    type CardStyle,
    type LineStyle,
    isSheetName,
    newSheet,
    readSavedBook,
    rectHolds,
    rectsOverlap,
    renameCard,
    resizeCard,
    saveBook,
    setCardText,
    setCorners,
    textPlace,
    type AlignAcross,
    type AlignDown,
    sheetNameFree,
    snapRect,
    snapToGrid,
    SQUARE,
    toBook,
    type Alignment,
    type Card,
    type Rect,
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
    /** Work every card out again: the dictionary its formulas call changed. */
    readonly refresh: () => void;
    readonly save: () => SavedBook;
    /** The workbook saved with the session; none saved (a first visit) starts with one sheet of one blank card. */
    readonly restore: (saved: unknown) => void;
}

interface Selection {
    readonly cardId: string;
}

/** A handle on the selected card's edge: which edges it moves. */
type Handle = 'nw' | 'n' | 'ne' | 'w' | 'e' | 'sw' | 's' | 'se';
const HANDLES: readonly Handle[] = ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'];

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

/** Where the floating tool palette was last left, as its offset in the work area. */
const PALETTE_PLACE_KEY = 'ajisai-sheet-palette-place';

/** How far, in pixels, a press must travel before it moves the card it took. */
const MOVE_THRESHOLD = 4;

// Tool icons, drawn as strokes in the text colour (24 × 24).
const ICONS = {
    add: '<path d="M12 5v14M5 12h14"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
    redo: '<path d="M15 14l5-5-5-5"/><path d="M20 9H10a6 6 0 0 0 0 12h3"/>',
    list: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    left: '<path d="M4 6h16M4 10h10M4 14h16M4 18h10"/>',
    center: '<path d="M4 6h16M7 10h10M4 14h16M7 18h10"/>',
    right: '<path d="M4 6h16M10 10h10M4 14h16M10 18h10"/>',
    top: '<path d="M4 4h16M12 20V9M8 13l4-4 4 4"/>',
    middle: '<path d="M4 12h16M12 3v5M9 6l3 2 3-2M12 21v-5M9 18l3-2 3 2"/>',
    bottom: '<path d="M4 20h16M12 4v11M8 11l4 4 4-4"/>',
    // The style tools draw their icon in the top part, over a bar showing the value.
    fill: '<path d="M5 11l6-6 7 7-6 6z"/><path d="M19 13c1 1.5 1.5 2.3 1.5 3a1.5 1.5 0 0 1-3 0c0-.7.5-1.5 1.5-3z"/>',
    line: '<path d="M4 17L17 4l3 3L7 20H4z"/>',
    lineWidth: '<path d="M4 5h16" stroke-width="1"/><path d="M4 10h16" stroke-width="2.2"/><path d="M4 16h16" stroke-width="3.6"/>',
    lineStyle: '<path d="M4 6h16"/><path d="M4 12h4M11 12h4M18 12h2"/><path d="M4 18h1M8 18h1M12 18h1M16 18h1M20 18h0"/>',
    textColor: '<path d="M6 18L12 4l6 14M8.5 13h7"/>',
    textSize: '<path d="M3 19l5-12 5 12M4.7 15h6.6"/><path d="M14 19l3.5-8 3.5 8M15.2 16.5h4.6"/>'
} as const;

const SVG = 'http://www.w3.org/2000/svg';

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

// A value reads as a number when it starts as one does; numbers sit right,
// as a spreadsheet sets them.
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
    // dragged around them, Ctrl+click or Shift+click. While any are, no card is selected alone.
    let picked = new Set<string>();
    // Each filled card's value, by card id.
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
    // As a drawing program lays it out: a row of tools that style the chosen
    // shapes (their fill, their outline's line, their text), then, as a
    // spreadsheet's, the name box, where the selected shape is named, and its
    // formula, then the canvas. A shape is made by a right-click on the
    // canvas (a long press on a touch screen), where it is wanted; its outline
    // is changed from its own right-click menu and its size by its handles.
    root.replaceChildren();
    const toolbar = el('div', 'canvas-toolbar');
    toolbar.setAttribute('role', 'toolbar');
    toolbar.setAttribute('aria-label', 'Shape style');
    const undoBtn = iconButton('Undo', 'Undo (Ctrl+Z)', ICONS.undo);
    const redoBtn = iconButton('Redo', 'Redo (Ctrl+Y)', ICONS.redo);
    const formulaBar = el('div', 'canvas-formula-bar');
    // The name box names the selected shape, as a spreadsheet's names a range.
    const nameBox = el('input', 'canvas-name-box');
    nameBox.spellcheck = false;
    nameBox.autocomplete = 'off';
    nameBox.setAttribute('aria-label', 'Shape name');
    nameBox.title = 'The selected shape\'s name: type a new one and press Enter to rename it';
    const formula = el('input', 'canvas-formula');
    formula.type = 'text';
    formula.spellcheck = false;
    formula.autocomplete = 'off';
    formula.placeholder = 'Select a shape, then type a value or a formula';
    formula.setAttribute('aria-label', 'Formula');

    // A style tool: an icon over a bar showing what the chosen shapes have,
    // opening its choices under it.
    const styleTool = (label: string, paths: string): { button: HTMLButtonElement; bar: HTMLElement } => {
        const button = iconButton(label, label, paths);
        button.classList.add('canvas-style-tool');
        const bar = el('span', 'canvas-style-bar');
        bar.setAttribute('aria-hidden', 'true');
        button.append(bar);
        return { button, bar };
    };
    const fillTool = styleTool('Fill colour', ICONS.fill);
    const lineTool = styleTool('Line colour', ICONS.line);
    const widthTool = styleTool('Line width', ICONS.lineWidth);
    const dashTool = styleTool('Line style', ICONS.lineStyle);
    const inkTool = styleTool('Text colour', ICONS.textColor);
    const sizeTool = iconButton('Text size', 'Text size', ICONS.textSize);
    const fontTool = el('button', 'canvas-tool canvas-font-tool');
    fontTool.type = 'button';
    fontTool.title = 'Font';
    fontTool.setAttribute('aria-label', 'Font');
    // How the value is set within the shape: across, then down.
    const alignButtons = new Map<AlignAcross | AlignDown, HTMLButtonElement>();
    const alignGroup = (label: string, choices: readonly [AlignAcross | AlignDown, string][]): HTMLElement => {
        const group = el('div', 'canvas-align');
        group.setAttribute('role', 'group');
        group.setAttribute('aria-label', label);
        for (const [choice, title] of choices) {
            const button = iconButton(title, title, ICONS[choice]);
            button.dataset.align = choice;
            alignButtons.set(choice, button);
            group.append(button);
        }
        return group;
    };
    const alignAcross = alignGroup('Align across', [['left', 'Align left'], ['center', 'Centre across'], ['right', 'Align right']]);
    const alignDown = alignGroup('Align down', [['top', 'Align top'], ['middle', 'Centre down'], ['bottom', 'Align bottom']]);
    const message = el('div', 'canvas-message');
    message.setAttribute('aria-live', 'polite');
    const divider = (): HTMLElement => el('span', 'canvas-toolbar-divider');
    const styleBar = el('div', 'canvas-style-group');
    styleBar.append(
        fillTool.button, divider(), lineTool.button, widthTool.button, dashTool.button, divider(),
        inkTool.button, sizeTool, fontTool, divider(), alignAcross, alignDown
    );
    // The grip at the palette's top: dragged, it carries the palette over
    // the desk to wherever it is wanted.
    const grip = el('div', 'canvas-toolbar-grip');
    grip.title = 'Drag to move the tools';
    grip.setAttribute('aria-hidden', 'true');
    toolbar.append(grip, undoBtn, redoBtn, divider(), styleBar);
    const fx = el('span', 'canvas-fx', 'fx');
    fx.setAttribute('aria-hidden', 'true');
    formulaBar.append(nameBox, fx, formula);
    const scroller = el('div', 'canvas-scroll');
    scroller.tabIndex = 0;
    scroller.setAttribute('aria-label', 'Shapes');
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
    // Under the header only the formula bar; the page is centred on the
    // desk, the style tools float over it as a drawing program's tool
    // palette, and what a command says floats over the desk's foot.
    const work = el('div', 'canvas-work');
    work.append(toolbar, scroller, message);
    root.append(formulaBar, work, tabBar);

    const say = (text: string): void => { message.textContent = text; };

    // ── The floating palette ─────────────────────────────────────────────────
    // On a desktop the style tools float over the desk, as a drawing
    // program's tool palette: taken by their grip, they go where they are
    // put, kept inside the work area, and are found there next time. On a
    // phone they stand in a row under the canvas and do not float.
    const floating = (): boolean => getComputedStyle(toolbar).position === 'absolute';
    const readPalettePlace = (): { x: number; y: number } | undefined => {
        try {
            const saved = JSON.parse(globalThis.localStorage?.getItem(PALETTE_PLACE_KEY) ?? 'null') as unknown;
            if (saved !== null && typeof saved === 'object'
                && typeof (saved as { x?: unknown }).x === 'number' && typeof (saved as { y?: unknown }).y === 'number') {
                return saved as { x: number; y: number };
            }
        } catch {
            // A place is a convenience; the palette works without it.
        }
        return undefined;
    };
    const writePalettePlace = (place: { x: number; y: number }): void => {
        try {
            globalThis.localStorage?.setItem(PALETTE_PLACE_KEY, JSON.stringify(place));
        } catch {
            // A place is a convenience; the palette works without it.
        }
    };
    let palettePlace = readPalettePlace() ?? { x: 8, y: 8 };
    const placePalette = (place: { x: number; y: number }): void => {
        if (!floating()) {
            toolbar.style.left = '';
            toolbar.style.top = '';
            return;
        }
        const most = {
            x: Math.max(0, work.clientWidth - toolbar.offsetWidth),
            y: Math.max(0, work.clientHeight - toolbar.offsetHeight),
        };
        const x = Math.round(Math.max(0, Math.min(place.x, most.x)));
        const y = Math.round(Math.max(0, Math.min(place.y, most.y)));
        toolbar.style.left = `${x}px`;
        toolbar.style.top = `${y}px`;
    };
    grip.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || !floating()) return;
        event.preventDefault();
        grip.setPointerCapture(event.pointerId);
        const start = { x: event.clientX, y: event.clientY, left: toolbar.offsetLeft, top: toolbar.offsetTop };
        toolbar.classList.add('is-moving');
        const onMove = (move: PointerEvent): void => {
            placePalette({ x: start.left + move.clientX - start.x, y: start.top + move.clientY - start.y });
        };
        const onUp = (): void => {
            grip.removeEventListener('pointermove', onMove);
            grip.removeEventListener('pointerup', onUp);
            grip.removeEventListener('pointercancel', onUp);
            toolbar.classList.remove('is-moving');
            palettePlace = { x: toolbar.offsetLeft, y: toolbar.offsetTop };
            writePalettePlace(palettePlace);
        };
        grip.addEventListener('pointermove', onMove);
        grip.addEventListener('pointerup', onUp);
        grip.addEventListener('pointercancel', onUp);
    });
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => placePalette(palettePlace)).observe(work);
    else window.addEventListener('resize', () => placePalette(palettePlace));

    const findCard = (id: string | undefined): Card | undefined => sheet().cards.find((card) => card.id === id);
    const selectedCard = (): Card | undefined =>
        findCard(selection?.cardId ?? (picked.size === 1 ? [...picked][0] : undefined));
    /** The cards a card command acts on: those chosen whole, else the selected one, in the sheet's order. */
    const chosenCards = (): Card[] => {
        if (picked.size === 0) {
            const card = selectedCard();
            return card ? [card] : [];
        }
        return sheet().cards.filter((card) => picked.has(card.id));
    };
    const changed = (): void => {
        onChanged();
        recompute();
    };

    // ── Working the cards out ────────────────────────────────────────────────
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
                values = new Map(results.map((result) => [ids[result.card]!, result]));
                paintValues();
            })
            .catch((error: unknown) => {
                if (run === generation) say(`The shapes could not be worked out: ${String(error)}`);
            });
    };

    const paintValues = (): void => {
        for (const cell of surface.querySelectorAll<HTMLElement>('.card-cell')) {
            const card = findCard(cell.dataset.card);
            const shown = cell.querySelector<HTMLElement>('.card-cell-value');
            if (!card || !shown) continue;
            const result = values.get(card.id);
            cell.classList.toggle('is-error', result?.error !== undefined);
            if (!card.cell || !result) {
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
        }
        paintFormulaBar();
    };

    // ── Drawing ──────────────────────────────────────────────────────────────
    /** The shown sheet's page: the Canvas, in the silver ratio, standing as the sheet does. */
    const page = (): Rect => pageRect(sheet().orientation);
    const sizeSurface = (): void => {
        const { width, height } = page();
        surface.style.width = `${width}px`;
        surface.style.height = `${height}px`;
        surface.dataset.orientation = sheet().orientation;
    };

    /** Places `element` where `rect` is on the canvas. */
    const placeElement = (element: HTMLElement, rect: Rect): void => {
        element.style.left = `${rect.x}px`;
        element.style.top = `${rect.y}px`;
        element.style.width = `${rect.width}px`;
        element.style.height = `${rect.height}px`;
    };

    const cardElement = (card: Card): HTMLElement => {
        const element = el('div', 'card');
        element.dataset.card = card.id;
        placeElement(element, cardRect(card));
        // The card is its cell, cut to its outline; the shade under it draws
        // the outline's edge and shadow the same way for every outline.
        const outline = cardOutline(card.corners);
        const { style } = card;
        // A shape with no fill casts no shadow: the desk shows through it.
        if (style.fill !== 'none') {
            const shade = el('div', 'card-shade');
            const edge = el('div', 'card-shade-edge');
            if (outline) edge.style.clipPath = outline;
            shade.append(edge);
            element.append(shade);
        }
        const paper = el('div', 'card-paper');
        const cell = el('div', `card-cell font-${style.font}`);
        cell.dataset.card = card.id;
        if (outline) cell.style.clipPath = outline;
        cell.style.background = cssColor(style.fill);
        cell.style.setProperty('--card-ink', cssColor(style.textColor));
        cell.style.fontSize = `${TEXT_SIZE_PX[style.textSize]}px`;
        // The value is set in the room its outline holds, by the card's alignment.
        const place = textPlace(card.corners, card.align);
        const text = el('div', `card-text align-${card.align.across} align-${card.align.down}`);
        const percent = (at: number): string => `${Math.round(at * 10000) / 100}%`;
        Object.assign(text.style, { left: percent(place.left), top: percent(place.top), width: percent(place.width), height: percent(place.height) });
        text.append(el('span', 'card-cell-value'));
        cell.append(text);
        paper.append(cell);
        const line = outlineLine(card);
        if (line) paper.append(line);
        element.append(paper);
        // A selected card is marked outside its edge, never inside: a faint
        // glow of the header's moving gradient around it, and handles at its
        // corners and edge midpoints that shape it.
        if (selection?.cardId === card.id || picked.has(card.id)) {
            element.classList.add('is-active');
            const glow = el('div', 'card-glow');
            const halo = el('div', 'card-glow-shape');
            if (outline) halo.style.clipPath = outline;
            glow.append(halo);
            element.append(glow);
            if (selection?.cardId === card.id) {
                for (const at of HANDLES) {
                    const handle = el('div', 'card-handle');
                    handle.dataset.at = at;
                    handle.dataset.card = card.id;
                    element.append(handle);
                }
            }
        }
        return element;
    };

    /**
     * The line drawn along a shape's outline, as its style gives it: centred
     * on the edge, its width in pixels whatever the shape's size, so a circle
     * and a square of one width look alike. None for a shape with no line.
     */
    const outlineLine = (card: Card): SVGSVGElement | null => {
        const { line, lineWidth, lineStyle } = card.style;
        if (line === 'none' || lineWidth === 0) return null;
        const svg = document.createElementNS(SVG, 'svg');
        svg.setAttribute('class', 'card-line');
        svg.setAttribute('viewBox', '0 0 100 100');
        svg.setAttribute('preserveAspectRatio', 'none');
        svg.setAttribute('aria-hidden', 'true');
        const path = card.corners === 0
            ? document.createElementNS(SVG, 'ellipse')
            : document.createElementNS(SVG, 'polygon');
        if (card.corners === 0) {
            for (const [name, value] of [['cx', '50'], ['cy', '50'], ['rx', '50'], ['ry', '50']] as const) path.setAttribute(name, value);
        } else {
            path.setAttribute('points', outlineCorners(card.corners).map(([x, y]) => `${x * 100},${y * 100}`).join(' '));
        }
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', cssColor(line));
        path.setAttribute('stroke-width', String(lineWidth));
        path.setAttribute('stroke-linejoin', 'miter');
        path.setAttribute('vector-effect', 'non-scaling-stroke');
        const dashes = lineDashes(lineStyle, lineWidth);
        if (dashes) path.setAttribute('stroke-dasharray', dashes);
        svg.append(path);
        return svg;
    };

    const draw = (): void => {
        surface.replaceChildren(...sheet().cards.map(cardElement));
        paintTabs();
        sizeSurface();
        paintValues();
        paintCardBar();
    };

    // ── The style tools and the name box ─────────────────────────────────────
    /** The shape whose style the tools show: the selected one, or the first chosen. */
    const styledCard = (): Card | undefined => chosenCards()[0];

    const paintCardBar = (): void => {
        const card = styledCard();
        const style = card?.style;
        for (const tool of [fillTool.button, lineTool.button, widthTool.button, dashTool.button, inkTool.button, sizeTool, fontTool]) {
            tool.disabled = !card;
        }
        const swatch = (bar: HTMLElement, color: string | undefined): void => {
            bar.classList.toggle('is-none', color === 'none');
            bar.style.background = color && color !== 'none' ? cssColor(color) : '';
        };
        swatch(fillTool.bar, style?.fill);
        swatch(lineTool.bar, style?.line);
        swatch(inkTool.bar, style?.textColor);
        widthTool.bar.replaceChildren(linePreview(style?.lineWidth ?? 1, 'solid', 22));
        dashTool.bar.replaceChildren(linePreview(Math.max(1, style?.lineWidth ?? 1), style?.lineStyle ?? 'solid', 22));
        fontTool.textContent = 'Aa';
        fontTool.title = `Font: ${FONT_NAMES[style?.font ?? DEFAULT_STYLE.font]}`;
        fontTool.className = `canvas-tool canvas-font-tool font-${style?.font ?? DEFAULT_STYLE.font}`;
        for (const [choice, button] of alignButtons) {
            button.disabled = !card;
            button.setAttribute('aria-pressed', String(card !== undefined && (card.align.across === choice || card.align.down === choice)));
        }
    };

    /** Gives the chosen shapes the style part `key` as `value`. */
    const restyle = <K extends keyof CardStyle>(key: K, value: CardStyle[K]): void => {
        if (!styleCards(chosenCards(), key, value)) return;
        draw();
        onChanged();
    };

    /**
     * Opens a panel of choices under `anchor`, each drawn as what it gives, the
     * one the chosen shapes have marked; a choice closes it.
     */
    const openChoices = (
        anchor: HTMLElement,
        label: string,
        className: string,
        // `null` keeps a place empty, so the palette's columns line up.
        choices: readonly ({ readonly content: Node | string; readonly title: string; readonly chosen: boolean; readonly run: () => void } | null)[],
        extra?: (close: () => void) => HTMLElement
    ): void => {
        const panel = el('div', `canvas-choices ${className}`);
        panel.setAttribute('role', 'dialog');
        panel.setAttribute('aria-label', label);
        const close = (): void => {
            panel.remove();
            document.removeEventListener('pointerdown', onOutside, true);
            window.removeEventListener('resize', close);
        };
        const onOutside = (event: PointerEvent): void => {
            if (!panel.contains(event.target as Node) && !anchor.contains(event.target as Node)) close();
        };
        for (const choice of choices) {
            if (!choice) {
                panel.append(el('span'));
                continue;
            }
            const button = el('button', 'canvas-choice');
            button.type = 'button';
            button.title = choice.title;
            button.setAttribute('aria-label', choice.title);
            button.setAttribute('aria-pressed', String(choice.chosen));
            button.append(choice.content);
            button.addEventListener('click', () => {
                close();
                choice.run();
                anchor.focus();
            });
            panel.append(button);
        }
        if (extra) panel.append(extra(close));
        panel.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                close();
                anchor.focus();
            }
        });
        document.body.append(panel);
        // Beside a tool in the column of tools, under one in a row of them.
        const box = anchor.getBoundingClientRect();
        const beside = floating();
        const top = beside ? box.top : box.bottom + 4;
        const left = beside ? box.right + 6 : box.left;
        panel.style.top = `${Math.max(4, Math.min(top, window.innerHeight - panel.offsetHeight - 4))}px`;
        panel.style.left = `${Math.max(4, Math.min(left, window.innerWidth - panel.offsetWidth - 4))}px`;
        document.addEventListener('pointerdown', onOutside, true);
        window.addEventListener('resize', close);
        (panel.querySelector<HTMLElement>('[aria-pressed="true"]') ?? panel.querySelector<HTMLElement>('button'))?.focus();
    };

    /** The palette: none, white and black, then grey and the four hues in four densities each, and any colour besides. */
    const openPalette = (anchor: HTMLElement, label: string, key: 'fill' | 'line' | 'textColor'): void => {
        const current = styledCard()?.style[key];
        const chip = (color: string): HTMLElement => {
            const shown = el('span', `canvas-chip${color === 'none' ? ' is-none' : ''}`);
            if (color !== 'none') shown.style.background = cssColor(color);
            return shown;
        };
        const named = (color: string): string => {
            if (color === 'none') return key === 'textColor' ? 'None' : key === 'fill' ? 'No fill' : 'No line';
            const [hue, density] = color.split('-');
            return density ? `${hue![0]!.toUpperCase()}${hue!.slice(1)} ${density}` : `${color[0]!.toUpperCase()}${color.slice(1)}`;
        };
        // A first row of none (but for text), white and black, then a row per hue, pale to deep.
        const first = [...(key === 'textColor' ? [] : ['none']), 'white', 'black'];
        const colors: (string | null)[] = [
            ...first, ...Array<null>(DENSITIES.length - first.length).fill(null),
            ...HUES.flatMap((hue) => DENSITIES.map((density) => `${hue}-${density}`))
        ];
        const choices = colors.map((color) => color === null ? null
            : { content: chip(color), title: named(color), chosen: current === color, run: () => restyle(key, color) });
        openChoices(anchor, label, 'is-palette', choices, (close) => {
            // Any colour, beyond the palette's.
            const other = el('label', 'canvas-choice-other');
            const input = el('input');
            input.type = 'color';
            input.value = current?.startsWith('#') ? current : '#000000';
            input.addEventListener('change', () => {
                close();
                restyle(key, input.value.toLowerCase());
            });
            other.append(input, el('span', undefined, 'Other…'));
            return other;
        });
    };

    /** A line `width` pixels wide drawn as `style`, `length` long, for a tool or a choice. */
    function linePreview(width: number, style: LineStyle, length: number): SVGSVGElement {
        const svg = document.createElementNS(SVG, 'svg');
        svg.setAttribute('width', String(length));
        svg.setAttribute('height', '8');
        svg.setAttribute('aria-hidden', 'true');
        if (width > 0) {
            const line = document.createElementNS(SVG, 'line');
            for (const [name, value] of [['x1', '0'], ['y1', '4'], ['x2', String(length)], ['y2', '4']] as const) line.setAttribute(name, value);
            line.setAttribute('stroke', 'currentColor');
            line.setAttribute('stroke-width', String(width));
            const dashes = lineDashes(style, width);
            if (dashes) line.setAttribute('stroke-dasharray', dashes);
            svg.append(line);
        }
        return svg;
    }

    fillTool.button.addEventListener('click', () => openPalette(fillTool.button, 'Fill colour', 'fill'));
    lineTool.button.addEventListener('click', () => openPalette(lineTool.button, 'Line colour', 'line'));
    inkTool.button.addEventListener('click', () => openPalette(inkTool.button, 'Text colour', 'textColor'));
    widthTool.button.addEventListener('click', () => {
        const current = styledCard()?.style.lineWidth;
        openChoices(widthTool.button, 'Line width', 'is-list', LINE_WIDTHS.map((width) => {
            const row = el('span', 'canvas-choice-row');
            row.append(linePreview(width, 'solid', 48), el('span', undefined, width === 0 ? 'None' : `${width} px`));
            return { content: row, title: width === 0 ? 'No line' : `${width} px`, chosen: current === width, run: () => restyle('lineWidth', width) };
        }));
    });
    dashTool.button.addEventListener('click', () => {
        const style = styledCard()?.style;
        openChoices(dashTool.button, 'Line style', 'is-list', LINE_STYLES.map((dash) => {
            const name = { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted', 'dash-dot': 'Dash-dot' }[dash];
            const row = el('span', 'canvas-choice-row');
            row.append(linePreview(Math.max(1, style?.lineWidth ?? 1), dash, 48), el('span', undefined, name));
            return { content: row, title: name, chosen: style?.lineStyle === dash, run: () => restyle('lineStyle', dash) };
        }));
    });
    sizeTool.addEventListener('click', () => {
        const current = styledCard()?.style.textSize;
        openChoices(sizeTool, 'Text size', 'is-list', TEXT_SIZES.map((size) => {
            const row = el('span', 'canvas-choice-row');
            const sample = el('span', 'canvas-size-sample', 'A');
            sample.style.fontSize = `${Math.min(TEXT_SIZE_PX[size], 34)}px`;
            row.append(sample, el('span', undefined, `${TEXT_SIZE_NAMES[size]} · ${TEXT_SIZE_PX[size]} px`));
            return { content: row, title: TEXT_SIZE_NAMES[size], chosen: current === size, run: () => restyle('textSize', size) };
        }));
    });
    fontTool.addEventListener('click', () => {
        const current = styledCard()?.style.font;
        openChoices(fontTool, 'Font', 'is-list', FONTS.map((font) => {
            const row = el('span', `canvas-choice-row font-${font}`, `${FONT_NAMES[font]} · 120 あじさい`);
            return { content: row, title: FONT_NAMES[font], chosen: current === font, run: () => restyle('font', font) };
        }));
    });

    const commitName = (): void => {
        const card = selection ? selectedCard() : undefined;
        if (!card) return;
        const name = nameBox.value.trim();
        if (name === card.name) return;
        if (!renameCard(bookCards(sheets), card, name)) {
            say(`'${name}' cannot name a shape: use one word with no . or :, not shaped like an address, and not the name of another shape.`);
            nameBox.value = card.name;
            return;
        }
        say('');
        draw();
        changed();
    };

    nameBox.addEventListener('change', commitName);
    nameBox.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
            event.preventDefault();
            commitName();
            scroller.focus({ preventScroll: true });
        } else if (event.key === 'Escape') {
            event.preventDefault();
            nameBox.value = selectedCard()?.name ?? '';
            scroller.focus({ preventScroll: true });
        }
    });
    for (const [choice, button] of alignButtons) {
        button.addEventListener('click', () => {
            const cards = chosenCards();
            if (cards.length === 0) return;
            const across = choice === 'left' || choice === 'center' || choice === 'right';
            let moved = false;
            for (const card of cards) {
                const align = across ? { ...card.align, across: choice } : { ...card.align, down: choice as AlignDown };
                if (align.across === card.align.across && align.down === card.align.down) continue;
                card.align = align;
                moved = true;
            }
            if (!moved) return;
            draw();
            onChanged();
        });
    }
    /** Gives the chosen shapes the outline of `corners` corners (0, an ellipse). */
    const reshape = (corners: number): void => {
        let changedAny = false;
        for (const card of chosenCards()) if (setCorners(card, corners)) changedAny = true;
        if (!changedAny) return;
        draw();
        onChanged();
    };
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

    // ── The formula bar ──────────────────────────────────────────────────────
    const paintFormulaBar = (): void => {
        const card = selection ? selectedCard() : undefined;
        // A phone shows the formula bar only while there is a card to edit.
        root.classList.toggle('has-selection', Boolean(card));
        if (!card) {
            if (document.activeElement !== nameBox) nameBox.value = '';
            nameBox.disabled = true;
            if (document.activeElement !== formula) formula.value = '';
            formula.disabled = true;
            return;
        }
        formula.disabled = false;
        nameBox.disabled = false;
        if (document.activeElement !== nameBox) nameBox.value = card.name;
        if (document.activeElement !== formula) formula.value = card.cell?.text ?? '';
    };

    const writeCard = (card: Card, text: string): void => {
        if ((card.cell?.text ?? '') === text) return;
        setCardText(card, text);
        changed();
    };

    formula.addEventListener('keydown', (event) => {
        const card = selectedCard();
        if (!card || !selection) return;
        if (event.key === 'Enter') {
            event.preventDefault();
            writeCard(card, formula.value);
            scroller.focus();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            formula.value = card.cell?.text ?? '';
            scroller.focus();
        }
    });
    formula.addEventListener('change', () => {
        const card = selectedCard();
        if (card && selection) writeCard(card, formula.value);
    });

    // ── Selecting and editing cards ──────────────────────────────────────────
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

    let editor: HTMLInputElement | null = null;

    const startEdit = (initial?: string): void => {
        const card = selectedCard();
        if (!card || !selection) return;
        const element = surface.querySelector<HTMLElement>(`.card[data-card="${card.id}"]`);
        const cell = element?.querySelector<HTMLElement>('.card-cell');
        const text = cell?.querySelector<HTMLElement>('.card-text');
        if (!element || !cell || !text) return;
        // The text is typed where the value stands, with no frame or shade:
        // the caret alone shows the card is being written in.
        element.classList.add('is-editing');
        text.querySelector('.card-cell-value')?.replaceChildren();
        const input = el('input', `card-cell-editor align-${card.align.across}`);
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.value = initial ?? card.cell?.text ?? '';
        text.append(input);
        editor = input;
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
        let finished = false;
        const finish = (commit: boolean): void => {
            if (finished) return;
            finished = true;
            editor = null;
            if (commit) writeCard(card, input.value);
            input.remove();
            scroller.focus();
            draw();
        };
        input.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === 'Tab') {
                event.preventDefault();
                finish(true);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                finish(false);
            }
            event.stopPropagation();
        });
        input.addEventListener('input', () => { formula.value = input.value; });
        input.addEventListener('blur', () => finish(true));
    };

    const clearSelected = (): void => {
        const card = selectedCard();
        if (card && selection) writeCard(card, '');
    };

    /** Moves the chosen cards one square, as a drawing program nudges shapes, unless one would land over another. */
    const nudge = (columns: number, rows: number): void => {
        const cards = chosenCards();
        if (cards.length === 0) return;
        const outcome = arrangeApart(sheet().cards, () => {
            let moved = false;
            for (const card of cards) {
                const x = snapToGrid(card.x + columns * SQUARE);
                const y = snapToGrid(card.y + rows * SQUARE);
                if (x !== card.x || y !== card.y) moved = true;
                card.x = x;
                card.y = y;
            }
            return moved;
        }, page());
        if (outcome === 'overlap') say('Shapes cannot overlap: there is another shape in the way.');
        if (outcome === 'outside') say('Shapes stay on the page: that would take one past its edge.');
        if (outcome !== 'moved') return;
        say('');
        draw();
        onChanged();
    };

    scroller.addEventListener('keydown', (event) => {
        if (editor || event.target !== scroller) return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        const moves: Record<string, [number, number]> = {
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0]
        };
        const move = moves[event.key];
        if (move && (selection || picked.size > 0)) {
            event.preventDefault();
            nudge(move[0], move[1]);
            return;
        }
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
        if (event.key === 'Enter' || event.key === 'F2') {
            event.preventDefault();
            startEdit();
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

    const cellUnder = (x: number, y: number): { card: Card } | null => {
        const target = document.elementFromPoint(x, y)?.closest<HTMLElement>('.card-cell');
        const card = findCard(target?.dataset.card);
        return card ? { card } : null;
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

    // The right button opens its menu when it is let go, wherever the
    // platform would open its own, so a drag with it can choose shapes first:
    // over a shape, the shape's menu; over the empty canvas, the new-shape
    // menu. A touch screen has no right button: a long press opens them.
    /** Whether the press in progress has opened its menu, so it opens once and moves nothing. */
    let pressMenuShown = false;
    const openPressMenu = (x: number, y: number): void => {
        if (pressMenuShown) return;
        pressMenuShown = true;
        const hit = cellUnder(x, y);
        if (!hit) {
            openNewShapeMenu({ x, y });
            return;
        }
        if (!picked.has(hit.card.id) && selection?.cardId !== hit.card.id) pick([hit.card]);
        openArrangeMenu({ x, y });
    };
    surface.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        // A long press on a touch screen has no button to let go.
        if ((event as PointerEvent).pointerType === 'touch' || lastPressWasTouch) openPressMenu(event.clientX, event.clientY);
    });
    let lastPressWasTouch = false;
    /** How long a touch must rest to open the menu, in milliseconds. */
    const LONG_PRESS = 500;
    /** Opens the press's menu after a touch rests in place, as not every touch screen sends a context menu. */
    const watchLongPress = (event: PointerEvent): void => {
        const timer = window.setTimeout(() => {
            stop();
            openPressMenu(event.clientX, event.clientY);
        }, LONG_PRESS);
        const onMove = (moved: PointerEvent): void => {
            if (Math.hypot(moved.clientX - event.clientX, moved.clientY - event.clientY) >= MOVE_THRESHOLD * 2) stop();
        };
        const stop = (): void => {
            window.clearTimeout(timer);
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', stop);
            window.removeEventListener('pointercancel', stop);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', stop);
        window.addEventListener('pointercancel', stop);
    };

    surface.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 && event.button !== 2) return;
        lastPressWasTouch = event.pointerType === 'touch';
        pressMenuShown = false;
        if (lastPressWasTouch) watchLongPress(event);
        // A press elsewhere finishes the edit in progress first.
        editor?.blur();
        const right = event.button === 2;
        // A handle of the selected card shapes it.
        const handle = (event.target as HTMLElement).closest<HTMLElement>('.card-handle');
        const shaped = findCard(handle?.dataset.card);
        if (handle && shaped && !right) {
            event.preventDefault();
            scroller.focus({ preventScroll: true });
            startResize(event, shaped, handle.dataset.at as Handle);
            return;
        }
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
            follow(event, () => {}, (_travelled, last) => openPressMenu(last.clientX, last.clientY));
            return;
        }
        if (event.ctrlKey || event.metaKey || event.shiftKey) {
            // Ctrl+click or Shift+click adds a card to the chosen, or takes it out.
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
            // without moving, it selects that card alone.
            let moving: ((move: PointerEvent | null) => void) | null = null;
            follow(event, (move) => {
                if (pressMenuShown && !moving) return;
                moving ??= startMove(chosenCards(), card, startX, startY);
                moving(move);
            }, (travelled) => {
                if (moving) moving(null);
                if (!travelled && !pressMenuShown) select({ cardId: card.id });
            });
            return;
        }
        if (selection?.cardId !== card.id) select({ cardId: card.id });
        // A card is taken anywhere, as a shape is in a drawing program: a
        // press selects it, and moving on from it moves it.
        let moving: ((move: PointerEvent | null) => void) | null = null;
        follow(event, (move) => {
            // A long press opened the menu: the press moves nothing after it.
            if (pressMenuShown && !moving) return;
            moving ??= startMove([card], card, startX, startY);
            moving(move);
        }, () => moving?.(null));
    });

    /**
     * Shapes `card` by the handle `at`, taken at the press `event`: the edges
     * the handle stands on follow the pointer, square by square, the card
     * never smaller than one square; let go over another card, it goes back
     * as it was.
     */
    const startResize = (event: PointerEvent, card: Card, at: Handle): void => {
        const element = surface.querySelector<HTMLElement>(`.card[data-card="${card.id}"]`);
        if (!element) return;
        const before = cardRect(card);
        const others = sheet().cards.filter((other) => other !== card).map(cardRect);
        const from = surfacePoint(event);
        // A shape is not stretched past the page's edge.
        const bound = page();
        let shaped = before;
        let blocked = false;
        element.classList.add('is-resizing');
        follow(event, (move) => {
            const to = surfacePoint(move);
            const dx = to.x - from.x;
            const dy = to.y - from.y;
            let left = before.x;
            let top = before.y;
            let right = before.x + before.width;
            let bottom = before.y + before.height;
            if (at.includes('w')) left = Math.min(snapToGrid(before.x + dx), right - SQUARE);
            if (at.includes('e')) right = Math.max(Math.min(snapToGrid(right + dx), Math.max(bound.width, right)), left + SQUARE);
            if (at.includes('n')) top = Math.min(snapToGrid(before.y + dy), bottom - SQUARE);
            if (at.includes('s')) bottom = Math.max(Math.min(snapToGrid(bottom + dy), Math.max(bound.height, bottom)), top + SQUARE);
            shaped = { x: left, y: top, width: right - left, height: bottom - top };
            blocked = others.some((other) => rectsOverlap(shaped, other));
            placeElement(element, shaped);
            element.classList.toggle('is-blocked', blocked);
        }, () => {
            element.classList.remove('is-resizing', 'is-blocked');
            if (blocked) {
                placeElement(element, before);
                say('Shapes cannot overlap: a shape cannot grow over another.');
                return;
            }
            say('');
            if (shaped.x === before.x && shaped.y === before.y && shaped.width === before.width && shaped.height === before.height) return;
            card.x = shaped.x;
            card.y = shaped.y;
            resizeCard(card, shaped.height / SQUARE, shaped.width / SQUARE);
            draw();
            onChanged();
        });
    };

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
                openPressMenu(last.clientX, last.clientY);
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
        // Nor past the page's right or bottom edge.
        const { width: pageWidth, height: pageHeight } = page();
        const most = {
            x: Math.max(...cards.map((card) => card.x + card.columns * SQUARE)),
            y: Math.max(...cards.map((card) => card.y + card.rows * SQUARE))
        };
        let shift = { x: 0, y: 0 };
        let blocked = false;
        return (move: PointerEvent | null): void => {
            if (move) {
                const at = snapRect({ ...cardRect(lead), x: lead.x + move.clientX - startX, y: lead.y + move.clientY - startY });
                shift = {
                    x: Math.max(-least.x, Math.min(at.x - lead.x, pageWidth - most.x)),
                    y: Math.max(-least.y, Math.min(at.y - lead.y, pageHeight - most.y))
                };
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
                say('Shapes cannot overlap: drop a shape where it lies over no other.');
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
            say(`The ${cards.length} shapes cannot be arranged so: some would lie over another shape.`);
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
            say('Choose two or more shapes to align: drag a box around them on the empty canvas, or Ctrl+click each.');
            return;
        }
        arranged(cards, () => alignCards(cards, how));
    };
    const distribute = (axis: 'horizontal' | 'vertical'): void => {
        const cards = chosenCards();
        if (cards.length < 3) {
            say('Choose three or more shapes to space evenly: drag a box around them on the empty canvas, or Ctrl+click each.');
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
        // The outline, as a drawing program's tools offer it: the shape's own
        // marked, and every count of corners one step further.
        const own = new Set(chosenCards().map((card) => card.corners));
        const mark = (corners: number, label: string): string => (own.size === 1 && own.has(corners) ? `${label} ✓` : label);
        entries.push(
            ...OUTLINE_NAMES.map(([corners, name]): MenuEntry => ({ label: mark(corners, name), run: () => reshape(corners) })),
            { label: 'More outlines…', run: () => showPopupMenu(at, 'Outline', CORNER_CHOICES.map((corners) => ({ label: mark(corners, outlineName(corners)), run: () => reshape(corners) }))) },
            'separator',
            { label: count === 1 ? 'Delete shape' : `Delete ${count} shapes`, run: deleteCard }
        );
        showPopupMenu(at, 'Shape', entries);
    };

    /**
     * The right-click menu of the empty canvas: a new shape of each outline,
     * made where the menu was opened, as a drawing program's tools make one
     * where they are used.
     */
    const openNewShapeMenu = (at: { x: number; y: number }): void => {
        const box = surface.getBoundingClientRect();
        const point = { x: at.x - box.left, y: at.y - box.top };
        const make = (corners: number): void => {
            const card = newCardAt(sheet().cards, makeId(), point, corners, bookCards(sheets));
            if (card && !rectHolds(page(), cardRect(card))) {
                say('There is no room for a new shape there: it would run past the page\'s edge.');
                return;
            }
            if (!card) {
                say('There is no room for a new shape there: shapes cannot overlap.');
                return;
            }
            placeNew(card);
        };
        showPopupMenu(at, 'New shape', [
            ...OUTLINE_NAMES.map(([corners, name]): MenuEntry => ({ label: `New ${name.toLowerCase()}`, run: () => make(corners) })),
            { label: 'New shape with more corners…', run: () => showPopupMenu(at, 'New shape', CORNER_CHOICES.map((corners) => ({ label: outlineName(corners), run: () => make(corners) }))) }
        ]);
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
        if (count > 0 && !window.confirm(`Delete ${gone.name} and its ${count} shape${count === 1 ? '' : 's'}? A formula that reads them will say so.`)) return;
        sheets.splice(active, 1);
        active = Math.min(active, sheets.length - 1);
        selection = null;
        say(`Deleted ${gone.name}.`);
        draw();
        changed();
    };

    /** Stands the shown sheet's page as `orientation`, if every shape still lies on it. */
    const turnPage = (orientation: Orientation): void => {
        const shown = sheet();
        if (shown.orientation === orientation) return;
        if (!cardsFitPage(shown.cards, orientation)) {
            say(`The page cannot stand ${orientation === 'portrait' ? 'upright' : 'wide'}: some shapes would lie past its edge. Move them in first.`);
            return;
        }
        shown.orientation = orientation;
        say('');
        draw();
        onChanged();
    };

    const openSheetMenu = (tab: HTMLElement): void => {
        const standing = sheet().orientation;
        showPopupMenu(tab, 'Sheet', [
            { label: 'Rename', run: () => renameSheetAt(active, tab) },
            ...(sheets.length > 1 ? [{ label: 'Delete', run: deleteSheet }] : []),
            'separator',
            { label: standing === 'landscape' ? 'Landscape ✓' : 'Landscape', run: () => turnPage('landscape') },
            { label: standing === 'portrait' ? 'Portrait ✓' : 'Portrait', run: () => turnPage('portrait') },
            'separator',
            { label: 'Print…', shortcut: 'Ctrl+P', run: () => window.print() }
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
    /** Puts `card` on the shown sheet, selected. */
    function placeNew(card: Card): void {
        say('');
        sheet().cards.push(card);
        selection = { cardId: card.id };
        picked = new Set();
        draw();
        changed();
        surface.querySelector(`.card[data-card="${card.id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        scroller.focus({ preventScroll: true });
    }

    // ── Printing ─────────────────────────────────────────────────────────────
    // The page prints whole and alone, as large as the paper holds it: a copy
    // of it, without the marks of selection, drawn in an SVG that scales it
    // to the paper. As the page is in the silver ratio it fills any A or B
    // paper edge to edge, standing the way the sheet does.
    let printed: HTMLElement | null = null;
    const pageStyle = document.createElement('style');
    document.head.append(pageStyle);
    const preparePrint = (): void => {
        printed?.remove();
        if (sheets.length === 0) return;
        editor?.blur();
        const { width, height } = page();
        pageStyle.textContent = `@page { size: ${sheet().orientation}; margin: 0; }`;
        const copy = surface.cloneNode(true) as HTMLElement;
        copy.querySelectorAll('.card-glow, .card-handle, .canvas-band').forEach((each) => each.remove());
        copy.querySelectorAll('.is-active').forEach((each) => each.classList.remove('is-active'));
        const svg = document.createElementNS(SVG, 'svg');
        svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
        svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
        const holder = document.createElementNS(SVG, 'foreignObject');
        for (const [name, value] of [['x', '0'], ['y', '0'], ['width', String(width)], ['height', String(height)]] as const) holder.setAttribute(name, value);
        holder.append(copy);
        svg.append(holder);
        printed = el('div', 'print-page');
        printed.append(svg);
        document.body.append(printed);
    };
    window.addEventListener('beforeprint', preparePrint);
    window.addEventListener('afterprint', () => {
        printed?.remove();
        printed = null;
    });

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
        }
    };
};
