// The Sheet's workspace (src/rikyu-builder/SPECIFICATION.md): under the
// header, the formula bar, and under it the panel (handed in by the app) and
// the canvas, the grey area on which the shown sheet's page lies; shapes
// stand on the page where the author puts them, as in a drawing program. A
// shape is one cell, shaped by its handles on an unseen grid, holding a value
// or a formula, and what the page shows is what the shapes are: there is no
// separate print or layout view to arrange. Notes about the canvas show as a
// toast over its top. (In the code a shape is still a `Card`.)
//
// The rules are `card-model.ts`'s; this module draws them and takes the
// pointer and the keys. What a formula works out to is `sheet-engine.ts`'s,
// which asks the workbook's guest language, in turn with runs.

import { isGuestError, type GuestCatalog, type GuestExamples, type GuestLanguage, type GuestValue, type Notation } from './guest-language';
import { offerSuggestions, type NameContext } from './suggestions';
import { isPlainText, SheetEngine, type EngineShape, type ShapeResult } from './sheet-engine';
import { asSentence, browserSerial, serialPorts } from './serial-ports';
import {
    driveShapes,
    drivenCard,
    drivenOrder,
    EFFECT_ITEM_HINTS,
    effectExample,
    EFFECT_ITEM_NAMES,
    EFFECT_ITEMS,
    effectExtra,
    numberOf,
    risingEdges,
    SOUND_ITEMS,
    toneOf,
    voiceOf,
    type Drive,
    type Driven,
    type Effect,
    type EffectItem
} from './effects';
import { AJISAI_NOTATION, RIKYU_BUILDER_NOTATION, approximationOf, exactText, groupDigits, isNumber, overZero, shortExact, shortValue, showApproximation, showFixed, showValue } from './value-display';
import {
    alignCards,
    arrangeOnPage,
    bookCards,
    CORNER_CHOICES,
    NEW_SHAPE_CORNERS,
    ROUNDINGS,
    ROUNDING_NAMES,
    ELLIPSE,
    cardRect,
    cardsFitPage,
    pageRect,
    placeRect,
    pageTrim,
    gridOffset,
    innerTrim,
    INNER_TRIM,
    type Orientation,
    cssColor,
    DEFAULT_ALIGN,
    DEFAULT_STYLE,
    DENSITIES,
    distributeCards,
    duplicateCards,
    DECIMAL_PLACES,
    FONT_NAMES,
    FONTS,
    HUES,
    LINE_STYLES,
    LINE_WIDTHS,
    lineDashes,
    type BoxPart,
    newCardAt,
    outlineCorners,
    canRound,
    shapeCorners,
    shapeOutline,
    shapeRings,
    overlapPairs,
    outlineName,
    styleCards,
    takesNames,
    TEXT_SIZE_NAMES,
    TEXT_SIZE_PX, TEXT_LINE_PX,
    TEXT_SIZES,
    type CardStyle,
    type LineStyle,
    nameProblem,
    newSheet,
    readSavedBook,
    rectHolds,
    restackCards,
    type Restack,
    renameCard,
    renameWordCalls,
    resizeCard,
    saveBook,
    saveSheets,
    scopeOf,
    ancestorsOf,
    enclosingRect,
    parentOf,
    treeOrder,
    withDescendants,
    type Scope,
    BOOK_FORMAT,
    orientationOf,
    setOrientation,
    setCardText,
    setCorners,
    textPlace,
    type AlignAcross,
    type AlignDown,
    renameSheet,
    sheetNames,
    snapRect,
    snapToGrid,
    SQUARE,
    engineShapes,
    isShown,
    IMAGE_FITS,
    IMAGE_FIT_NAMES,
    imageCardSize,
    type CardImage,
    type ImageFit,
    TRIGGER,
    DEFAULT_CARD,
    silverSize,
    PICTURE_EXTRA,
    NEXT_EXTRA,
    SHOW_EXTRA,
    CHECK_EXTRA,
    namesTrigger,
    stateMovers,
    movesStates,
    reachedShapes,
    movesByChange,
    namesReach,
    RATE_EXTRA,
    ACCEPT_EXTRA,
    BAUD_EXTRA,
    serialBaud,
    DEFAULT_BAUD,
    RANGE_EXTRA,
    isRangeKind,
    acceptedKeys,
    clockRate,
    dueTicks,
    isSeed,
    DEFAULT_SEED,
    DEFAULT_RATE,
    boardGrid,
    type BoardGrid,
    activeRule,
    risingSounds,
    RULE_SOUND_HUES,
    RULE_SOUND_NAMES,
    RULE_SOUNDS,
    type RuleSound,
    type RuleTruth,
    checkVerdict,
    type ValueCheck,
    NEW_RULE,
    RULE_LOOKS,
    ruleExtra,
    type StyleRule,
    dropdownOptions,
    formulaOf,
    deleteTarget,
    inputKind,
    INPUT_KIND_NAMES,
    readableNames,
    INPUT_KINDS,
    plainValue,
    sameValue,
    squareTextSize,
    setInputKind,
    type InputKind,
    savedLibraries,
    type NameRules,
    type Alignment,
    type Card,
    type Rect,
    type SavedBook,
    type Sheet
} from './card-model';
import { createHistory, type KeptHistory } from './card-history';
import { readWorkbookFile, toWorkbookFile } from './book-store';
import { holdVoice, playSound, playTone, soundingVoices } from './rule-sounds';
import { connectionsOf, formulaParts, type Connections } from './kashin';
import { clampNotch, fractionOf, notchAt, readPadRange, rangeStep, rangeValue, readRange, type PadRange, type Range } from './range-input';
import { showPopupMenu, type MenuEntry, type SideMenu } from './menu-bar';
import { drawingPoint, paintDrawing, readDrawing, type Drawing } from './draw-items';
import { parseDelimited, pasteInto, rowsInSight, setSquare, TABLE_ROW_PX, tableBox, tableColumnWidths, tableView, viewSquareText, widestRow, type TableGrid, type TableView } from './table-values';
import { notTimeReason } from './time-values';
import {
    ARROWS, ARROW_NAMES, JOINS, JOIN_NAMES, arrowHead, arrowLength, drawnTextRoom, linkCurve, groupCards, joinOutlines, outerGroup,
    onRings, pixelRings, ringsClipPath, ringsPath, routeLine, routeLines, dropLooseLines, toPixels, turnCards, ungroupCards, withGroups,
    type Arrows, type Join, type Point, type Turn
} from './drawing';


/** Ajisai's examples, for a language that gives none of its own. */
const AJISAI_EXAMPLES: GuestExamples = {
    above: (name, n) => `${name} ${n} GT`,
    ticked: (name) => name,
    plus: (name, n) => `${name} ${n} ADD`,
    sharedCode: `[ 2 MUL ] 'TWICE' DEF\n[ [ 'O' 'I' 'T' ] ] 'PIECES' DEF`
};
/**
 * Whether a key belongs to text being composed by an input method (a
 * Japanese conversion): Enter there confirms the conversion and Escape
 * cancels it, so a field's own keys must leave it alone. The field keeps
 * it, as it does any key it takes, so no shortcut of the canvas sees it.
 */
const composing = (event: KeyboardEvent): boolean => {
    if (!event.isComposing && event.keyCode !== 229) return false;
    event.stopPropagation();
    return true;
};

/** The host's file dialogs, through which a workbook is saved to a file and opened from one. */
export interface WorkbookFiles {
    /** Saves `data` as JSON under a name the person may change; answers the name it was saved as. */
    readonly save: (name: string, data: unknown) => Promise<{ readonly filename: string }>;
    /** A JSON file the person chose, or null when they chose none. */
    readonly open: () => Promise<{ readonly filename: string; readonly text: string } | null>;
}

export interface WorkspaceCallbacks {
    /** The workbook changed: it is saved in Rikyu Builder's own store. */
    readonly onChanged: () => void;
    /** Where a sheet's back saves the workbook to a file and opens one; without it, it offers neither. */
    readonly files?: WorkbookFiles;
    // Every call into the guest language takes its turn with runs.
    readonly runExclusive: <T>(task: () => Promise<T>) => Promise<T>;
    /** The languages a workbook may be written in; without it, only the guest the canvas is made with. */
    readonly languages?: GuestCatalog;
    /**
     * The shown sheet's language changed, by turning to another sheet or by
     * choosing another on its back: the header's editor button follows it.
     */
    readonly onLanguageShown?: (language: string) => void;
    /**
     * Stands beside the canvas, under the formula bar: the app's project
     * list (on a narrow screen, under the canvas instead).
     */
    readonly panel?: HTMLElement;
    /**
     * Opens a workbook read from a file as a project of its own, beside the
     * one shown (U-10); without it, Open workbook… puts it in place of this one.
     */
    readonly openAsProject?: (book: unknown, filename: string) => void;
    /** The shown project's name, which Save workbook… names its file by. */
    readonly projectName?: () => string;
    /** The mode changed, between editing the shapes and using them: the header's mode button follows it. */
    readonly onMode?: (using: boolean) => void;
    /** What the right-click menus would offer may have changed (a shape chosen, an undo, a mode): the panel's back follows it. */
    readonly onToolsChanged?: () => void;
}

/**
 * What the right-click menus offer now, laid out on the project list's
 * back: the empty canvas's items (a new shape made in the middle of the
 * page in sight), and the chosen shapes' or lines', null while none is
 * chosen.
 */
export interface CanvasTools {
    readonly state: 'dev' | 'ops' | 'back';
    readonly canvas: readonly MenuEntry[];
    readonly chosen: readonly MenuEntry[] | null;
}

export interface Workspace {
    /**
     * Whether the workbook is in the ops mode (U-03), as an editor such as
     * Vim has modes: its shapes are used, typed into and read, never moved,
     * stretched, deleted or made, and choosing one shows no connections;
     * otherwise, in the dev mode, they are drawn and arranged.
     */
    readonly using: () => boolean;
    readonly setUsing: (on: boolean) => void;
    /** Says `text` over the canvas's top for a moment, as the canvas's own notes are said. */
    readonly toast: (text: string) => void;
    /** The language the shown sheet's formulas are written in. */
    readonly language: () => string;
    /** Opens the shown sheet's language's shared code in the large editor, for a language with no editor of its own. */
    readonly openSharedCode: () => void;
    /** The workbook's shared code in the language named. */
    readonly library: (language: string) => string;
    /**
     * Sets it, as a sheet's back does (one change, undone as any is), from
     * where else it is written, such as the language's own editor; why it
     * cannot be used, or null.
     */
    readonly setLibrary: (language: string, code: string) => string | null;
    readonly save: () => SavedBook;
    /**
     * The workbook kept from before; none kept (a first visit, or a new
     * project) starts with one sheet of one blank card. `then` runs once it
     * shows, its languages started. Given the project's `key`, the undo
     * history of the project shown before is kept, and this one's, kept
     * when it was last shown, is taken up again (U-10).
     */
    readonly restore: (saved: unknown, then?: () => void, key?: string) => void;
    /** The project's name (`projectName`) changed: the sheet's place, which names it on a phone, is written again. */
    readonly placeChanged: () => void;
    readonly tools: () => CanvasTools;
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

/** How far, in pixels, a press must travel before it moves the card it took. */
const MOVE_THRESHOLD = 4;
/** How far, in pixels, a drag up or down turns a knob through its whole range. */
const KNOB_TRAVEL = 200;
/** An XY pad's dot, across, in pixels (as the stylesheet draws it). */
const PAD_DOT = 14;

// Tool icons, drawn as strokes in the text colour (24 × 24).
const ICONS = {
    add: '<path d="M12 5v14M5 12h14"/>',
    previous: '<path d="M15 5l-7 7 7 7"/>',
    next: '<path d="M9 5l7 7-7 7"/>',
    flip: '<path d="M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3"/><path d="M18 3v4h-4M6 21v-4h4"/>',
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
    textSize: '<path d="M3 19l5-12 5 12M4.7 15h6.6"/><path d="M14 19l3.5-8 3.5 8M15.2 16.5h4.6"/>',
    drawLine: '<path d="M4 20c3-8 6-2 9-9s5-5 7-7"/>',
    // A sheet's back: its page standing wide or high, and what is done to it.
    landscape: '<rect x="3" y="6.5" width="18" height="11" rx="1"/>',
    portrait: '<rect x="6.5" y="3" width="11" height="18" rx="1"/>',
    trash: '<path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/>',
    expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
    chart: '<path d="M4 20h16M4 4v16"/><path d="M8 16v-5M12 16V7M16 16v-8"/>',
    print: '<path d="M7 9V3h10v6"/><rect x="3" y="9" width="18" height="8" rx="1"/><path d="M7 14h10v7H7z"/>',
    save: '<path d="M12 4v11M7 10l5 5 5-5M4 20h16"/>',
    open: '<path d="M3 6h6l2 2h10v11H3z"/>'
} as const;

/** How Decimal places names a choice. */
const placesName = (places: number | null): string =>
    places === null ? 'Automatic' : places === 1 ? '1 place' : `${places} places`;

const SVG = 'http://www.w3.org/2000/svg';

/**
 * A button on a sheet's back: its icon and its word, the word hidden on a
 * phone (where the icon stands alone, named for assistive technology and in
 * its tooltip) so the back fits a narrow page without crowding.
 */
const backButton = (label: string, paths: string, title = label, className = '', shown = label): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `btn sheet-back-btn${className ? ` ${className}` : ''}`;
    button.title = title;
    button.setAttribute('aria-label', label);
    button.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
    const word = document.createElement('span');
    word.className = 'sheet-back-word';
    word.textContent = shown;
    button.append(word);
    return button;
};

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



/**
 * Selects all of a name field's text as it is entered, by a click, a tap or
 * the keyboard, so a name typed replaces the one there rather than mixing
 * into it (U-04), as it is selected after Enter.
 */
const selectOnEntry = (field: HTMLInputElement): void => {
    let entering = false;
    field.addEventListener('focus', () => {
        entering = true;
        field.select();
    });
    // The click that focused it would put the caret where it landed: kept selected instead.
    field.addEventListener('mouseup', (event) => {
        if (entering) event.preventDefault();
        entering = false;
    });
    field.addEventListener('blur', () => { entering = false; });
    field.addEventListener('keydown', () => { entering = false; });
};

export const createWorkspace = (
    firstGuest: GuestLanguage,
    root: HTMLElement,
    callbacks: WorkspaceCallbacks
): Workspace => {
    const { onChanged: saveSession, runExclusive } = callbacks;
    const languages: GuestCatalog = callbacks.languages ?? { names: [firstGuest.name], load: async () => firstGuest };
    /** The language a sheet with none named is written in. */
    const firstLanguage = languages.names[0] ?? firstGuest.name;
    /** Each language started so far, by its name: a sheet's formulas are written in its sheet's. */
    const guests = new Map<string, GuestLanguage>([[firstGuest.name, firstGuest]]);
    /** The workbook's shared code for each language that keeps it with the workbook (Lua, Ajisai), by the language's name. */
    let libraries = new Map<string, string>();
    /** Gives the language `name` its shared code; why it cannot be read, or null. */
    const applyLibrary = (name: string): string | null => guests.get(name)?.setLibrary?.(libraries.get(name) ?? '') ?? null;
    /** The language the languages being started are, while they are: nothing is worked out until they are. */
    let starting: string | null = null;
    // The workbook: its sheets in tab order, and the one shown.
    let sheets: Sheet[] = [];
    let active = 0;
    const sheet = (): Sheet => sheets[active]!;
    /** Whether a back shows, in place of the shown sheet's face. */
    let flipped = false;
    /** The shape whose back shows while `flipped`: null for the shown sheet's. */
    let backOf: Card | null = null;
    /**
     * The shape opened to fill the canvas, as a sheet does: only the shapes
     * inside it are shown, on it, and what is made or pasted goes into it;
     * null while the sheet itself is shown.
     */
    let opened: Card | null = null;
    const openShape = (): Card | null => {
        if (opened && !sheet().children.includes(opened)) opened = null;
        return opened;
    };
    /** Whether `card` is seen: inside the opened shape, or any shape while the sheet itself is shown. */
    const inOpened = (card: Card): boolean => {
        const at = openShape();
        return !at || ancestorsOf(card, sheet().children).includes(at);
    };
    /** The language `of`'s formulas are written in, by its name: for a shape, `scopeOf` it first, as a shape without one is in its sheet's. */
    const languageOf = (of: Scope): string => of.language ?? firstLanguage;
    /** The guest that works out `of`'s formulas: its language once started (the first, until then). */
    const guestOf = (of: Scope): GuestLanguage => guests.get(languageOf(of)) ?? firstGuest;
    /** The language `card`'s formulas are in: its own, else that of the nearest shape it is inside that names one, else its sheet's. */
    const cardScope = (card: Card): Scope => scopeOf(card, sheetOf(card));
    /** What `card` lies on: the shape it is inside, else its sheet. */
    const homeOf = (card: Card): Card => parentOf(card, sheetOf(card).children) ?? sheetOf(card);
    /** The guest of what is written now: the selected shape's language, else the shown sheet's. */
    const guest = (): GuestLanguage => {
        if (flipped) return guestOf(backOf ? cardScope(backOf) : sheet());
        const card = selection ? sheet().children.find((each) => each.id === selection!.cardId) : undefined;
        return guestOf(card ? cardScope(card) : sheet());
    };
    /** The sheet named `name` (upper-cased or as written). */
    const sheetNamed = (name: string): Sheet | undefined => sheets.find((each) => each.name.toUpperCase() === name.toUpperCase());
    let nextId = 0;
    const makeId = (): string => `card-${(nextId += 1)}`;
    let selection: Selection | null = null;
    /** Whether the shapes are used rather than edited (U-03): see `Workspace.using`. */
    let using = false;
    /** The bytes last written to each serial port shape's port by its Send, as JSON: written again only when they change. */
    const lastSent = new Map<string, string>();
    /** The serial port shapes whose remembered port was looked for already, unasked. */
    const sought = new Set<string>();
    function serialCard(id: string): Card | undefined {
        const card = anyCard(id);
        return card?.cell?.kind === 'serial' ? card : undefined;
    }
    const ports = serialPorts(browserSerial(), {
        line: (id, line) => void moveBy(id, (card) => {
            const cell = card.cell;
            if (cell?.kind !== 'serial' || cell.serialOpen !== true) return false;
            card.cell = { ...cell, serialLine: line, serialCount: (cell.serialCount ?? 0) + 1 };
            return true;
        }),
        opened: (id, ids) => {
            lastSent.delete(id);
            // A port the person chose and opened counts as looked for: once they close it, it is not opened again unasked (K-05).
            sought.add(id);
            const known = JSON.stringify(serialCard(id)?.cell?.serialPort ?? null);
            void moveBy(id, (card) => {
                const cell = card.cell;
                if (cell?.kind !== 'serial') return false;
                const { serialLine: _line, ...rest } = cell;
                card.cell = { ...rest, serialOpen: true, serialCount: 0, ...(ids.vendor !== undefined || ids.product !== undefined ? { serialPort: ids } : {}) };
                return true;
            }).then(() => {
                // The port it was open on is kept with the workbook, to open it again unasked.
                if (JSON.stringify(serialCard(id)?.cell?.serialPort ?? null) !== known) saveSoon();
            });
        },
        closed: (id, reason) => {
            lastSent.delete(id);
            const card = serialCard(id);
            if (card && reason !== null) toast(`${card.name} closed: ${asSentence(reason)}`);
            void moveBy(id, (each) => {
                const cell = each.cell;
                if (cell?.kind !== 'serial' || cell.serialOpen !== true) return false;
                const { serialOpen: _open, serialLine: _line, serialCount: _count, ...rest } = cell;
                each.cell = rest;
                return true;
            });
        }
    });
    // The cards chosen whole, as shapes are in a drawing program: by a box
    // dragged around them, Ctrl+click or Shift+click. While any are, no card is selected alone.
    let picked = new Set<string>();
    // Each filled card's value, by card id.
    let values = new Map<string, ShapeResult>();
    // The results of each card's extra formulas (a dropdown's options), by card id.
    let extraValues = new Map<string, ReadonlyMap<string, ShapeResult>>();
    /** The sheets and shapes deleted in this session, so a formula that reads one can say so. */
    const deleted = new Map<string, 'sheet' | 'shape'>();
    /** Works the shapes out, each in its sheet's language, doing again only what a change reaches. */
    const engineFor = (guestFor: (shape: EngineShape) => GuestLanguage): SheetEngine => {
        const made = new SheetEngine(guestFor);
        made.gone = deleted;
        return made;
    };
    const engine = engineFor((shape) => guestOf(shape));
    /** The cards whose value changed since their cells were last painted. */
    let unpainted = new Set<string>();
    /** The language that already uses `name`: `of`'s, or, for a sheet's name (of no sheet), any language a sheet is written in; null when none does. */
    const reservedBy = (name: string, of?: Scope): string | null => {
        // Without a shape, every language in use: each sheet's, and each a shape names for itself.
        const asked = of ? [guestOf(of)] : [...new Set([...sheets, ...bookCards(sheets).filter((card) => card.language !== undefined)].map(guestOf))];
        return asked.find((each) => each.reserved(name))?.name ?? null;
    };
    /** What the model asks of the guest languages, each of its own sheet's formulas. */
    const rules: NameRules = {
        references: (text, of) => {
            const read = guestOf(of ?? sheet()).read(text);
            return isGuestError(read) ? null : read.names;
        },
        rename: (text, replacements, of) => guestOf(of ?? sheet()).rename(text, replacements),
        reserved: (name, of) => reservedBy(name, of) !== null,
        isPlainText: (text, names, of) => isPlainText(text, names, guestOf(of ?? sheet()))
    };
    /** The sheet `card` stands on. */
    const sheetOf = (card: Card): Sheet => sheets.find((each) => each.children.includes(card)) ?? sheet();
    /** The name of the input last used, which a state's Next value reads as TRIGGER; none before one is. */
    let trigger: string | null = null;
    const NIL_VALUE: GuestValue = { t: 'nil' };
    let generation = 0;
    // Undo and redo: the workbook's sheets as saved, after each change.
    const history = createHistory();
    /** Each project's undo history while another is shown, by its key, and the shown one's key (U-10). */
    const keptHistories = new Map<string, KeptHistory>();
    let historyKey: string | undefined;
    /**
     * The workbook as undo keeps it. Each sheet's language is part of each
     * state, so undo takes a change of language back too. A state marked `moves`
     * takes back, with it, what a clock or keys moved: a clock's run, ended
     * by stopping it, a tick stepped by hand, a state started over.
     */
    const snapshot = (moves = false): string => JSON.stringify({ libraries: Object.fromEntries(libraries), sheets: saveSheets(sheets), ticks: clockCounts(), ...(moves ? { moves: true } : {}) });
    /** Each clock's count of ticks, by sheet and name: undo keeps it, as no saved workbook does, so a run undone takes its ticks back too. */
    const clockCounts = (): Record<string, number> => {
        const counts: Record<string, number> = {};
        for (const each of sheets) for (const card of each.children) {
            if (card.cell?.kind === 'clock') counts[`${each.name.toUpperCase()}.${card.name.toUpperCase()}`] = card.cell.ticks ?? 0;
        }
        return counts;
    };
    /** The state of the workbook last recorded or put back, as `snapshot` wrote it. */
    let current = '';
    /** `state` without its `moves` mark: what the workbook itself is. */
    const unmarked = (state: string): string => {
        if (!state.endsWith(',"moves":true}')) return state;
        return `${state.slice(0, -',"moves":true}'.length)}}`;
    };
    /** A change: recorded for undo (with what clocks and keys moved, if `moves`), then saved with the session. */
    /** Every shape's connections (仮身), worked out again after any change. */
    let linked: Map<string, Connections> | null = null;
    const onChanged = (moves = false): void => {
        linked = null;
        // A line only joins two shapes: one whose shape is gone goes with it.
        // Its ends follow the shapes they are on, wherever those went.
        let rerouted = false;
        for (const each of sheets) {
            const kept = dropLooseLines(each.children);
            if (kept.length < each.children.length) {
                each.children = kept;
                if (each === sheet()) rerouted = true;
            }
            if (routeLines(each.children) && each === sheet()) rerouted = true;
            // A shape inside another is drawn in front of it, and goes where it goes in the stack.
            const ordered = treeOrder(each.children);
            if (ordered.some((card, index) => card !== each.children[index])) {
                each.children = ordered;
                if (each === sheet()) rerouted = true;
            }
        }
        if (rerouted) {
            if (selection && !findCard(selection.cardId)) selection = null;
            picked = new Set([...picked].filter((id) => findCard(id)));
        }
        if (rerouted && !editor) draw();
        const state = snapshot();
        if (state !== unmarked(current)) {
            const marked = moves ? snapshot(true) : state;
            if (history.record(marked)) current = marked;
        }
        saveSession();
    };

    // ── The page: the formula bar and the canvas ─────────────────────────────
    // As a drawing program lays it out, with nothing over the canvas: as a
    // spreadsheet's, the name box, where the selected shape is named, and its
    // formula, then the canvas. A right-click on the empty canvas (a long
    // press on a touch screen) makes a shape where it is wanted, and undoes;
    // a right-click on a shape, or on shapes chosen together, styles,
    // arranges and reshapes them; a shape's size is changed by its handles.
    root.replaceChildren();
    const formulaBar = el('div', 'formula-bar');
    formulaBar.setAttribute('role', 'group');
    formulaBar.setAttribute('aria-label', 'Formula bar');
    // The name box names the selected shape, as a spreadsheet's names a range.
    const nameBox = el('input', 'canvas-name-box');
    nameBox.spellcheck = false;
    nameBox.autocomplete = 'off';
    nameBox.setAttribute('aria-label', 'Shape name');
    nameBox.placeholder = 'Shape name';
    nameBox.title = 'The selected shape\'s name: type a new one and press Enter to rename it';
    // A formula may run over several lines (Shift+Enter starts the next).
    const formula = el('textarea', 'canvas-formula');
    formula.rows = 1;
    // A long formula stays on its one line, scrolling sideways, never wrapping onto a second (K-08); only Shift+Enter starts one.
    formula.wrap = 'off';
    formula.spellcheck = false;
    formula.autocomplete = 'off';
    const FORMULA_PLACEHOLDER = 'Select a shape, then type a value or a formula';
    /** What a line is, said when one is chosen: no shape, so no name and no formula. */
    const LINE_ONLY = 'A line only shows how two shapes stand: it has no name and no formula. Its colour, width, style and arrowheads are in its menu.';
    formula.placeholder = FORMULA_PLACEHOLDER;
    formula.title = 'Enter puts the formula in the shape; Shift+Enter starts a new line';
    formula.setAttribute('aria-label', 'Formula');
    const toastBox = el('div', 'toast');
    toastBox.setAttribute('aria-live', 'polite');
    const fx = el('span', 'canvas-fx', 'fx');
    fx.setAttribute('aria-hidden', 'true');
    // The field stands in a holder one line high, so the bar never changes
    // height and the page under it never moves; a formula of several lines
    // shows them over the canvas while it is written in.
    const formulaHolder = el('div', 'canvas-formula-holder');
    // At rest, the formula's shape names show as 仮身, each with its value
    // now, over the field; pressed, one goes to its shape, anywhere else the
    // field takes the press.
    const formulaKashin = el('div', 'canvas-formula-kashin');
    formulaKashin.setAttribute('aria-hidden', 'true');
    formulaHolder.append(formula, formulaKashin);
    formulaBar.append(nameBox, fx, formulaHolder);
    // The project shown is an article, on the canvas; its shown sheet (or the
    // shape opened) a section of it, each named for assistive technology.
    const scroller = el('article', 'canvas-scroll');
    scroller.tabIndex = 0;
    const surface = el('section', 'canvas-surface');
    scroller.append(surface);
    // The sheets are turned through as pages are: a button either side of
    // the sheet's place goes to the one before or after it (a swipe does
    // too), and after the last the button adds a sheet. A sheet is named, stood and
    // deleted on its back, which a double-click on the empty page turns over.
    const previousBtn = iconButton('Previous sheet', 'The sheet before this one', ICONS.previous);
    const nextBtn = iconButton('Next sheet', 'The sheet after this one', ICONS.next);
    previousBtn.classList.add('canvas-turn', 'is-previous');
    nextBtn.classList.add('canvas-turn', 'is-next');
    // Under the header only the formula bar; the page is centred on the
    // canvas, and what a command says floats over the canvas's top.
    const canvasArea = el('div', 'canvas');
    // Which sheet this is, of how many, always in sight over the page's top
    // edge; pressed, it lists every sheet to go straight to any of them.
    const sheetPlace = el('button', 'canvas-sheet-place');
    sheetPlace.type = 'button';
    sheetPlace.title = 'Go to another sheet (Ctrl+PageUp / Ctrl+PageDown turn one sheet)';
    sheetPlace.setAttribute('aria-haspopup', 'menu');
    // The chosen shape's connections, as 仮身 at the canvas's foot: what it
    // reads, what reads it, what it drives, what drives it.
    // The sheet's place between the buttons that turn the sheets, over the
    // middle of the page's top edge.
    const foot = el('div', 'canvas-foot');
    // How large the page is drawn, beside the sheet's place; pressed, it
    // offers the whole page, the page's width or its own size (U-08).
    const zoomBtn = el('button', 'canvas-zoom');
    zoomBtn.type = 'button';
    zoomBtn.setAttribute('aria-haspopup', 'menu');
    foot.append(previousBtn, sheetPlace, nextBtn, zoomBtn);
    // Why the selected shape is in error, whole, under the formula bar: read
    // and copied there, and reached from the formula field by the keyboard
    // (S-13). It floats over the canvas's top, so the page never moves.
    const errorDetail = el('div', 'canvas-error-detail');
    errorDetail.id = `canvas-error-detail-${Math.random().toString(36).slice(2)}`;
    errorDetail.tabIndex = 0;
    errorDetail.setAttribute('role', 'status');
    errorDetail.setAttribute('aria-label', 'Why the selected shape is in error');
    errorDetail.hidden = true;
    canvasArea.append(scroller, foot, toastBox, errorDetail);
    // Under the formula bar, the panel and the canvas beside it (on a phone, the panel under it).
    const workspaceAreas = el('div', 'workspace-areas');
    if (callbacks.panel) workspaceAreas.append(callbacks.panel);
    workspaceAreas.append(canvasArea);
    root.append(formulaBar, workspaceAreas);

    /**
     * Shows `text` over the canvas's top for as long as it takes to read
     * (two and a half seconds and a little more per word, at most six), or until the
     * canvas is pressed: a note never stays over the shapes it covers.
     */
    let toastTimer = 0;
    const toast = (text: string): void => {
        toastBox.textContent = text;
        window.clearTimeout(toastTimer);
        if (text !== '') toastTimer = window.setTimeout(() => { toastBox.textContent = ''; }, Math.min(6000, 2500 + 40 * text.length));
    };
    scroller.addEventListener('pointerdown', () => {
        if (toastBox.textContent !== '' && starting === null) toast('');
    }, { capture: true });

    // Before the first workbook is put on the canvas (its store still opening) there is no sheet, and no card.
    const findCard = (id: string | undefined): Card | undefined => sheets[active]?.children.find((card) => card.id === id);
    const selectedCard = (): Card | undefined =>
        findCard(selection?.cardId ?? (picked.size === 1 ? [...picked][0] : undefined));
    /** The cards a card command acts on: those chosen whole, else the selected one, in the sheet's order. */
    const chosenCards = (): Card[] => {
        if (picked.size === 0) {
            const card = selectedCard();
            return card ? [card] : [];
        }
        return sheet().children.filter((card) => picked.has(card.id));
    };
    const changed = (): void => {
        onChanged();
        recompute();
    };

    // ── Working the cards out ────────────────────────────────────────────────
    /** What waits for the shapes to be worked out as they stand now (a later change makes it wait for that). */
    let afterRecompute: ((results: ReadonlyMap<string, ShapeResult>) => void)[] = [];
    /**
     * The states whose Next value is worked out, by id: those an input in
     * use is about to move on (`movers`), and the one whose Next value is
     * being edited, while what edits it is open. No other state's is, so a
     * change that moves no state costs nothing there, however large the
     * values its Next value reads.
     */
    const nextAsked = new Set<string>();
    let nextEdited: { readonly id: string; readonly open: Element; shown?: boolean } | null = null;
    /** Every state's Next value is worked out in the next run, so that an error in any can be counted. */
    let everyNext = false;
    const nextWanted = (shapes: readonly EngineShape[]): Set<string> => {
        if (everyNext) {
            everyNext = false;
            return new Set(shapes.filter((shape) => shape.cell?.kind === 'state').map((shape) => shape.id));
        }
        // What edits it may not be on the page yet when it first asks; it is closed once it has been and is gone.
        if (nextEdited?.open.isConnected) nextEdited.shown = true;
        else if (nextEdited?.shown) nextEdited = null;
        return new Set(nextEdited ? [...nextAsked, nextEdited.id] : nextAsked);
    };
    const recompute = (after?: (results: ReadonlyMap<string, ShapeResult>) => void): void => {
        if (after) afterRecompute.push(after);
        // A refresh can come before the saved book is restored, or while
        // its language starts; there is nothing to work out until then.
        if (sheets.length === 0 || starting !== null) return;
        const run = (generation += 1);
        // Every sheet's cards are worked out together: a formula reads a
        // card by its name from any sheet.
        const shapes = engineShapes(sheets);
        const globals = { [TRIGGER]: trigger === null ? NIL_VALUE : { t: 'str', v: trigger } as GuestValue };
        // What edits a Next value is open by the time the run starts.
        let sweep = false;
        void runExclusive(async () => {
            sweep = everyNext;
            return engine.update(shapes, globals, nextWanted(shapes));
        })
            .then(({ results, extras, changed }) => {
                for (const id of changed) unpainted.add(id);
                if (run !== generation) return;
                values = results;
                extraValues = extras;
                if (sweep) markNextErrors();
                markOwnErrors();
                fitFormulaTables();
                ring();
                applyEffects();
                paintValues(unpainted);
                if (!flipped) paintOverlaps();
                const waiting = afterRecompute;
                afterRecompute = [];
                for (const each of waiting) each(results);
            })
            .catch((error: unknown) => {
                if (run === generation) toast(`The shapes could not be worked out: ${String(error)}`);
            });
    };
    /**
     * Starts each language of `names` not yet running, then does `then`;
     * nothing is worked out meanwhile. A language that cannot start leaves
     * its sheets worked out in the first.
     */
    const startLanguages = (names: Iterable<string>, then: () => void): void => {
        const missing = [...new Set(names)].filter((name) => !guests.has(name) && languages.names.includes(name));
        if (missing.length === 0) {
            then();
            return;
        }
        const waiting = missing.join(', ');
        starting = waiting;
        toast(`Starting ${waiting}…`);
        const problems: string[] = [];
        void Promise.all(missing.map((name) => languages.load(name).then(
            (started) => {
                guests.set(name, started);
                applyLibrary(name);
            },
            (error: unknown) => {
                problems.push(`${name} could not be started (${String(error)}); its sheets are worked out in ${firstGuest.name}.`);
            }
        ))).then(() => {
            if (starting !== waiting) return;
            starting = null;
            toast(problems.join(' '));
            ruleTruth = null;
            startLevels = null;
            linked = null;
            then();
            unpainted = new Set();
            values = new Map();
            draw();
            recompute();
        });
    };
    /**
     * Says that `of`'s formulas are now in its new language, and what that
     * did: how many shapes now have a formula in error, and which of its shapes have a
     * name the language uses (each to be renamed).
     */
    const announceLanguage = (of: Card, before: number) => (results: ReadonlyMap<string, ShapeResult>): void => {
        const isSheet = sheets.includes(of as Sheet);
        const written = guestOf(isSheet ? of : cardScope(of));
        const failing = errorCount(results, extraValues);
        const clashing = (isSheet ? of.children ?? [] : [of]).filter((card) => written.reserved(card.name)).map((card) => card.name);
        let text = `${of.name}'s formulas are now ${written.name}.`;
        if (failing.total > 0) text += ` ${failing.total} ${failing.total === 1 ? 'shape has' : 'shapes have'} a formula in error (${failing.where}${before > 0 ? `; ${before} did before` : ''})`;
        if (clashing.length > 0) {
            text += `${failing.total > 0 ? ';' : ''} ${clashing.length === 1 ? 'a name' : `${clashing.length} names`} ${written.name} uses (${clashing.slice(0, 5).join(', ')}${clashing.length > 5 ? ', …' : ''}) must be renamed`;
        }
        if (failing.total > before || clashing.length > 0) text += '. Undo (Ctrl+Z) changes the language back.';
        toast(text);
    };
    /**
     * How many shapes have a formula in error as `results` and `extras` have
     * them worked out, and on which sheets (`Sheet1 3, Sheet2 1`): a value
     * in error, a board's picture, a clock's rate or a keys shape's keys,
     * and any formula of its own besides (a Next value, an effect, a rule,
     * Show when), which shows no `!` but no longer does its work.
     */
    const errorCount = (
        results: ReadonlyMap<string, ShapeResult>,
        extras: ReadonlyMap<string, ReadonlyMap<string, ShapeResult>>
    ): { total: number; where: string } => {
        const shows = (card: Card): boolean => hasFormulaError(card, results, extras);
        const counts = sheets.map((each) => [each.name, each.children.filter(shows).length] as const).filter(([, count]) => count > 0);
        return { total: counts.reduce((sum, [, count]) => sum + count, 0), where: counts.map(([name, count]) => `${name} ${count}`).join(', ') };
    };
    /** Whether `card` has a formula in error, as `errorCount` counts it. */
    const hasFormulaError = (
        card: Card,
        results: ReadonlyMap<string, ShapeResult>,
        extras: ReadonlyMap<string, ReadonlyMap<string, ShapeResult>>
    ): boolean => {
        if (card.line) return false;
        const kind = card.cell?.kind;
        const own = extras.get(card.id);
        if (kind === 'board') return own?.get(PICTURE_EXTRA)?.error !== undefined;
        if (kind === 'clock') return 'problem' in clockRate(card.cell!.text, own?.get(RATE_EXTRA));
        if (kind === 'keys') return 'problem' in acceptedKeys(card.cell!.text, own?.get(ACCEPT_EXTRA));
        if (kind === 'serial') return 'problem' in serialBaud(card.cell!.text, own?.get(BAUD_EXTRA));
        if ([...(own?.values() ?? [])].some((result) => result.error !== undefined)) return true;
        return results.get(card.id)?.error !== undefined;
    };
    /**
     * How many shapes would have a formula in error with `of`'s formulas in
     * `name`, worked out apart, the shapes left as they are; null when the
     * language cannot be started.
     */
    const foresee = async (of: Card, name: string): Promise<{ total: number; where: string } | null> => {
        try {
            const other = guests.get(name) ?? await languages.load(name);
            if (!guests.has(name)) {
                guests.set(name, other);
                applyLibrary(name);
            }
            // The shapes whose language `of` decides: itself, and, for a sheet, each of its shapes that names none of its own.
            const ruled = new Set(sheets.includes(of as Sheet)
                ? (of as Sheet).children.filter((card) => card.language === undefined).map((card) => card.id)
                : [of.id]);
            const trial = engineFor((each) => (ruled.has(each.id) ? other : guestOf(each)));
            const globals = { [TRIGGER]: trigger === null ? NIL_VALUE : { t: 'str', v: trigger } as GuestValue };
            const shapes = engineShapes(sheets);
            const states = new Set(shapes.filter((shape) => shape.cell?.kind === 'state').map((shape) => shape.id));
            const { results, extras } = await runExclusive(async () => trial.update(shapes, globals, states));
            return errorCount(results, extras);
        } catch {
            return null;
        }
    };
    /** Works every shape out afresh: the guest's library changed, so any formula may read differently. */
    const recomputeAll = (): void => {
        engine.reset();
        recompute();
    };

    /**
     * Writes a formula's value on its cell. A number too wide for its shape
     * is written with fewer significant digits, down to three, rather than
     * cut, unless the shape's Decimal places fix how many digits it has,
     * with commas between every three digits before the point when the
     * shape's Digit grouping is on; one
     * of the two points over zero (1/0, 0/0) is marked, and says what it is
     * when pointed at.
     */
    /** The value each cell showing a rounded number has, its exact value written as its title when pointed at. */
    const exactTitles = new WeakMap<HTMLElement, GuestValue>();
    const showExactTitle = (event: Event): void => {
        const cell = event.currentTarget as HTMLElement;
        const value = exactTitles.get(cell);
        if (value !== undefined) cell.title = shortExact(exactText(value));
    };

    const paintValue = (cell: HTMLElement, shown: HTMLElement, value: GuestValue, style: CardStyle): void => {
        const { places, grouping } = style;
        let text = showValue(value, { places, grouping });
        const number = isNumber(value);
        cell.classList.toggle('is-number', number);
        shown.textContent = text;
        if (number && places === null && text.startsWith('≈') && shown.scrollWidth > shown.clientWidth) {
            // The number is read once; each narrower try only rounds its leading digits again.
            const parts = approximationOf(value);
            for (let significant = 9; parts !== null && significant >= 3 && shown.scrollWidth > shown.clientWidth; significant -= 1) {
                text = showApproximation(parts, significant);
                shown.textContent = grouping ? groupDigits(text) : text;
            }
        }
        const point = overZero(value);
        cell.classList.toggle('is-over-zero', point !== null);
        exactTitles.delete(cell);
        if (point === '1/0') cell.title = '1/0: a number divided by zero. It is a value, not an error: a formula that reads it gets 1/0';
        else if (point === '0/0') cell.title = '0/0: zero divided by zero, a value that has no size. A formula that reads it gets 0/0 (every sum or product with it is 0/0)';
        else if (text.startsWith('≈')) {
            // The exact value can run to many thousand digits: it is written only when pointed at.
            exactTitles.set(cell, value);
            cell.title = '';
            if (cell.dataset.exactTitle === undefined) {
                cell.dataset.exactTitle = '';
                cell.addEventListener('pointerenter', showExactTitle);
            }
        } else cell.title = '';
    };

    /** The error each state's Next value had when it last tried to move on and could not, by the state's id; cleared when it moves, starts over or its Next value is changed. */
    const stuck = new Map<string, string>();
    /**
     * After every state's Next value is worked out (a sheet's language just
     * changed), marks each state whose Next value is in error as if it had
     * tried to move on, and unmarks each whose Next value is now sound, so
     * every error counted is seen (M-03).
     */
    const markNextErrors = (): void => {
        for (const card of bookCards(sheets)) {
            if (card.cell?.kind !== 'state') continue;
            const result = extraValues.get(card.id)?.get(NEXT_EXTRA);
            if (result?.error !== undefined) {
                if (stuck.get(card.id) !== result.error) unpainted.add(card.id);
                stuck.set(card.id, result.error);
            } else if ((result || !card.next || card.next.trim() === '') && stuck.delete(card.id)) unpainted.add(card.id);
        }
    };
    /**
     * Why `card`'s own formulas that show nothing on the shape cannot do
     * their work: its dropdown's options, a rule of its conditional style,
     * its Show when; one reason a line.
     */
    const ownErrors = (card: Card): string[] => {
        const own = extraValues.get(card.id);
        if (!own) return [];
        const lines: string[] = [];
        const options = card.cell?.kind === 'dropdown' ? own.get('options') : undefined;
        if (options?.error !== undefined) lines.push(`Options: ${options.error}`);
        (card.rules ?? []).forEach((_rule, index) => {
            const result = own.get(ruleExtra(index));
            if (result?.error !== undefined) lines.push(`Conditional style, rule ${index + 1}: ${result.error}`);
        });
        const show = own.get(SHOW_EXTRA);
        if (show?.error !== undefined) lines.push(`Show when: ${show.error}`);
        return lines;
    };
    /** The shapes marked for an error in their own formulas (`ownErrors`) as last painted, so a change of that is painted again. */
    let ownMarked = new Set<string>();
    const markOwnErrors = (): void => {
        const now = new Set(bookCards(sheets).filter((card) => ownErrors(card).length > 0).map((card) => card.id));
        for (const id of now) if (!ownMarked.has(id)) unpainted.add(id);
        for (const id of ownMarked) if (!now.has(id)) unpainted.add(id);
        ownMarked = now;
    };
    /**
     * Gives `card`'s cell the look of its conditional style's rule that
     * holds now, or its own style when none does. The shape's line and
     * shadow stay its own.
     */
    const paintLook = (card: Card, cell: HTMLElement): void => {
        // An effect drives a part over a rule, a rule over the shape's own.
        const drive = driven.drives.get(card.id);
        const rule = activeRule(card, extraValues.get(card.id));
        cell.style.backgroundColor = cssColor(drive?.fill ?? rule?.fill ?? card.style.fill);
        cell.style.setProperty('--card-ink', cssColor(drive?.textColor ?? rule?.textColor ?? card.style.textColor));
        cell.classList.toggle('is-ruled', rule !== null);
        cell.classList.toggle('is-bold', drive?.bold === true);
        // A value its validation finds wrong, or a validation that is wrong itself, is flagged at the shape's corner.
        const verdict = checkVerdict(card, extraValues.get(card.id));
        const element = cell.closest<HTMLElement>('.card');
        const flag = element?.querySelector<HTMLElement>('.card-flag');
        element?.classList.toggle('is-invalid', verdict !== null);
        if (flag) flag.title = verdict?.message ?? '';
        // A shape its Show when formula hides stays on the canvas as a faint
        // ghost, so it can still be chosen and changed; it is not printed.
        const shown = drive?.shown ?? isShown(card, extraValues.get(card.id));
        element?.classList.toggle('is-hidden', !shown);
        if (element) {
            element.title = shown ? '' : drive?.shown === false ? 'Hidden by an effect' : `Hidden: ${card.showWhen?.trim() ?? ''} is not ${RIKYU_BUILDER_NOTATION.true}`;
            element.style.opacity = drive?.opacity !== undefined && shown ? String(drive.opacity) : '';
        }
        // A shape whose effects cannot drive what they name (an error, a value the part cannot take, two drivers that disagree) is marked.
        const problems = driven.problems.get(card.id) ?? [];
        element?.classList.toggle('has-effect-problem', problems.length > 0);
        const mark = element?.querySelector<HTMLElement>('.card-effect-mark');
        if (mark) mark.title = problems.join('\n');
        // A state whose Next value failed when it last tried to move on keeps its value, marked, saying why (B-3).
        const failed = stuck.get(card.id);
        // Its own formulas in error that show nothing else (options, a rule, Show when) share that mark (M-03).
        const own = ownErrors(card);
        element?.classList.toggle('has-next-error', failed !== undefined || own.length > 0);
        const nextMark = element?.querySelector<HTMLElement>('.card-next-mark');
        if (nextMark) nextMark.title = [...(failed === undefined ? [] : [`Stayed as it was: its Next value has an error: ${failed}`]), ...own].join('\n');
    };

    /** What the shapes' effects drive now; nothing until the first working out. */
    let driven: Driven = { drives: new Map(), problems: new Map() };
    /** Each edge-triggered part's level as last worked out (a state's Start over, a shape's Play sound); none before the first, which fires nothing. */
    let startLevels: Map<string, number> | null = null;
    /**
     * Works out what the effects drive from the formulas just worked out:
     * draws the shapes again where that changed, starts over each state
     * whose Start over just rose, and starts or stops each clock its
     * running drives.
     */
    const applyEffects = (): void => {
        const before = driven;
        driven = driveShapes(bookCards(sheets), extraValues);
        // What is only heard is not drawn: a knob turning a pitch redraws nothing.
        const seen = (drive: Drive): Drive => Object.fromEntries(Object.entries(drive).filter(([item]) => !SOUND_ITEMS.has(item as EffectItem))) as Drive;
        const key = (each: Driven): string => JSON.stringify([[...each.drives].map(([id, drive]) => [id, seen(drive)]), [...each.problems]]);
        if (key(before) !== key(driven)) {
            for (const id of [...before.problems.keys(), ...driven.problems.keys()]) unpainted.add(id);
            draw();
        }
        const { fired, levels } = risingEdges(driven.drives, startLevels);
        startLevels = levels;
        for (const [id, item] of fired) {
            if (item === 'play') {
                playTone(toneOf(driven.drives.get(id)));
                continue;
            }
            const card = anyCard(id);
            if (card?.cell?.kind !== 'state' || card.cell.held === undefined) continue;
            card.cell = { kind: 'state', text: card.cell.text };
            unpainted.add(card.id);
            onChanged(true);
            recompute();
        }
        driveClocks();
        driveVoices();
        driveSerial();
    };
    /**
     * Sounds each shape whose Sound on is driven TRUE, as its sound parts
     * are driven now, and lets go every other that sounds: Sound on is a
     * level, held while TRUE, and NIL drives nothing, so a shape not driven
     * TRUE is silent.
     */
    const driveVoices = (): void => {
        const on = new Set<string>();
        for (const [id, drive] of driven.drives) {
            const voice = voiceOf(drive);
            if (!voice) continue;
            on.add(id);
            holdVoice(id, voice);
        }
        for (const id of soundingVoices()) if (!on.has(id)) holdVoice(id, null);
    };
    /**
     * Starts each clock whose running is driven TRUE, and stops each driven
     * FALSE; again when the page comes back into sight or a sheet's face
     * shows again, since a level still TRUE means run.
     */
    const driveClocks = (): void => {
        // Asked only when an effect drives a clock: whether the canvas is in
        // sight lays the page out, which at every working out of a running
        // clock's tick costs more than the working out.
        if (flipped || ![...driven.drives.values()].some((drive) => drive.running !== undefined) || !inSight()) return;
        for (const [id, drive] of driven.drives) {
            if (drive.running === undefined) continue;
            const clock = anyCard(id);
            if (!clock) continue;
            if (drive.running && !runs.has(id)) startClock(clock);
            else if (!drive.running && runs.has(id)) stopClock(clock);
        }
    };
    /** The background image of the shape `name` names, for an effect: on `reader`'s sheet, or as `Sheet1.ship`. */
    const imageOf = (reader: Sheet) => (name: string): CardImage | null => {
        const dot = name.lastIndexOf('.');
        const where = dot > 0 ? sheets.find((each) => each.name.toUpperCase() === name.slice(0, dot).toUpperCase()) : reader;
        const own = (dot > 0 ? name.slice(dot + 1) : name).toUpperCase();
        return where?.children.find((card) => card.name.toUpperCase() === own)?.image ?? null;
    };
    /** The shown sheet's shapes as their effects drive them, back to front. */
    const shownCards = (): Card[] => {
        const reader = sheet();
        return drivenOrder(reader.children.filter(inOpened), driven.drives).map((card) => drivenCard(card, driven.drives.get(card.id), imageOf(reader)));
    };

    /**
     * The truth of every rule that has a sound, as last worked out, by its
     * shape and place; none until a workbook's first working out, which
     * rings nothing, so opening, restoring or changing the language is quiet.
     */
    let ruleTruth: RuleTruth | null = null;
    /** Plays the sound of each rule that has just turned TRUE, each sound once. */
    const ring = (): void => {
        const { sounds, truth } = risingSounds(bookCards(sheets), extraValues, ruleTruth);
        ruleTruth = truth;
        for (const sound of sounds) playSound(sound);
    };

    /** Draws a checkbox in `shown`: a box, ticked or not, as large as the shape's text. */
    const paintCheckbox = (cell: HTMLElement, shown: HTMLElement, checked: boolean, label = ''): void => {
        cell.classList.remove('is-number', 'is-over-zero');
        const box = el('span', `card-check${checked ? ' is-checked' : ''}`);
        box.setAttribute('role', 'checkbox');
        box.setAttribute('aria-checked', String(checked));
        box.title = checked ? `${RIKYU_BUILDER_NOTATION.true}: click to untick` : `${RIKYU_BUILDER_NOTATION.false}: click to tick`;
        if (checked) {
            const svg = document.createElementNS(SVG, 'svg');
            svg.setAttribute('viewBox', '0 0 16 16');
            svg.setAttribute('aria-hidden', 'true');
            const tick = document.createElementNS(SVG, 'path');
            tick.setAttribute('d', 'M3.5 8.5l3 3 6-7');
            svg.append(tick);
            box.append(svg);
        }
        shown.replaceChildren(box, ...(label ? [el('span', 'card-check-label', label)] : []));
        cell.removeAttribute('title');
    };

    /** Draws a button in `shown`: its label alone, the shape being the key, pressed by a click anywhere on it; its value is how many times it has been. */
    const paintButton = (cell: HTMLElement, shown: HTMLElement, label: string, presses: number): void => {
        cell.classList.remove('is-number', 'is-over-zero');
        const button = el('span', 'card-button', label);
        button.setAttribute('role', 'button');
        button.title = `Pressed ${presses} ${presses === 1 ? 'time' : 'times'}: click to press`;
        shown.replaceChildren(button);
        cell.removeAttribute('title');
    };

    /** A slider's or a knob's range, from its formula (0 to 100 by 1 when it has none). */
    const rangeOf = (card: Card): Range | { problem: string } =>
        readRange(card.cell && card.cell.text.trim() !== '' ? extraValues.get(card.id)?.get(RANGE_EXTRA) ?? { error: 'not worked out yet' } : undefined);

    /** An XY pad's ranges, from its formula (0 to 100 by 1 both ways when it has none). */
    const padRangeOf = (card: Card): PadRange | { problem: string } =>
        readPadRange(card.cell && card.cell.text.trim() !== '' ? extraValues.get(card.id)?.get(RANGE_EXTRA) ?? { error: 'not worked out yet' } : undefined);

    /**
     * Draws an XY pad in `shown`: a field with a faint cross through its
     * middle and a dot where it stands, across and up, in the blue of what
     * can be operated, filled while it is pressed; its value, x and y,
     * written small in a corner.
     */
    const paintPad = (card: Card, cell: HTMLElement, shown: HTMLElement): void => {
        cell.classList.remove('is-number', 'is-over-zero');
        const range = padRangeOf(card);
        if ('problem' in range) {
            cell.classList.add('is-error');
            shown.textContent = '!';
            cell.title = range.problem;
            return;
        }
        const x = clampNotch(range.x, card.cell?.notch ?? 0);
        const y = clampNotch(range.y, card.cell?.notchY ?? 0);
        const pad = el('span', `card-range is-pad${card.cell?.touching ? ' is-touching' : ''}`);
        pad.style.setProperty('--x', String(fractionOf(range.x, x)));
        pad.style.setProperty('--y', String(fractionOf(range.y, y)));
        const show = (value: GuestValue): string => showValue(value, { places: card.style.places, grouping: card.style.grouping });
        const text = `${show(rangeValue(range.x, x))}, ${show(rangeValue(range.y, y))}`;
        const area = el('span', 'card-pad-area');
        area.append(el('span', 'card-pad-dot'));
        pad.append(area, el('span', 'card-pad-value', text));
        pad.setAttribute('role', 'slider');
        pad.setAttribute('aria-label', card.name);
        pad.setAttribute('aria-valuetext', `x ${text.replace(', ', ', y ')}`);
        shown.replaceChildren(pad);
        cell.title = `${card.name}: across ${show(rangeValue(range.x, 0))} to ${show(rangeValue(range.x, range.x.steps))}, up ${show(rangeValue(range.y, 0))} to ${show(rangeValue(range.y, range.y.steps))}: drag on it, or use the arrow keys`;
    };

    /** A point `turn` of the way round a knob's sweep (0 its least, 1 its greatest), on a circle of radius `r` about its centre. */
    const knobPoint = (turn: number, r: number): string => {
        // The sweep runs clockwise through 270 degrees, from bottom left to bottom right, open at the bottom.
        const angle = ((135 + 270 * turn) * Math.PI) / 180;
        return `${(50 + r * Math.cos(angle)).toFixed(2)} ${(50 + r * Math.sin(angle)).toFixed(2)}`;
    };

    /**
     * Draws a slider or a knob in `shown`: its range's sweep, the part up to
     * where it stands in the blue of what can be operated, and its value as
     * any value is written. A slider lies across when the shape is wider
     * than it is tall, else upright; a knob turns through 270 degrees.
     */
    const paintRange = (card: Card, cell: HTMLElement, shown: HTMLElement, value: GuestValue): void => {
        const range = rangeOf(card);
        if ('problem' in range) {
            cell.classList.add('is-error');
            shown.textContent = '!';
            cell.title = range.problem;
            return;
        }
        const notch = clampNotch(range, card.cell?.notch ?? 0);
        const at = fractionOf(range, notch);
        const knob = card.cell?.kind === 'knob';
        const across = !knob && card.columns >= card.rows;
        const control = el('span', `card-range ${knob ? 'is-knob' : `is-slider ${across ? 'is-across' : 'is-upright'}`}`);
        control.style.setProperty('--at', String(at));
        const text = el('span', 'card-range-value');
        paintValue(cell, text, value, card.style);
        const written = (at: number): string => showValue(rangeValue(range, at), { places: card.style.places, grouping: card.style.grouping });
        const least = written(0);
        const greatest = written(range.steps);
        // A slider lying across keeps its value's room as wide as the widest
        // its value is written (both ends, and the step in from each), so
        // the groove never shortens under a drag and the thumb stays under
        // the pointer; never more than half the slider, so a groove is left.
        if (across) {
            const widest = Math.max(...[0, 1, range.steps - 1, range.steps].filter((at) => at >= 0 && at <= range.steps).map((at) => [...written(at)].length));
            text.style.minWidth = `min(${widest}ch, 50%)`;
        }
        control.setAttribute('role', 'slider');
        control.setAttribute('aria-label', card.name);
        control.setAttribute('aria-valuemin', '0');
        control.setAttribute('aria-valuemax', String(range.steps));
        control.setAttribute('aria-valuenow', String(notch));
        control.setAttribute('aria-valuetext', text.textContent ?? '');
        if (!knob) control.setAttribute('aria-orientation', across ? 'horizontal' : 'vertical');
        if (knob) {
            const svg = document.createElementNS(SVG, 'svg');
            svg.setAttribute('viewBox', '0 0 100 100');
            svg.setAttribute('aria-hidden', 'true');
            svg.classList.add('card-knob');
            const arc = (from: number, to: number, className: string): SVGPathElement => {
                const path = document.createElementNS(SVG, 'path');
                path.setAttribute('d', `M ${knobPoint(from, 40)} A 40 40 0 ${(to - from) * 270 > 180 ? 1 : 0} 1 ${knobPoint(to, 40)}`);
                path.classList.add(className);
                return path;
            };
            const face = document.createElementNS(SVG, 'circle');
            face.setAttribute('cx', '50');
            face.setAttribute('cy', '50');
            face.setAttribute('r', '46');
            face.classList.add('card-knob-face');
            svg.append(face, arc(0, 1, 'card-knob-sweep'));
            if (at > 0) svg.append(arc(0, at, 'card-knob-fill'));
            const pointer = document.createElementNS(SVG, 'path');
            pointer.setAttribute('d', `M ${knobPoint(at, 18)} L ${knobPoint(at, 31)}`);
            pointer.classList.add('card-knob-pointer');
            svg.append(pointer);
            control.append(svg, text);
        } else {
            const track = el('span', 'card-range-track');
            track.append(el('span', 'card-range-fill'), el('span', 'card-range-thumb'));
            control.append(track, text);
        }
        shown.replaceChildren(control);
        cell.title = `${card.name}: ${least} to ${greatest}${range.steps > 0 ? `, by ${showValue(rangeStep(range))}` : ''}: ${knob ? 'drag up or down on the dial to turn it, or from its edge to move it' : 'drag it'}, or use the arrow keys`;
    };

    /**
     * Draws a clock in `shown`: its count of ticks, and the key that starts
     * or stops it; the ticks it dropped, late, since it started, if any.
     */
    const paintClock = (card: Card, cell: HTMLElement, shown: HTMLElement, ticks: number): void => {
        cell.classList.remove('is-number', 'is-over-zero');
        const running = runs.has(card.id);
        // Painted at every tick: the parts are kept and changed, so the key stays under the pointer.
        // Only the key takes room where the value is set: the count and the late mark stand beside it,
        // so neither a longer count nor a late mark moves the key (B-4).
        let toggle = shown.querySelector<HTMLElement>(':scope > .card-clock > .card-clock-toggle');
        let count = shown.querySelector<HTMLElement>(':scope > .card-clock > .card-clock-beside > .card-clock-count');
        let beside = count?.parentElement ?? null;
        if (!toggle || !count || !beside) {
            toggle = el('span', 'card-clock-toggle');
            toggle.setAttribute('role', 'button');
            count = el('span', 'card-clock-count');
            beside = el('span', 'card-clock-beside');
            beside.append(count);
            const clock = el('span', 'card-clock');
            clock.append(toggle, beside);
            shown.replaceChildren(clock);
        }
        toggle.parentElement!.classList.toggle('is-right', card.align.across === 'right');
        // The key alone, framed by the shape's own line as a table is: ▶ drawn so its weight, not its box,
        // stands at the middle (as a player's play mark is set right of its box's middle), ❚❚ while running.
        const mark = running ? 'pause' : 'play';
        if (toggle.dataset.mark !== mark) {
            toggle.dataset.mark = mark;
            toggle.innerHTML = running
                ? '<svg viewBox="0 0 12 12" aria-hidden="true"><rect x="3" y="2" width="2.2" height="8" rx="0.4"/><rect x="6.8" y="2" width="2.2" height="8" rx="0.4"/></svg>'
                : '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3.4 2.1 10 6 3.4 9.9Z" stroke-linejoin="round" stroke-width="0.8"/></svg>';
        }
        toggle.setAttribute('aria-label', running ? `Stop ${card.name}` : `Start ${card.name}`);
        toggle.title = running ? 'Running: click to stop' : 'Stopped: click to start';
        count.textContent = String(ticks);
        const dropped = late.get(card.id) ?? 0;
        let lateMark = beside.querySelector<HTMLElement>(':scope > .card-clock-late');
        if (dropped > 0) {
            lateMark ??= beside.appendChild(el('span', 'card-clock-late'));
            lateMark.textContent = `${dropped} late`;
        } else lateMark?.remove();
        cell.classList.toggle('is-running', running);
        const rated = clockRate(card.cell?.text ?? '', extraValues.get(card.id)?.get(RATE_EXTRA));
        cell.classList.toggle('is-error', 'problem' in rated);
        if ('problem' in rated) {
            cell.title = rated.problem;
            return;
        }
        cell.title = `${rated.rate} a second; ${ticks} ${ticks === 1 ? 'tick' : 'ticks'}${dropped > 0 ? `; ${dropped} dropped, late, since it started (the shapes took longer to work out than a tick lasts)` : ''}`;
    };

    /** Draws a keys shape in `shown`: the keys held down now, or a key's mark when none is. */
    const paintKeys = (card: Card, cell: HTMLElement, shown: HTMLElement, held: readonly string[]): void => {
        cell.classList.remove('is-number', 'is-over-zero');
        const arrows: Readonly<Record<string, string>> = { ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Space: '␣', Enter: '⏎' };
        const short = (code: string): string => arrows[code] ?? code.replace(/^(?:Key|Digit)/u, '');
        const taken = acceptedKeys(card.cell?.text ?? '', extraValues.get(card.id)?.get(ACCEPT_EXTRA));
        // A caret, as where typing goes, blinking while it listens; the keys held, in deep blue, while any are.
        shown.replaceChildren(held.length > 0 ? el('span', 'card-keys is-held', held.map(short).join(' ')) : el('span', 'card-keys card-keys-caret'));
        cell.title = 'keys' in taken ? `Takes ${taken.keys.join(', ') || 'no keys'} while it listens` : taken.problem;
        cell.classList.toggle('is-error', 'problem' in taken);
    };

    /**
     * Draws a serial port shape in `shown`: closed, Connect; open, a lit
     * dot and the last line its port sent. A click anywhere on it connects
     * or closes it, as a clock's starts or stops it.
     */
    const paintSerial = (card: Card, cell: HTMLElement, shown: HTMLElement): void => {
        cell.classList.remove('is-number', 'is-over-zero');
        const serial = card.cell!;
        const baud = serialBaud(serial.text, extraValues.get(card.id)?.get(BAUD_EXTRA));
        const open = serial.serialOpen === true;
        cell.classList.toggle('is-open', open);
        cell.classList.toggle('is-error', 'problem' in baud);
        const toggle = el('span', 'card-serial-toggle', open ? '●' : ports.supported ? 'Connect' : 'No serial');
        shown.replaceChildren(toggle, ...(open ? [el('span', 'card-serial-line', serial.serialLine ?? '')] : []));
        if ('problem' in baud) {
            cell.title = baud.problem;
            return;
        }
        const count = serial.serialCount ?? 0;
        cell.title = !ports.supported
            ? 'This browser has no serial ports (Chrome, Edge and Firefox have them; Safari does not)'
            : open
                ? `Open at ${baud.baud} bits a second; ${count} ${count === 1 ? 'line' : 'lines'} received. Click it to close it`
                : `Closed. In the ops mode, Connect opens a port at ${baud.baud} bits a second`;
    };

    /**
     * Draws a dropdown in `shown`: its choice, as any value is written, and
     * the arrow that opens its options; a choice not among them is
     * marked, and says so when pointed at.
     */
    const paintDropdown = (card: Card, cell: HTMLElement, shown: HTMLElement): void => {
        const choice = card.cell?.choice ?? null;
        const value = el('span', 'card-drop-value');
        if (choice) paintValue(cell, value, choice, card.style);
        else {
            cell.classList.remove('is-number', 'is-over-zero');
            cell.removeAttribute('title');
        }
        const arrow = el('span', 'card-drop');
        arrow.setAttribute('aria-hidden', 'true');
        // Read out as a combobox, its choice as its value and its options as its description (K-09).
        const box = el('span', 'card-drop-box');
        box.setAttribute('role', 'combobox');
        box.setAttribute('aria-label', card.name);
        box.setAttribute('aria-haspopup', 'menu');
        box.setAttribute('aria-expanded', 'false');
        box.setAttribute('aria-readonly', 'true');
        box.append(value, arrow);
        shown.replaceChildren(box);
        const offered = dropdownOptions(extraValues.get(card.id)?.get('options'));
        const show = (option: GuestValue): string => showValue(option);
        box.setAttribute('aria-description', 'options' in offered
            ? (offered.options.length === 0 ? 'No options' : `Options: ${offered.options.map(show).join(', ')}`)
            : offered.problem);
        if (choice && 'options' in offered && !offered.options.some((option) => sameValue(option, choice))) {
            cell.classList.add('is-off-list');
            cell.title = 'This choice is not among the options';
        }
    };

    /**
     * Draws a board in `shown`: its value's rows as a grid of squares
     * filling the shape's box, each filled or written as `boardGrid` says,
     * every other square shaded on a checkered board.
     */
    /** What each board square was last painted with (its text, colour and fill), so a picture that changes repaints only the squares that changed. */
    const paintedSquares = new WeakMap<HTMLElement, string>();
    const paintBoard = (card: Card, cell: HTMLElement, shown: HTMLElement, grid: BoardGrid): void => {
        cell.classList.remove('is-number', 'is-over-zero');
        cell.removeAttribute('title');
        // Each square's own width and height: a wide, low square writes its text as large as its height allows.
        const across = (card.columns * SQUARE) / grid.columns;
        const down = (card.rows * SQUARE) / grid.rows;
        // The board of the same shape is kept, and only its squares that changed are painted again (A-3):
        // a clock moving a large board on changes a few squares a tick, not all of them.
        const layout = `${grid.rows}x${grid.columns}:${card.cell?.checkered === true}:${across}:${down}`;
        let board = shown.querySelector<HTMLElement>(':scope > .card-board');
        if (!board || board.dataset.layout !== layout) {
            board = el('div', `card-board${card.cell?.checkered ? ' is-checkered' : ''}`);
            board.dataset.layout = layout;
            board.style.gridTemplateColumns = `repeat(${grid.columns}, 1fr)`;
            board.style.gridTemplateRows = `repeat(${grid.rows}, 1fr)`;
            board.style.fontSize = `${squareTextSize(across, down, 'M')}px`;
            const parts: HTMLElement[] = [];
            for (let r = 0; r < grid.rows; r += 1) {
                for (let c = 0; c < grid.columns; c += 1) {
                    const part = el('span', `card-square${(r + c) % 2 === 1 ? ' is-dark' : ''}`);
                    part.dataset.row = String(r + 1);
                    part.dataset.column = String(c + 1);
                    parts.push(part);
                }
            }
            board.append(...parts);
            shown.replaceChildren(board);
        }
        const parts = board.children;
        grid.squares.forEach((row, r) =>
            row.forEach((each, c) => {
                const part = parts[r * grid.columns + c] as HTMLElement | undefined;
                if (!part) return;
                const key = `${each.text}\u0000${each.color ?? ''}\u0000${each.fill ?? ''}`;
                if (paintedSquares.get(part) === key) return;
                paintedSquares.set(part, key);
                part.textContent = each.text;
                // A longer or wider text is set smaller, so the whole of it can be read in its square.
                part.style.fontSize = each.text !== '' ? `${squareTextSize(across, down, each.text)}px` : '';
                part.style.color = each.color ? cssColor(each.color) : '';
                part.style.background = each.fill ? cssColor(each.fill) : '';
            })
        );
    };

    /**
     * Draws `drawing`, `card`'s picture, over its whole box, its view
     * stretched to fill it; what could not be drawn is said when pointed at.
     */
    /** What each drawing's canvas shows, and its size in CSS pixels, so a print can draw it again finer (V-02). */
    const drawnPictures = new WeakMap<HTMLCanvasElement, { readonly drawing: Drawing; readonly width: number; readonly height: number }>();
    const paintDrawingCell = (card: Card, cell: HTMLElement, shown: HTMLElement, drawing: Drawing): void => {
        cell.classList.remove('is-number', 'is-over-zero');
        if (drawing.problems.length > 0) cell.title = drawing.problems.join('\n');
        else cell.removeAttribute('title');
        const width = card.columns * SQUARE;
        const height = card.rows * SQUARE;
        const scale = window.devicePixelRatio || 1;
        const canvas = shown.querySelector<HTMLCanvasElement>('canvas.card-drawing') ?? el('canvas', 'card-drawing');
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        if (drawing.view) canvas.dataset.view = JSON.stringify(drawing.view);
        else delete canvas.dataset.view;
        const context = canvas.getContext('2d');
        if (context) {
            context.setTransform(scale, 0, 0, scale, 0, 0);
            context.clearRect(0, 0, width, height);
            paintDrawing(context, drawing, width, height);
        }
        drawnPictures.set(canvas, { drawing, width, height });
        if (canvas.parentElement !== shown) shown.replaceChildren(canvas);
    };

    /** The square of a table chosen to type into (counted from 0, row 0 the columns' names), by the table's id. */
    const tableCursors = new Map<string, { row: number; column: number }>();
    const cursorOf = (card: Card): { row: number; column: number } => tableCursors.get(card.id) ?? { row: 0, column: 0 };
    /** Where each table is scrolled to, by the table's id, kept when its shape is built again (on being chosen, say). */
    const tableScrolls = new Map<string, { top: number; left: number }>();
    /** The square each table last showed chosen, by the table's id: a cursor that moved is brought into sight, one left alone is not. */
    const tableShownCursors = new Map<string, string>();
    /** What a table last painted was painted from, by the table's id, so the same paint is not done twice (V-06). */
    const tablePainted = new Map<string, { readonly from: unknown; readonly cursor: string; readonly format: string; readonly spare: boolean; readonly wrap: HTMLElement }>();
    /** Each column's width, by what the table is painted from: measured once per change. */
    const tableWidths = new WeakMap<object, { readonly format: string; readonly widths: number[] }>();
    /** A formula's table as rows to show, by its value: worked out once per value. */
    const tableViews = new WeakMap<object, TableView | null>();
    const tableViewOf = (value: GuestValue): TableView | null => {
        if (!tableViews.has(value)) tableViews.set(value, tableView(value));
        return tableViews.get(value) ?? null;
    };
    /**
     * Draws `card` as a table: its squares as typed, with one empty row and
     * column more to type into while it is selected (left out otherwise, so
     * an unselected table shows only what it holds), the square chosen
     * marked while it is selected; or, `view` given, the table a formula gave, to read only.
     * Only the rows in sight are made, and more as it is scrolled, so a
     * table of a hundred thousand rows costs what one of fifty does (V-03).
     */
    const paintTable = (card: Card, cell: HTMLElement, shown: HTMLElement, view: TableView | null): void => {
        cell.classList.remove('is-number', 'is-over-zero');
        cell.removeAttribute('title');
        const grid = card.cell?.table ?? [];
        const from: object = view ?? grid;
        const cursor = selection?.cardId === card.id && !view && tableCursors.has(card.id) ? cursorOf(card) : null;
        const cursorKey = cursor ? `${cursor.row}:${cursor.column}` : '';
        // A formula's table writes its numbers as the shape's Decimal places and Digit grouping say (B-1).
        const { places, grouping } = card.style;
        const format = view ? `${places ?? ''}:${grouping === true}` : '';
        const spare = !view && selection?.cardId === card.id;
        const painted = tablePainted.get(card.id);
        if (painted && painted.from === from && painted.cursor === cursorKey && painted.format === format && painted.spare === spare && painted.wrap.parentElement === shown) return;
        const head = view ? view.names : grid[0] ?? [];
        // The empty column to type into is always laid out, seen only while the table is selected,
        // so choosing the table never moves its columns under the pointer (U-07); the empty row goes below them.
        const width = view ? view.names.length : Math.max(1, widestRow(grid) + 1);
        const height = view ? view.rows.length + 1 : Math.max(1, grid.length) + (spare ? 1 : 0);
        const text = (r: number, c: number): string => view
            ? r === 0 ? view.names[c] ?? '' : viewSquareText(view.rows[r - 1]?.[c], places, grouping === true)
            : (r === 0 ? head[c] : grid[r]?.[c]) ?? '';
        const measured = tableWidths.get(from);
        let widths = measured?.format === format ? measured.widths : undefined;
        if (!widths || widths.length !== width) {
            widths = tableColumnWidths(height, width, text);
            tableWidths.set(from, { format, widths });
        }
        const wrap = el('div', 'card-table-wrap');
        const table = el('table', `card-table${view ? ' is-read-only' : ''}`);
        const columns = el('colgroup');
        for (const each of widths) {
            const column = el('col');
            column.style.width = `${each}px`;
            columns.append(column);
        }
        table.style.width = `${widths.reduce((sum, each) => sum + each, 0)}px`;
        const isNumber = (r: number, c: number): boolean => view
            ? view.rows[r - 1]?.[c]?.t === 'num'
            : /^[+-]?[\d,]*\.?\d+(?:[eE][+-]?\d+)?$/u.test(text(r, c).trim());
        // A column's name stands over its values as they stand: to the right
        // over a column of numbers (judged by its first rows, however long it is).
        const numberColumns = Array.from({ length: width }, (_, c) => {
            let numbers = 0;
            for (let r = 1; r < Math.min(height, 201); r += 1) {
                if (text(r, c).trim() === '') continue;
                if (!isNumber(r, c)) return false;
                numbers += 1;
            }
            return numbers > 0;
        });
        const squareOf = (r: number, c: number): HTMLElement => {
            const written = text(r, c);
            const square = el(r === 0 ? 'th' : 'td', 'card-table-square', written);
            square.dataset.row = String(r);
            square.dataset.column = String(c);
            if (r === 0 ? numberColumns[c] : isNumber(r, c)) square.classList.add('is-number');
            // A square shaped as a date or a time that names none is kept as text, marked, saying why (S-15).
            const notTime = !view && r > 0 ? notTimeReason(written) : null;
            if (notTime !== null) {
                square.classList.add('is-not-time');
                square.title = notTime;
            }
            if (cursor && cursor.row === r && cursor.column === c) square.classList.add('is-cursor');
            if (!view && !spare && c === width - 1) square.classList.add('is-spare');
            return square;
        };
        const rowOf = (r: number): HTMLElement => {
            // Every other row below the names' row grey, the first white, as a spreadsheet's alternating colours.
            const row = el('tr', r === 0 ? 'is-head' : r % 2 === 0 ? 'is-banded' : '');
            for (let c = 0; c < width; c += 1) row.append(squareOf(r, c));
            return row;
        };
        const spacer = (rows: number): HTMLElement => {
            const row = el('tr', 'card-table-spacer');
            row.style.height = `${rows * TABLE_ROW_PX}px`;
            return row;
        };
        // The rows below the names' row: those in sight, with spacers standing for the rest.
        const body = el('tbody');
        const viewport = card.rows * SQUARE;
        let shownRows = { first: -1, last: -1 };
        const fill = (scrollTop: number): void => {
            const rows = rowsInSight(scrollTop, viewport, height - 1);
            if (rows.first === shownRows.first && rows.last === shownRows.last) return;
            shownRows = rows;
            const made: HTMLElement[] = [];
            if (rows.first > 0) made.push(spacer(rows.first));
            for (let r = rows.first; r < rows.last; r += 1) made.push(rowOf(r + 1));
            if (rows.last < height - 1) made.push(spacer(height - 1 - rows.last));
            body.replaceChildren(...made);
        };
        const kept = tableScrolls.get(card.id) ?? { top: 0, left: 0 };
        let top = kept.top;
        let left = kept.left;
        // A chosen square that moved is brought into sight.
        if (cursor && tableShownCursors.get(card.id) !== cursorKey) {
            const rowTop = cursor.row * TABLE_ROW_PX;
            if (cursor.row > 0 && rowTop - TABLE_ROW_PX < top) top = rowTop - TABLE_ROW_PX;
            if (rowTop + TABLE_ROW_PX > top + viewport) top = rowTop + TABLE_ROW_PX - viewport;
            const columnLeft = widths.slice(0, cursor.column).reduce((sum, each) => sum + each, 0);
            const columnRight = columnLeft + (widths[cursor.column] ?? 64);
            const across = card.columns * SQUARE;
            if (columnLeft < left) left = columnLeft;
            if (columnRight > left + across) left = columnRight - across;
            top = Math.max(0, top);
        }
        tableShownCursors.set(card.id, cursorKey);
        fill(top);
        const thead = el('thead');
        thead.append(rowOf(0));
        table.append(columns, thead, body);
        wrap.append(table);
        shown.replaceChildren(wrap);
        wrap.scrollTop = top;
        wrap.scrollLeft = left;
        tableScrolls.set(card.id, { top, left });
        let queued = false;
        wrap.addEventListener('scroll', () => {
            tableScrolls.set(card.id, { top: wrap.scrollTop, left: wrap.scrollLeft });
            if (queued) return;
            queued = true;
            requestAnimationFrame(() => {
                queued = false;
                fill(wrap.scrollTop);
            });
        }, { passive: true });
        tablePainted.set(card.id, { from, cursor: cursorKey, format, spare, wrap });
    };
    /** Writes `text` into the square at `row` and `column` of the table `card`, a change undone as any is. */
    const writeSquare = (card: Card, row: number, column: number, text: string): void => {
        const cell = card.cell;
        if (cell?.kind !== 'table') return;
        if ((cell.table?.[row]?.[column] ?? '') === text) return;
        card.cell = { ...cell, table: setSquare(cell.table ?? [], row, column, text) };
        unpainted.add(card.id);
        changedValue(card, cell);
    };
    /** Lays the rows of `text` (tab- or comma-separated) into the table `card` from its chosen square. */
    const pasteSquares = (card: Card, text: string): void => {
        const cell = card.cell;
        if (cell?.kind !== 'table') return;
        const rows = parseDelimited(text);
        const { row, column } = cursorOf(card);
        const table = pasteInto(cell.table ?? [], rows, row, column);
        card.cell = { ...cell, table };
        // The shape grows to show what was pasted, as a dropped CSV's does, never shrinks (V-12).
        const fit = tableFit(card, table);
        if (fit.across > card.columns || fit.down > card.rows) resizeCard(card, Math.max(card.rows, fit.down), Math.max(card.columns, fit.across));
        unpainted.add(card.id);
        draw();
        changedValue(card, cell);
        toast(`Pasted ${rowsSaid(rows.length, row === 0)} into ${card.name}.`);
    };
    /**
     * Types into the chosen square of the table `card`, in place: Enter
     * keeps it and goes down, Tab keeps it and goes right (Shift back),
     * Escape leaves it as it was.
     */
    const editSquare = (card: Card, initial?: string): void => {
        const { row, column } = cursorOf(card);
        tableCursors.set(card.id, { row, column });
        const find = (): HTMLElement | null =>
            surface.querySelector<HTMLElement>(`.card-cell[data-card="${CSS.escape(card.id)}"] .card-table-square[data-row="${row}"][data-column="${column}"]`);
        if (!find()) {
            // Scrolled out of sight: brought back, then typed into.
            tableShownCursors.delete(card.id);
            tablePainted.delete(card.id);
            unpainted.add(card.id);
            paintValues(new Set([card.id]));
        }
        const square = find();
        if (!square) return;
        const input = el('input', 'card-table-editor');
        input.value = initial ?? card.cell?.table?.[row]?.[column] ?? '';
        input.spellcheck = false;
        input.autocomplete = 'off';
        square.replaceChildren(input);
        input.focus();
        let finished = false;
        const finish = (commit: boolean, move?: [number, number]): void => {
            if (finished) return;
            finished = true;
            if (move) tableCursors.set(card.id, { row: Math.max(0, row + move[0]), column: Math.max(0, column + move[1]) });
            if (commit) writeSquare(card, row, column, input.value);
            // The square typed into holds the editor: painted again whatever else changed.
            tablePainted.delete(card.id);
            unpainted.add(card.id);
            paintValues(new Set([card.id]));
            scroller.focus({ preventScroll: true });
        };
        input.addEventListener('keydown', (event) => {
            if (event.isComposing) return;
            event.stopPropagation();
            if (event.key === 'Enter') {
                event.preventDefault();
                finish(true, [1, 0]);
            } else if (event.key === 'Tab') {
                event.preventDefault();
                finish(true, [0, event.shiftKey ? -1 : 1]);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                finish(false);
            }
        });
        input.addEventListener('blur', () => finish(true));
    };
    /** Moves the chosen square of the selected table `card` by `rows` and `columns`. */
    const moveCursor = (card: Card, rows: number, columns: number): void => {
        // The first arrow on a table with no square chosen chooses its first.
        if (!tableCursors.has(card.id)) [rows, columns] = [0, 0];
        const { row, column } = cursorOf(card);
        tableCursors.set(card.id, { row: Math.max(0, row + rows), column: Math.max(0, column + columns) });
        unpainted.add(card.id);
        paintValues(new Set([card.id]));
    };

    /** How the formulas' language writes NIL, a List and the truth values. */
    const notation = (): Notation => guest().notation ?? AJISAI_NOTATION;
    const examples = (): GuestExamples => guest().examples ?? AJISAI_EXAMPLES;

    /** Writes the cards' values on their cells: only those of `only`, or every one. */
    const paintValues = (only?: ReadonlySet<string>): void => {
        const cards = new Map(sheet().children.map((card) => [card.id, card]));
        const cells = only
            ? [...only].flatMap((id) => {
                const cell = cards.has(id) ? surface.querySelector<HTMLElement>(`.card-cell[data-card="${CSS.escape(id)}"]`) : null;
                return cell ? [cell] : [];
            })
            : surface.querySelectorAll<HTMLElement>('.card-cell');
        // A card on another sheet is painted when its sheet is drawn.
        unpainted = new Set();
        for (const cell of cells) {
            const card = cards.get(cell.dataset.card ?? '');
            const shown = cell.querySelector<HTMLElement>('.card-cell-value');
            if (!card || !shown) continue;
            // A board shows its picture, not its value (the square last clicked).
            const picture = card.cell?.kind === 'board' ? extraValues.get(card.id)?.get(PICTURE_EXTRA) : undefined;
            const result = card.cell?.kind === 'board' ? picture : values.get(card.id);
            cell.classList.toggle('is-error', result?.error !== undefined);
            cell.classList.remove('is-off-list');
            const drawing = card.cell?.kind === 'board' && card.cell.drawing && picture?.value ? readDrawing(picture.value, (value) => showValue(value)) : null;
            const grid = picture?.value && !card.cell?.drawing ? boardGrid(picture.value, (value) => showValue(value)) : null;
            cell.classList.toggle('is-board', grid !== null || drawing !== null);
            // A drawing with items it cannot draw is marked at its corner, saying why when pointed at.
            const element = cell.closest<HTMLElement>('.card');
            // A board's squares whose Records cannot be read whole are said the same way (S-08, S-09).
            const pictureProblems = drawing?.problems ?? grid?.problems ?? [];
            element?.classList.toggle('has-draw-problem', pictureProblems.length > 0);
            const drawMark = element?.querySelector<HTMLElement>('.card-draw-mark');
            if (drawMark) drawMark.title = pictureProblems.join('\n');
            cell.classList.toggle('is-table', card.cell?.kind === 'table' && (card.cell.text.trim() === '' || (result?.value !== undefined && tableViewOf(result.value) !== null)));
            cell.classList.toggle('is-keys', card.cell?.kind === 'keys');
            cell.classList.toggle('is-serial', card.cell?.kind === 'serial');
            // A shape taller than wide keeps its edge room the other way round: 8 pixels across, 16 down.
            cell.classList.toggle('is-tall', card.rows > card.columns);
            if (card.cell?.kind !== 'serial') cell.classList.remove('is-open');
            cell.classList.toggle('is-clock', card.cell?.kind === 'clock');
            cell.classList.toggle('is-range', (isRangeKind(card.cell?.kind) || card.cell?.kind === 'pad') && result?.error === undefined);
            if (card.cell?.kind !== 'clock') cell.classList.remove('is-running');
            paintLook(card, cell);
            if (card.cell?.kind === 'checkbox' && result?.error === undefined) {
                paintCheckbox(cell, shown, card.cell.checked === true, card.cell.text.trim());
            } else if (card.cell?.kind === 'button' && result?.error === undefined) {
                paintButton(cell, shown, card.cell.text.trim() || card.name, card.cell.presses ?? 0);
            } else if (card.cell?.kind === 'dropdown' && result?.error === undefined) {
                paintDropdown(card, cell, shown);
            } else if (isRangeKind(card.cell?.kind) && result?.value !== undefined) {
                paintRange(card, cell, shown, result.value);
            } else if (card.cell?.kind === 'pad' && result?.value !== undefined) {
                paintPad(card, cell, shown);
            } else if (card.cell?.kind === 'clock') {
                paintClock(card, cell, shown, card.cell.ticks ?? 0);
            } else if (card.cell?.kind === 'keys') {
                paintKeys(card, cell, shown, card.cell.keysHeld ?? []);
            } else if (card.cell?.kind === 'serial') {
                paintSerial(card, cell, shown);
            } else if (card.cell?.kind === 'table' && card.cell.text.trim() === '') {
                paintTable(card, cell, shown, null);
            } else if (card.cell?.kind === 'table' && result?.value !== undefined && tableViewOf(result.value)) {
                paintTable(card, cell, shown, tableViewOf(result.value));
            } else if (!card.cell || !result) {
                shown.textContent = '';
                cell.removeAttribute('title');
                cell.classList.remove('is-number', 'is-over-zero');
            } else if (result.error !== undefined) {
                shown.textContent = '!';
                cell.title = result.error;
                cell.classList.remove('is-number', 'is-over-zero');
            } else if (grid) {
                paintBoard(card, cell, shown, grid);
            } else if (drawing) {
                paintDrawingCell(card, cell, shown, drawing);
            } else if (card.cell.kind === 'text' || card.cell.kind === 'string') {
                shown.textContent = card.cell.kind === 'text' ? card.cell.text.trim() : card.cell.text;
                cell.removeAttribute('title');
                cell.classList.remove('is-number', 'is-over-zero');
            } else {
                paintValue(cell, shown, result.value, card.style);
            }
        }
        paintFormulaBar();
    };

    // ── Drawing ──────────────────────────────────────────────────────────────
    /** The shown sheet's page: the Canvas, in the silver ratio, standing as the sheet does. */
    const page = (): Rect => pageRect(orientationOf(sheet()));
    /** Where the shown sheet's shapes may stand: its page less the room at its edge. */
    const area = (): Rect => placeRect(orientationOf(sheet()));
    /** Where the shown page's grid lines lie off its edge. */
    const gridAt = (): { x: number; y: number } => gridOffset(orientationOf(sheet()));
    /** Where `card` may stand: the inner trim of the shape it is inside, or of the page. */
    const roomOf = (card: Card): Rect => {
        const above = parentOf(card, sheet().children);
        return above ? innerTrim(cardRect(above)) : area();
    };
    /**
     * How tall the canvas shows: on a phone the canvas is as tall as its page and
     * scrolls with the panel under it, so it is what shows of the two.
     */
    /** The canvas's least room above the page, where the sheet's place stands (--canvas-head: 32px + 1.75rem). */
    const CANVAS_HEAD = 60;
    const canvasHeight = (): number => Math.min(scroller.clientHeight, workspaceAreas.clientHeight || scroller.clientHeight);
    const sizeSurface = (): void => {
        let { width, height } = page();
        // A sheet's back fits what shows of the canvas, so its corners, where
        // its buttons stand, are always in view.
        if (flipped) {
            // The canvas's least room: 32px at the sides and foot, 60px above (.canvas-scroll).
            width = Math.max(240, Math.min(width, scroller.clientWidth - 2 * 32));
            height = Math.max(240, Math.min(height, canvasHeight() - CANVAS_HEAD - 32));
        }
        surface.style.width = `${width}px`;
        surface.style.height = `${height}px`;
        surface.dataset.orientation = orientationOf(sheet());
        // An opened shape is enlarged to fill what shows of the canvas, as a sheet's page does, up to six times its size.
        const at = flipped ? null : openShape();
        const room = 2 * 32;
        // Across, 32px either side; down, the band above for the sheet's place and 32px below.
        const roomDown = CANVAS_HEAD + 32;
        // Away from a phone, a page larger than the canvas is drawn smaller
        // until the whole of it shows, never smaller than half; on a phone
        // it keeps its size and the canvas scrolls.
        const fixed = flipped || isNarrow() || scroller.clientWidth === 0;
        const wholeFit = fixed ? 1 : Math.max(0.5, Math.min(1, (scroller.clientWidth - room) / width, (canvasHeight() - roomDown) / height));
        // Fitted as chosen beside the sheet's place (U-08): whole, as above; the page's width filling the canvas's; or its own size.
        const fit = fixed ? 1
            : fitting === 'width' ? Math.max(0.5, Math.min(PINCH_MOST, (scroller.clientWidth - room) / width))
                : fitting === 'actual' ? 1 : wholeFit;
        if (at) zoom = Math.max(1, Math.min(6, (scroller.clientWidth - room) / cardRect(at).width, (canvasHeight() - room) / cardRect(at).height));
        else if (flipped || scroller.clientWidth === 0) zoom = 1;
        else {
            // Pinched larger or smaller: from the whole page in sight up to four times its size.
            const whole = Math.max(0.1, Math.min(1, (scroller.clientWidth - room) / width, (canvasHeight() - roomDown) / height));
            zoom = Math.min(PINCH_MOST, Math.max(Math.min(whole, fit), fit * pinched));
            pinched = zoom / fit;
        }
        surface.style.zoom = zoom === 1 ? '' : String(zoom);
        zoomBtn.textContent = `${Math.round(zoom * 100)}%`;
        zoomBtn.title = `The page is drawn at ${Math.round(zoom * 100)}%: press to show the whole page, its width or its own size`;
        zoomBtn.setAttribute('aria-label', `Zoom ${Math.round(zoom * 100)}%: choose how the page fits`);
        // Name tags keep their size on the screen (.card-name-tag).
        surface.style.setProperty('--zoom', String(zoom));
        placeFoot();
    };
    /** Centres the row of the sheet's place on what shows of the page, or on the canvas when none of it shows. */
    const placeFoot = (): void => {
        const page = surface.getBoundingClientRect();
        const canvas = scroller.getBoundingClientRect();
        const from = Math.max(page.left, canvas.left);
        const to = Math.min(page.right, canvas.right);
        const middle = from < to ? (from + to) / 2 : (canvas.left + canvas.right) / 2;
        const frame = canvasArea.getBoundingClientRect();
        foot.style.left = `${middle - frame.left}px`;
        // Halfway between the canvas's top and the page's (the canvas keeps a
        // band there for it), else, scrolled, over the page's top edge.
        const above = page.top - frame.top;
        const high = foot.offsetHeight;
        const footTop = Math.max(8, above >= high + 16 ? (above - high) / 2 : above - high / 2);
        foot.style.top = `${footTop}px`;
        // A note stands just under the sheet's place, never over it (U-12).
        // On a phone the note is fixed to the screen, so it is placed by the screen's measure; while a back shows, as before.
        if (isNarrow()) toastBox.style.top = high > 0 ? `${frame.top + footTop + high + 8}px` : '';
        else toastBox.style.top = `${footTop + high + 8}px`;
        // The panel's heading stands in the same band, centred alike.
        workspaceAreas.style.setProperty('--page-top', `${Math.max(0, Math.round(above))}px`);
    };
    scroller.addEventListener('scroll', placeFoot, { passive: true });
    // The canvas changes size with the window, so the page is fitted again.
    if (typeof ResizeObserver !== 'undefined') {
        let seenWidth = -1;
        let seenHeight = -1;
        new ResizeObserver(() => {
            if ((scroller.clientWidth === seenWidth && scroller.clientHeight === seenHeight) || sheets.length === 0) return;
            seenWidth = scroller.clientWidth;
            seenHeight = scroller.clientHeight;
            sizeSurface();
            paintTurns();
        }).observe(scroller);
    }
    /** How many times larger than it would be shown the page has been pinched: 1 until a pinch. */
    let pinched = 1;
    /** How the page is fitted to the canvas, as chosen beside its place and kept on this device (U-08). */
    type Fitting = 'whole' | 'width' | 'actual';
    const FITTING_KEY = 'rikyu-builder-fitting';
    let fitting: Fitting = ((): Fitting => {
        try {
            const kept = globalThis.localStorage?.getItem(FITTING_KEY);
            return kept === 'width' || kept === 'actual' ? kept : 'whole';
        } catch {
            return 'whole';
        }
    })();
    const fitTo = (next: Fitting): void => {
        fitting = next;
        pinched = 1;
        try {
            globalThis.localStorage?.setItem(FITTING_KEY, next);
        } catch {
            // Kept for this visit only.
        }
        sizeSurface();
        scroller.scrollLeft = 0;
        scroller.scrollTop = 0;
        placeFoot();
    };
    /** The most a page is pinched up to, times its own size. */
    const PINCH_MOST = 4;
    /**
     * Pinches the page to `next` times the size it would be shown, keeping
     * the point of it under (`x`, `y`) where it is.
     */
    const pinchTo = (next: number, x: number, y: number): void => {
        const before = surface.getBoundingClientRect();
        const was = zoom;
        const across = (x - before.left) / was;
        const down = (y - before.top) / was;
        pinched = next;
        sizeSurface();
        if (zoom === was) return;
        let after = surface.getBoundingClientRect();
        scroller.scrollLeft += after.left + across * zoom - x;
        scroller.scrollTop += after.top + down * zoom - y;
        // On a phone the screen, not the canvas, scrolls down.
        after = surface.getBoundingClientRect();
        workspaceAreas.scrollTop += after.top + down * zoom - y;
    };
    /** How many times larger the surface is drawn than its own pixels: above 1 while an opened shape is enlarged, below 1 while a page larger than the canvas is fitted to it, and either while pinched. */
    let zoom = 1;

    /** Places `element` where `rect` is on the canvas. */
    const placeElement = (element: HTMLElement, rect: Rect): void => {
        element.style.left = `${rect.x}px`;
        element.style.top = `${rect.y}px`;
        element.style.width = `${rect.width}px`;
        element.style.height = `${rect.height}px`;
    };

    /** A shape's element as last drawn, and what it was drawn from. */
    interface Drawn {
        readonly element: HTMLElement;
        readonly key: string;
    }
    /** The shown sheet's shapes as last drawn, by card id. */
    let drawn = new Map<string, Drawn>();
    /** Marks a gesture leaves on an element for a moment; an element wearing one is drawn afresh. */
    const TRANSIENT = ['is-editing', 'is-resizing', 'is-moving'];
    /** Everything a shape's element is built from but its place and its value. */
    /** Lays a shape's background image on its cell, over its fill, as its fit says; the outline cuts it. */
    const paintImage = (cell: HTMLElement, image: CardImage | undefined): void => {
        if (!image) return;
        cell.style.backgroundImage = `url("${image.src}")`;
        cell.style.backgroundRepeat = 'no-repeat';
        cell.style.backgroundPosition = 'center';
        cell.style.backgroundSize = image.fit === 'stretch' ? '100% 100%' : image.fit === 'fit' ? 'contain' : 'cover';
        cell.classList.add('has-image');
    };

    const drawnKey = (card: Card): string =>
        JSON.stringify([
            // Its name, which its tag shows while names are shown, so a rename shows at once (S-14).
            card.name, card.rows, card.columns, card.corners, card.align, card.style, selection?.cardId === card.id ? 2 : picked.has(card.id) ? 1 : 0,
            card.path ?? null, card.line ?? null, using, card.rounded ?? 0,
            card.image ? [card.image.fit, card.image.src.length, card.image.src.slice(-24)] : null,
            boundaryLanguage(card), clipOf(card)
        ]);
    /** How much of `card` the shapes it is inside cut away, as a CSS inset from its own box; null when none. */
    const clipOf = (card: Card): string | null => {
        if (card.line) return null;
        const within = enclosingRect(card, sheetOf(card).children);
        if (!within) return null;
        const rect = cardRect(card);
        const top = Math.max(0, within.y - rect.y);
        const left = Math.max(0, within.x - rect.x);
        const bottom = Math.max(0, rect.y + rect.height - (within.y + within.height));
        const right = Math.max(0, rect.x + rect.width - (within.x + within.width));
        return top + left + bottom + right === 0 ? null : `inset(${top}px ${right}px ${bottom}px ${left}px)`;
    };
    /** The language `card` names for itself, where it is not its sheet's: the mark of a language boundary; null elsewhere. */
    const boundaryLanguage = (card: Card): string | null =>
        card.language !== undefined && !card.line && card.language !== languageOf(scopeOf(homeOf(card), sheetOf(card))) ? card.language : null;

    const cardElement = (card: Card): HTMLElement => {
        if (card.line) return lineElement(card);
        const element = el('div', 'card');
        element.dataset.card = card.id;
        // A shape holding shapes is a named group of them; a shape is never a section, as it heads nothing.
        if (sheet().children.some((each) => each.parent === card.id)) {
            element.setAttribute('role', 'group');
            element.setAttribute('aria-label', card.name);
        }
        placeElement(element, cardRect(card));
        // The card is its cell, cut to its outline; the shade under it draws
        // the outline's edge and shadow the same way for every outline.
        const outline = card.path ? ringsClipPath(shapeRings(card)) : shapeOutline(card);
        const { style } = card;
        // A shape with no fill casts no shadow: the canvas shows through it.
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
        cell.style.backgroundColor = cssColor(style.fill);
        paintImage(cell, card.image);
        cell.style.setProperty('--card-ink', cssColor(style.textColor));
        cell.style.fontSize = `${TEXT_SIZE_PX[style.textSize]}px`;
        cell.style.setProperty('--text-line', `${TEXT_LINE_PX[style.textSize]}px`);
        // The value is set in the room its outline holds, by the card's alignment.
        const place = placeOfText(card);
        const text = el('div', `card-text align-${card.align.across} align-${card.align.down}`);
        const percent = (at: number): string => `${Math.round(at * 10000) / 100}%`;
        Object.assign(text.style, { left: percent(place.left), top: percent(place.top), width: percent(place.width), height: percent(place.height) });
        text.append(el('span', 'card-cell-value'));
        cell.append(text);
        paper.append(cell);
        const flag = el('span', 'card-flag');
        flag.setAttribute('role', 'img');
        flag.setAttribute('aria-label', 'Validation');
        paper.append(flag);
        const mark = el('span', 'card-effect-mark');
        mark.setAttribute('role', 'img');
        mark.setAttribute('aria-label', 'Effect problem');
        paper.append(mark);
        const nextMark = el('span', 'card-next-mark');
        nextMark.setAttribute('role', 'img');
        nextMark.setAttribute('aria-label', 'Formula error');
        paper.append(nextMark);
        const drawMark = el('span', 'card-draw-mark');
        drawMark.setAttribute('role', 'img');
        drawMark.setAttribute('aria-label', 'Drawing problem');
        paper.append(drawMark);
        const line = outlineLine(card);
        if (line) paper.append(line);
        element.append(paper);
        // Its name, outside its top-left corner, while names are shown: never in the way of a press, never printed.
        element.append(el('span', 'card-name-tag', card.name));
        // A shape written in a language other than its sheet's says which, at its top-right, on screen only.
        const boundary = boundaryLanguage(card);
        if (boundary !== null) {
            const mark = el('span', 'card-language', boundary);
            const home = homeOf(card);
            mark.title = `${card.name}'s formulas are written in ${boundary}; the rest of ${home.name} in ${languageOf(scopeOf(home, sheetOf(card)))}`;
            element.append(mark);
        }
        // A shape inside another is seen only within it: what runs past its outline is cut away.
        const clip = clipOf(card);
        if (clip !== null) {
            element.classList.add('is-inside');
            for (const part of element.querySelectorAll<HTMLElement>(':scope > .card-shade, :scope > .card-paper')) part.style.clipPath = clip;
        }
        // A selected card is marked outside its edge, never inside, and
        // casts nothing: handles at its corners and edge midpoints that
        // shape it. Several chosen together each wear handles, and any of
        // them shapes them all at once.
        if (selection?.cardId === card.id || picked.has(card.id)) {
            element.classList.add('is-active');
            markChosen(element, card);
        }
        return element;
    };

    /**
     * A chosen shape's marks beside its outline: handles that shape it, in
     * the dev mode only; in the ops mode nothing is shaped (U-03).
     */
    const markChosen = (element: HTMLElement, card: Card): void => {
        if (using) return;
        if (card.line) {
            // A chosen line is marked by a dot on each end, which only shows
            // it is chosen: a line is never joined again, but made anew.
            const rect = cardRect(card);
            const ends = toPixels([card.line.points], { x: 0, y: 0, width: rect.width, height: rect.height })[0]!;
            for (const [at, point] of [['start', ends[0]], ['end', ends[ends.length - 1]]] as const) {
                if (!point) continue;
                const handle = el('div', 'card-handle is-end');
                handle.dataset.at = at;
                handle.dataset.card = card.id;
                Object.assign(handle.style, { left: `${point[0]}px`, top: `${point[1]}px` });
                element.append(handle);
            }
            return;
        }
        for (const at of HANDLES) {
            const handle = el('div', 'card-handle');
            handle.dataset.at = at;
            handle.dataset.card = card.id;
            element.append(handle);
        }
    };

    /** Where a shape's value is set: in the room its stock outline holds, or, for one of its own form, the room found inside it. */
    const placeOfText = (card: Card): BoxPart => {
        if (!card.path) return textPlace(card.corners, card.align);
        const { middle, ...room } = drawnTextRoom(card.path);
        if (card.align.down !== 'middle') return room;
        const centre = Math.min(Math.max(middle, room.top), room.top + room.height);
        const reach = Math.min(centre - room.top, room.top + room.height - centre);
        return reach <= 0 ? room : { left: room.left, top: centre - reach, width: room.width, height: 2 * reach };
    };

    /**
     * A line: drawn in its box's pixels, its colour, width and dashes as its
     * style's line, and an arrowhead at an end that has one; it is taken by
     * its stroke (a band a few pixels wide), never by its box, so shapes
     * under the box stay within reach. Its value, if it holds one, stands
     * in the middle of its box.
     */
    const lineElement = (card: Card): HTMLElement => {
        const own = card.line!;
        const element = el('div', 'card is-line');
        element.dataset.card = card.id;
        const rect = cardRect(card);
        placeElement(element, rect);
        const { line, lineWidth, lineStyle } = card.style;
        const width = Math.max(1, lineWidth);
        const svg = document.createElementNS(SVG, 'svg');
        svg.setAttribute('class', 'card-line');
        svg.setAttribute('viewBox', `0 0 ${rect.width} ${rect.height}`);
        svg.setAttribute('aria-hidden', 'true');
        const points = toPixels([own.points], { x: 0, y: 0, width: rect.width, height: rect.height })[0]!;
        // The stroke stops short of an arrowhead's tip, so a wide line's square end never shows past it.
        const drawn = points.map((point) => [...point] as [number, number]);
        const shorten = (at: number, from: number): void => {
            const [tx, ty] = drawn[at]!;
            const [fx, fy] = drawn[from]!;
            const run = Math.hypot(tx - fx, ty - fy);
            const back = Math.min(run, arrowLength(width) * 0.6);
            if (run > 0) drawn[at] = [tx - ((tx - fx) / run) * back, ty - ((ty - fy) / run) * back];
        };
        const heads: Point[][] = [];
        if (drawn.length >= 2 && (own.arrows === 'start' || own.arrows === 'both')) {
            heads.push(arrowHead(points[1]!, points[0]!, width));
            shorten(0, 1);
        }
        if (drawn.length >= 2 && (own.arrows === 'end' || own.arrows === 'both')) {
            const last = points.length - 1;
            heads.push(arrowHead(points[last - 1]!, points[last]!, width));
            shorten(last, last - 1);
        }
        const d = `M${drawn.map(([x, y]) => `${x} ${y}`).join(' L')}`;
        const chosen = selection?.cardId === card.id || picked.has(card.id);
        if (line !== 'none' && lineWidth > 0) {
            const path = document.createElementNS(SVG, 'path');
            path.setAttribute('d', d);
            path.setAttribute('fill', 'none');
            path.setAttribute('stroke', cssColor(line));
            path.setAttribute('stroke-width', String(lineWidth));
            path.setAttribute('stroke-linejoin', 'round');
            const dashes = lineDashes(lineStyle, lineWidth);
            if (dashes) path.setAttribute('stroke-dasharray', dashes);
            svg.append(path);
            for (const head of heads) {
                const polygon = document.createElementNS(SVG, 'polygon');
                polygon.setAttribute('points', head.map(([x, y]) => `${x},${y}`).join(' '));
                polygon.setAttribute('fill', cssColor(line));
                svg.append(polygon);
            }
        }
        // What a press takes: the stroke, widened.
        const hit = document.createElementNS(SVG, 'path');
        hit.setAttribute('class', 'card-hit');
        hit.dataset.card = card.id;
        hit.setAttribute('d', `M${points.map(([x, y]) => `${x} ${y}`).join(' L')}`);
        hit.setAttribute('stroke-width', String(width + 14));
        svg.append(hit);
        const paper = el('div', 'card-paper');
        const cell = el('div', `card-cell font-${card.style.font}`);
        cell.dataset.card = card.id;
        cell.style.setProperty('--card-ink', cssColor(card.style.textColor));
        cell.style.fontSize = `${TEXT_SIZE_PX[card.style.textSize]}px`;
        cell.style.setProperty('--text-line', `${TEXT_LINE_PX[card.style.textSize]}px`);
        const text = el('div', `card-text align-${card.align.across} align-${card.align.down}`);
        Object.assign(text.style, { left: '0', top: '0', width: '100%', height: '100%' });
        text.append(el('span', 'card-cell-value'));
        cell.append(text);
        paper.append(svg, cell);
        element.append(paper);
        if (chosen) {
            element.classList.add('is-active');
            markChosen(element, card);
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
        const path = card.path
            ? document.createElementNS(SVG, 'path')
            : card.corners === ELLIPSE
                ? document.createElementNS(SVG, 'ellipse')
                : document.createElementNS(SVG, 'polygon');
        if (card.path) {
            path.setAttribute('d', ringsPath(shapeRings(card)));
            path.setAttribute('fill-rule', 'evenodd');
        } else if (card.corners === ELLIPSE) {
            for (const [name, value] of [['cx', '50'], ['cy', '50'], ['rx', '50'], ['ry', '50']] as const) path.setAttribute(name, value);
        } else {
            path.setAttribute('points', shapeCorners(card).map(([x, y]) => `${x * 100},${y * 100}`).join(' '));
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

    /**
     * Where one shape lies over another, the one behind is not lost: its
     * outline is drawn dashed over the one in front, within the front one's
     * outline, on screen only, never printed. A shape lying over others stands
     * apart from them (`is-stacked`), so its paper hides what is behind it
     * and its shadow falls on them.
     */
    /**
     * The grid shown under the shapes while Show grid is on, a setting the
     * workbook keeps and the page prints. Grid paper, not plain squares: a
     * dot where each square's lines cross (8 pixels, where shapes snap), a
     * dotted line every 4 squares (32) and a pale line every 8 (64). The
     * inner trim is not drawn.
     */
    let showGrid = false;
    const gridLayer = document.createElementNS(SVG, 'svg');
    gridLayer.setAttribute('class', 'canvas-grid');
    gridLayer.setAttribute('aria-hidden', 'true');
    let gridDrawn = '';
    const paintGrid = (): void => {
        const { width, height } = page();
        const key = `${width}x${height}`;
        if (key === gridDrawn) return;
        gridDrawn = key;
        gridLayer.setAttribute('width', String(width));
        gridLayer.setAttribute('height', String(height));
        gridLayer.setAttribute('viewBox', `0 0 ${width} ${height}`);
        const parts: string[] = [];
        const line = (x1: number, y1: number, x2: number, y2: number, kind: string): void => {
            parts.push(`<line class="${kind}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`);
        };
        // Laid out from the inner trim, inside it, so whole blocks of 8 squares fill it and nothing is drawn at the edge.
        const trim = pageTrim(orientationOf(sheet()));
        const [left, top, right, bottom] = [trim.x, trim.y, width - trim.x, height - trim.y];
        const dots: string[] = [];
        for (let y = top + SQUARE; y < bottom; y += SQUARE) {
            for (let x = left + SQUARE; x < right; x += SQUARE) {
                if ((x - left) % (4 * SQUARE) !== 0 && (y - top) % (4 * SQUARE) !== 0) dots.push(`M${x} ${y}h0`);
            }
        }
        parts.push(`<path class="grid-dot" d="${dots.join('')}"/>`);
        for (let x = left + 4 * SQUARE; x < right; x += 4 * SQUARE) line(x, top, x, bottom, (x - left) % (8 * SQUARE) === 0 ? 'grid-pale' : 'grid-dotted');
        for (let y = top + 4 * SQUARE; y < bottom; y += 4 * SQUARE) line(left, y, right, y, (y - top) % (8 * SQUARE) === 0 ? 'grid-pale' : 'grid-dotted');
        gridLayer.innerHTML = parts.join('');
    };
    const overlaps = document.createElementNS(SVG, 'svg');
    overlaps.setAttribute('class', 'canvas-overlaps');
    overlaps.setAttribute('aria-hidden', 'true');
    const paintOverlaps = (): void => {
        // A hidden shape (Show when, or an effect) lies over nothing that needs telling.
        // A shape inside another lies there by being put in, not over it by chance.
        const pairs = overlapPairs(shownCards().filter((card) => driven.drives.get(card.id)?.shown ?? isShown(card, extraValues.get(card.id))))
            .filter(([back, front]) => !ancestorsOf(front, sheet().children).includes(back) && !ancestorsOf(back, sheet().children).includes(front));
        const stacked = new Set(pairs.flatMap(([back, front]) => [back.id, front.id]));
        for (const element of surface.querySelectorAll<HTMLElement>('.card')) {
            element.classList.toggle('is-stacked', stacked.has(element.dataset.card ?? ''));
        }
        const { width, height } = page();
        overlaps.setAttribute('width', String(width));
        overlaps.setAttribute('height', String(height));
        const parts: SVGElement[] = [];
        // A shape's outline where it lies on the canvas.
        const outlineOf = (card: Card): SVGElement => {
            const { x, y, width: w, height: h } = cardRect(card);
            if (card.path) {
                const drawnPath = document.createElementNS(SVG, 'path');
                drawnPath.setAttribute('d', ringsPath(shapeRings(card), w, h));
                drawnPath.setAttribute('transform', `translate(${x} ${y})`);
                drawnPath.setAttribute('fill-rule', 'evenodd');
                drawnPath.setAttribute('clip-rule', 'evenodd');
                return drawnPath;
            }
            const shape = document.createElementNS(SVG, card.corners === ELLIPSE ? 'ellipse' : 'polygon');
            if (card.corners === ELLIPSE) {
                for (const [name, value] of [['cx', x + w / 2], ['cy', y + h / 2], ['rx', w / 2], ['ry', h / 2]] as const) shape.setAttribute(name, String(value));
            } else {
                shape.setAttribute('points', shapeCorners(card).map(([px, py]) => `${x + px * w},${y + py * h}`).join(' '));
            }
            return shape;
        };
        pairs.forEach(([back, front], index) => {
            // Only where the front one's own outline covers it.
            const clip = document.createElementNS(SVG, 'clipPath');
            clip.id = `overlap-${index}`;
            clip.append(outlineOf(front));
            const outline = outlineOf(back);
            outline.setAttribute('clip-path', `url(#overlap-${index})`);
            parts.push(clip, outline);
        });
        overlaps.replaceChildren(...parts);
    };

    /**
     * The chosen shape's connections on its sheet, as arcs passing beside
     * the shapes between (linkCurve), each pointing the
     * way its value goes: from a shape it depends on, amber, into it, and
     * from it into a shape that depends on it, green; dashed where an effect
     * is the link. Painted over the shapes, on screen only (paintKashin).
     */
    const links = document.createElementNS(SVG, 'svg');
    links.setAttribute('class', 'canvas-links');
    links.setAttribute('aria-hidden', 'true');
    let linkRuns: { readonly from: string; readonly to: string; readonly mark: string }[] = [];
    const paintLinks = (standIns?: ReadonlyMap<string, Card>): void => {
        const { width, height } = page();
        links.setAttribute('width', String(width));
        links.setAttribute('height', String(height));
        const find = (id: string): Card | undefined => standIns?.get(id) ?? sheet().children.find((card) => card.id === id);
        const parts: SVGElement[] = [];
        for (const run of linkRuns) {
            const [from, to] = [find(run.from), find(run.to)];
            if (!from || !to) continue;
            const points = linkCurve(from, to);
            const last = points.length - 1;
            const curve = document.createElementNS(SVG, 'polyline');
            curve.setAttribute('class', `link-curve ${run.mark}`);
            curve.setAttribute('points', points.map(([x, y]) => `${x},${y}`).join(' '));
            const head = document.createElementNS(SVG, 'polygon');
            head.setAttribute('class', `link-head ${run.mark}`);
            head.setAttribute('points', arrowHead(points[last - 1]!, points[last]!, 1.5).map(([x, y]) => `${x},${y}`).join(' '));
            parts.push(curve, head);
        }
        links.replaceChildren(...parts);
    };

    let languageShown: string | null = null;
    /** Tells the app when the shown sheet's language is another than last told. */
    const noteLanguage = (): void => {
        // The language of what is written now: the selected shape's, else the shown sheet's.
        const now = guest().name;
        if (now === languageShown) return;
        languageShown = now;
        callbacks.onLanguageShown?.(now);
    };
    const openedFrame = el('div', 'canvas-opened');
    openedFrame.setAttribute('aria-hidden', 'true');
    /** Opens `card` to fill the canvas, or the sheet itself for null. */
    const openAt = (card: Card | null): void => {
        editor?.blur();
        opened = card;
        selection = null;
        picked = new Set();
        toast(card ? `${card.name} is open: what you make or paste goes into it. Escape goes back to ${homeOf(card).name}.` : '');
        draw();
        if (card) openedFrame.scrollIntoView({ block: 'center', inline: 'center' });
        else scroller.scrollTo({ left: 0, top: 0 });
    };
    /** Goes back to what the opened shape lies on. */
    const openUp = (): void => {
        const at = openShape();
        if (at) openAt(parentOf(at, sheet().children) ?? null);
    };
    /** Where an opened shape lies, from its sheet down: `home › form`. */
    const openedPath = (at: Card): string => [sheet(), ...ancestorsOf(at, sheet().children).reverse(), at].map((each) => each.name).join(' › ');
    /**
     * The shown page's name, outside its top-left corner, as a shape's name
     * stands outside its own, shown and hidden with them by Show names: the
     * sheet's name, or where an opened shape lies. Kept the same size
     * however much an opened shape is enlarged.
     */
    const pageTag = el('span', 'card-name-tag page-name-tag');
    pageTag.setAttribute('aria-hidden', 'true');
    /** The shapes lying on what the opened shape lies on, back to front. */
    const openedSiblings = (at: Card): Card[] => sheet().children.filter((card) => !card.line && card.parent === at.parent);
    let toolsDue = 0;
    const draw = (): void => {
        // The panel's back follows what the menus would offer, once a frame.
        if (callbacks.onToolsChanged && toolsDue === 0) {
            toolsDue = requestAnimationFrame(() => {
                toolsDue = 0;
                callbacks.onToolsChanged?.();
            });
        }
        noteLanguage();
        // The formula bar works on shapes, so it has no work, and is not
        // shown, while a sheet's back is; the back fits the canvas left.
        root.classList.toggle('shows-back', flipped);
        sizeSurface();
        paintTurns();
        if (flipped) {
            paintKashin(undefined);
            paintErrorDetail(undefined);
            surface.replaceChildren(sheetBack());
            return;
        }
        surface.classList.remove('is-back');
        // With a thousand shapes, building every one again on each click
        // would be felt: a shape drawn as it is now is kept, put in place.
        const fresh = new Set<string>();
        const kept = new Map<string, Drawn>();
        const elements: Element[] = shownCards().map((card) => {
            const key = drawnKey(card);
            const was = drawn.get(card.id);
            if (was && was.key === key && was.element.isConnected && !TRANSIENT.some((name) => was.element.classList.contains(name))) {
                placeElement(was.element, cardRect(card));
                kept.set(card.id, was);
                return was.element;
            }
            const element = cardElement(card);
            kept.set(card.id, { element, key });
            fresh.add(card.id);
            return element;
        });
        drawn = kept;
        // An opened shape is the page: the canvas covers the rest of the sheet, round it.
        const at = openShape();
        pageTag.textContent = at ? openedPath(at) : sheet().name;
        if (at) {
            placeElement(openedFrame, cardRect(at));
            openedFrame.replaceChildren(pageTag);
            elements.unshift(openedFrame);
        } else {
            elements.unshift(pageTag);
        }
        if (showGrid && !at) {
            paintGrid();
            elements.unshift(gridLayer);
        }
        // Only what changed is taken out or put in: anything else on the
        // surface goes, and each shape stands in the sheet's order, the
        // later in front; over them all, the outlines of shapes lain over.
        elements.push(overlaps, links);
        const wanted = new Set<Element>(elements);
        for (const child of [...surface.children]) {
            if (!wanted.has(child)) child.remove();
        }
        elements.forEach((element, index) => {
            const there = surface.children[index];
            if (there !== element) surface.insertBefore(element, there ?? null);
        });
        paintOverlaps();
        for (const id of unpainted) fresh.add(id);
        paintValues(fresh);
        paintListening();
    };

    // ── Styling the chosen shapes ────────────────────────────────────────────
    // A drawing program's style tools, kept in the shape's right-click menu:
    // each item shows what the chosen shapes have and opens its choices
    // beside it, applied to every chosen shape at once.
    /** The shape whose style the menu shows: the selected one, or the first chosen. */
    const styledCard = (): Card | undefined => chosenCards()[0];

    /** Gives the chosen shapes the style part `key` as `value`. */
    const restyle = <K extends keyof CardStyle>(key: K, value: CardStyle[K]): void => {
        if (!styleCards(chosenCards(), key, value)) return;
        draw();
        onChanged();
    };

    /** Sets the value within each chosen shape: across, down, or both. */
    const setTextAlign = (across: AlignAcross | undefined, down: AlignDown | undefined): void => {
        let moved = false;
        for (const card of chosenCards()) {
            const align = { across: across ?? card.align.across, down: down ?? card.align.down };
            if (align.across === card.align.across && align.down === card.align.down) continue;
            card.align = align;
            moved = true;
        }
        if (!moved) return;
        draw();
        onChanged();
    };

    type Choice = { readonly content: Node | string; readonly title: string; readonly chosen: boolean; readonly run: () => void };

    /**
     * A dialog of choices for a menu item to open beside it, each drawn as
     * what it gives, the one the chosen shapes have marked; a choice closes
     * the menu.
     */
    const choiceDialog = (
        label: string,
        className: string,
        // `null` keeps a place empty, so the palette's columns line up.
        choices: readonly (Choice | null)[],
        extra?: (close: () => void) => HTMLElement
    ): SideMenu => (close) => {
        const dialog = el('div', `canvas-choices ${className}`);
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-label', label);
        for (const choice of choices) {
            if (!choice) {
                dialog.append(el('span'));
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
                scroller.focus({ preventScroll: true });
            });
            dialog.append(button);
        }
        if (extra) dialog.append(extra(close));
        return dialog;
    };

    const chip = (color: string): HTMLElement => {
        const shown = el('span', `canvas-chip${color === 'none' ? ' is-none' : ''}`);
        if (color !== 'none') shown.style.background = cssColor(color);
        return shown;
    };

    /** The palette: none, white and black, then grey and the four hues in four densities each, and any colour besides. */
    const paletteChoices = (label: string, key: 'fill' | 'line' | 'textColor'): SideMenu => {
        const current = styledCard()?.style[key];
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
        return choiceDialog(label, 'is-palette', choices, (close) => {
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

    /** A line `width` pixels wide drawn as `style`, `length` long, for a menu item or a choice. */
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

    const LINE_STYLE_NAMES: Record<LineStyle, string> = { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted', 'dash-dot': 'Dash-dot' };
    const ACROSS_NAMES: Record<AlignAcross, string> = { left: 'left', center: 'centre', right: 'right' };
    const DOWN_NAMES: Record<AlignDown, string> = { top: 'top', middle: 'middle', bottom: 'bottom' };

    /** Where the value is set within the shape: nine places, three across by three down. */
    const textPlaceChoices = (): SideMenu => {
        const align = styledCard()?.align;
        const choices: Choice[] = [];
        for (const down of ['top', 'middle', 'bottom'] as const) {
            for (const across of ['left', 'center', 'right'] as const) {
                const spot = el('span', `canvas-place-spot align-${across} align-${down}`);
                spot.append(el('span', 'canvas-place-dot'));
                const title = down === 'middle' && across === 'center' ? 'Centre' : `${DOWN_NAMES[down][0]!.toUpperCase()}${DOWN_NAMES[down].slice(1)} ${ACROSS_NAMES[across]}`;
                choices.push({ content: spot, title, chosen: align?.across === across && align.down === down, run: () => setTextAlign(across, down) });
            }
        }
        return choiceDialog('Text position', 'is-places', choices);
    };

    /** A menu item's icon, drawn as the tools' are. */
    const menuIcon = (paths: string): SVGSVGElement => {
        const svg = document.createElementNS(SVG, 'svg');
        for (const [name, value] of [['width', '16'], ['height', '16'], ['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '1.8'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']] as const) {
            svg.setAttribute(name, value);
        }
        svg.innerHTML = paths;
        return svg;
    };

    /** A small picture of the outline of `corners` corners, for the menus that offer it. */
    const outlineIcon = (corners: number): SVGSVGElement => {
        const [width, height] = corners === 4 ? [18, 8] : corners === 2 ? [10, 18] : [16, 16];
        const [left, top] = [(24 - width) / 2, (24 - height) / 2];
        const shape = corners === ELLIPSE
            ? `<ellipse cx="12" cy="12" rx="${width / 2}" ry="${height / 2}"/>`
            : `<polygon points="${outlineCorners(corners).map(([x, y]) => `${left + x * width},${top + y * height}`).join(' ')}"/>`;
        return menuIcon(shape);
    };

    /** The style items of the shape menu, each showing what the chosen shapes have. */
    const styleEntries = (): MenuEntry[] => {
        const style = styledCard()?.style ?? DEFAULT_STYLE;
        const align = styledCard()?.align;
        const text = (value: string, className = ''): HTMLElement => el('span', className, value);
        return [
            { label: 'Fill', icon: menuIcon(ICONS.fill), detail: chip(style.fill), side: paletteChoices('Fill colour', 'fill') },
            { label: 'Line colour', icon: menuIcon(ICONS.line), detail: chip(style.line), side: paletteChoices('Line colour', 'line') },
            {
                label: 'Line width', icon: menuIcon(ICONS.lineWidth), detail: text(style.lineWidth === 0 ? 'None' : `${style.lineWidth} px`),
                side: choiceDialog('Line width', 'is-list', LINE_WIDTHS.map((width) => {
                    const row = el('span', 'canvas-choice-row');
                    row.append(linePreview(width, 'solid', 48), el('span', undefined, width === 0 ? 'None' : `${width} px`));
                    return { content: row, title: width === 0 ? 'No line' : `${width} px`, chosen: style.lineWidth === width, run: () => restyle('lineWidth', width) };
                }))
            },
            {
                label: 'Line style', icon: menuIcon(ICONS.lineStyle), detail: linePreview(Math.max(1, style.lineWidth), style.lineStyle, 28),
                side: choiceDialog('Line style', 'is-list', LINE_STYLES.map((dash) => {
                    const row = el('span', 'canvas-choice-row');
                    row.append(linePreview(Math.max(1, style.lineWidth), dash, 48), el('span', undefined, LINE_STYLE_NAMES[dash]));
                    return { content: row, title: LINE_STYLE_NAMES[dash], chosen: style.lineStyle === dash, run: () => restyle('lineStyle', dash) };
                }))
            },
            'separator',
            { label: 'Text colour', icon: menuIcon(ICONS.textColor), detail: chip(style.textColor), side: paletteChoices('Text colour', 'textColor') },
            {
                label: 'Text size', icon: menuIcon(ICONS.textSize), detail: text(TEXT_SIZE_NAMES[style.textSize]),
                side: choiceDialog('Text size', 'is-list', TEXT_SIZES.map((size) => {
                    const row = el('span', 'canvas-choice-row');
                    const sample = el('span', 'canvas-size-sample', 'A');
                    sample.style.fontSize = `${Math.min(TEXT_SIZE_PX[size], 34)}px`;
                    row.append(sample, el('span', undefined, `${TEXT_SIZE_NAMES[size]} · ${TEXT_SIZE_PX[size]} px`));
                    return { content: row, title: TEXT_SIZE_NAMES[size], chosen: style.textSize === size, run: () => restyle('textSize', size) };
                }))
            },
            {
                label: 'Font', icon: text('Aa', `menu-font-icon font-${style.font}`), detail: text(FONT_NAMES[style.font]),
                side: choiceDialog('Font', 'is-list', FONTS.map((font) => {
                    const row = el('span', `canvas-choice-row font-${font}`, `${FONT_NAMES[font]} · 120 あじさい`);
                    return { content: row, title: FONT_NAMES[font], chosen: style.font === font, run: () => restyle('font', font) };
                }))
            },
            {
                label: 'Decimal places', icon: text('.00', 'menu-font-icon'), detail: text(placesName(style.places)),
                side: choiceDialog('Decimal places', 'is-list', [null, ...DECIMAL_PLACES].map((places) => {
                    const row = el('span', 'canvas-choice-row', `${placesName(places)} · ${places === null ? '1/3 → ≈0.3333333333' : `1/3 → ${showFixed(1n, 3n, places)}`}`);
                    return { content: row, title: placesName(places), chosen: style.places === places, run: () => restyle('places', places) };
                }))
            },
            {
                label: 'Digit grouping', icon: text('#,#', 'menu-font-icon'), detail: text(style.grouping ? 'On' : 'Off'),
                side: choiceDialog('Digit grouping', 'is-list', [false, true].map((grouping) => {
                    const row = el('span', 'canvas-choice-row', `${grouping ? 'On' : 'Off'} · 1234567.5 → ${grouping ? groupDigits('1234567.5') : '1234567.5'}`);
                    return { content: row, title: grouping ? 'On' : 'Off', chosen: style.grouping === grouping, run: () => restyle('grouping', grouping) };
                }))
            },
            {
                label: 'Text position', icon: menuIcon(ICONS[align?.across ?? 'center']),
                detail: text(align ? (align.across === 'center' && align.down === 'middle' ? 'Centre' : `${DOWN_NAMES[align.down]} ${ACROSS_NAMES[align.across]}`) : ''),
                side: textPlaceChoices()
            }
        ];
    };

    /**
     * Renames the selected shape to what the name box holds. A name it
     * cannot take is refused with the rule it breaks; on Enter the typed
     * name stays, selected, to be mended (`keep`), else the box shows the
     * shape's name again.
     */
    const commitName = (keep = false): void => {
        const card = selection ? selectedCard() : undefined;
        if (!card) return;
        const name = nameBox.value.trim();
        if (name === card.name) return;
        const problem = nameProblem(sheets, card, name, rules, reservedBy(name, sheetOf(card)) ?? reservedBy(name, cardScope(card)) ?? guest().name);
        if (problem !== null || !renameCard(sheets, card, name, rules)) {
            toast(`${problem ?? `'${name}' cannot be a name`}. ${card.name} keeps its name.`);
            if (keep) nameBox.select();
            else nameBox.value = card.name;
            return;
        }
        toast('');
        draw();
        changed();
    };

    selectOnEntry(nameBox);
    nameBox.addEventListener('change', () => commitName());
    nameBox.addEventListener('keydown', (event) => {
        if (composing(event)) return;
        if (event.key === 'Enter') {
            event.preventDefault();
            const before = selectedCard()?.name;
            commitName(true);
            // Refused, the typed name stays where it can be mended.
            if (selectedCard()?.name === before && nameBox.value.trim() !== before) return;
            scroller.focus({ preventScroll: true });
        } else if (event.key === 'Escape') {
            event.preventDefault();
            nameBox.value = selectedCard()?.name ?? '';
            scroller.focus({ preventScroll: true });
        }
    });
    /** Rounds the chosen shapes' corners by `radius` squares, or makes them sharp again (0). */
    const roundCorners = (radius: number): void => {
        let changedAny = false;
        for (const card of chosenCards()) {
            if (!canRound(card) || (card.rounded ?? 0) === radius) continue;
            if (radius > 0) card.rounded = radius;
            else delete card.rounded;
            changedAny = true;
        }
        if (!changedAny) return;
        draw();
        onChanged();
    };
    /** Gives the chosen shapes the outline of `corners` corners (0, an ellipse). */
    const reshape = (corners: number): void => {
        let changedAny = false;
        for (const card of chosenCards()) if (setCorners(card, corners)) changedAny = true;
        if (!changedAny) return;
        draw();
        onChanged();
    };
    const deleteCard = (cut = false): void => {
        const chosen = chosenCards();
        // A shape goes with every shape inside it.
        const gone = withDescendants(chosen, sheet().children);
        if (gone.length === 0) return;
        sheet().children = sheet().children.filter((other) => !gone.includes(other));
        const shapes = gone.filter((card) => !card.line);
        for (const card of shapes) deleted.set(card.name.toUpperCase(), 'shape');
        selection = null;
        picked = new Set();
        const names = shapes.map((card) => card.name).join(', ');
        // A line on a deleted shape goes with it (onChanged drops it).
        if (cut) {
            toast(`Cut ${names}. Paste (Ctrl+V) lays ${shapes.length === 1 ? 'it' : 'them'} on any sheet; till then, a formula that read ${shapes.length === 1 ? 'it' : 'them'} says so.`);
        } else {
            toast(shapes.length === 0 ? (gone.length === 1 ? 'Deleted the line.' : `Deleted ${gone.length} lines.`)
                : `Deleted ${names}, and any line on ${shapes.length === 1 ? 'it' : 'them'}; a formula that read ${shapes.length === 1 ? 'it' : 'them'} now says so.`);
        }
        draw();
        changed();
    };

    // ── The formula bar ──────────────────────────────────────────────────────
    /** What keeps `card` from showing its value, one reason a line: its formula's error, or each item of its picture or effect that cannot be drawn or driven. */
    const errorLines = (card: Card): string[] => {
        if (card.line) return [];
        const picture = card.cell?.kind === 'board' ? extraValues.get(card.id)?.get(PICTURE_EXTRA) : undefined;
        const result = card.cell?.kind === 'board' ? picture : values.get(card.id);
        const lines: string[] = [];
        if (result?.error !== undefined) lines.push(result.error);
        else if (picture?.value) {
            // A drawing's items, or a board's squares, that cannot be read whole (S-08, S-09).
            const problems = card.cell?.drawing ? readDrawing(picture.value, (value) => showValue(value))?.problems : boardGrid(picture.value, (value) => showValue(value))?.problems;
            lines.push(...(problems ?? []));
        }
        lines.push(...(driven.problems.get(card.id) ?? []));
        const failed = stuck.get(card.id);
        if (failed !== undefined) lines.push(`Next value: ${failed}`);
        lines.push(...ownErrors(card));
        const check = extraValues.get(card.id)?.get(CHECK_EXTRA);
        if (card.check && check?.error !== undefined) lines.push(`Validation: ${check.error}`);
        return lines;
    };
    const paintErrorDetail = (card: Card | undefined): void => {
        const lines = card && !flipped ? errorLines(card) : [];
        const text = lines.join('\n');
        errorDetail.hidden = lines.length === 0;
        if (lines.length === 0) {
            formula.removeAttribute('aria-describedby');
            if (errorDetail.childElementCount > 0) errorDetail.replaceChildren();
            // Forget the text too, or the same reason next time is taken as already written (M-02).
            delete errorDetail.dataset.text;
            return;
        }
        formula.setAttribute('aria-describedby', errorDetail.id);
        // Written again only when it changes, so text being selected there stays selected.
        if (errorDetail.dataset.text === text) return;
        errorDetail.dataset.text = text;
        errorDetail.replaceChildren(...lines.map((line) => errorLine(line, card!)));
    };
    /**
     * One line of why `card` is in error, each shape or sheet it names
     * (`total`, `Stock.onhand`, `Stock`) a link that goes there (U-06). A
     * name is linked only as written, case and all, so a plain word that
     * happens to match a name ignoring case stays text.
     */
    const errorLine = (line: string, card: Card): HTMLElement => {
        const row = el('div', 'canvas-error-line');
        const home = sheetOf(card);
        const target = (name: string): { go: () => void } | null => {
            const [sheetName, shapeName] = name.includes('.') ? name.split('.', 2) as [string, string] : [null, name];
            const where = sheetName === null ? home : sheets.find((each) => each.name === sheetName);
            const shape = where?.children.find((each) => !each.line && each.name === shapeName && each !== card);
            if (shape) return { go: () => goTo(shape) };
            const named = sheetName === null ? sheets.find((each) => each.name === name && each !== home) : undefined;
            return named ? { go: () => showSheetAt(sheets.indexOf(named)) } : null;
        };
        let from = 0;
        for (const match of line.matchAll(/[A-Za-z_][\w-]*(?:\.[A-Za-z_][\w-]*)?/gu)) {
            const found = target(match[0]);
            if (!found) continue;
            row.append(line.slice(from, match.index));
            const link = el('button', 'canvas-error-link', match[0]);
            link.type = 'button';
            link.title = `Go to ${match[0]}`;
            link.addEventListener('click', found.go);
            row.append(link);
            from = match.index + match[0].length;
        }
        row.append(line.slice(from));
        return row;
    };
    const paintFormulaBar = (): void => {
        const card = selection ? selectedCard() : undefined;
        paintErrorDetail(card);
        // A phone shows the formula bar only while there is a card to edit.
        root.classList.toggle('has-selection', Boolean(card));
        if (!card) {
            if (document.activeElement !== nameBox) nameBox.value = '';
            nameBox.disabled = true;
            if (document.activeElement !== formula) formula.value = '';
            formula.disabled = true;
            fx.textContent = 'fx';
            formula.placeholder = FORMULA_PLACEHOLDER;
            delete formulaBar.dataset.kind;
            // Nothing chosen: no shape's connections stay shown.
            paintKashin(undefined);
            return;
        }
        if (card.line) {
            // A line has no name and no formula: it only shows how two shapes stand.
            nameBox.value = '';
            nameBox.disabled = true;
            formula.value = '';
            formula.disabled = true;
            fx.textContent = 'fx';
            formula.placeholder = LINE_ONLY;
            delete formulaBar.dataset.kind;
            paintKashin(undefined);
            return;
        }
        nameBox.disabled = false;
        if (document.activeElement !== nameBox) nameBox.value = card.name;
        // A checkbox is set by a click alone; a dropdown's formula is the List of its options.
        const kind = inputKind(card);
        formula.disabled = false;
        formulaBar.dataset.kind = kind;
        fx.textContent = kind === 'dropdown' ? '▾' : kind === 'board' || kind === 'checkered' ? '▦' : kind === 'drawing' ? '✎' : kind === 'table' ? '▤' : kind === 'checkbox' || kind === 'button' || kind === 'text' ? 'Aa'
            : kind === 'clock' ? '⏱' : kind === 'keys' ? '⌨' : kind === 'serial' ? '⇄' : kind === 'slider' || kind === 'knob' ? '↔' : kind === 'pad' ? '✛' : 'fx';
        const list = (...items: string[]): string => notation().list(items);
        formula.placeholder = kind === 'dropdown'
            ? `The options, as a List: ${list(notation().quote('tea'), notation().quote('coffee'))}, or a shape holding one`
            : kind === 'button'
                // A button with no label of its own shows its name, here a faint example, never text typed after (K-06).
                ? card.name
            : kind === 'checkbox'
                ? `The ${kind}'s label, as words (it is not worked out)`
            : kind === 'text'
                ? 'Characters, kept as typed: never a formula, a date or JSON'
            : kind === 'board' || kind === 'checkered'
                ? `The picture, as a List of rows: ${list(list('1', '0'), list('0', '2'))}`
            : kind === 'drawing'
                ? 'What it draws: a List of rect, oval, path and text items, with fill, line, width and size'
            : kind === 'table'
                ? 'Type into its squares, or write a formula here to show its value as a table'
                : kind === 'state'
                    ? 'The start value; the shape menu\'s Next value says how it moves on'
                : kind === 'clock'
                    ? `How many times a second it ticks (${DEFAULT_RATE} when empty)`
                : kind === 'slider' || kind === 'knob'
                    ? `The range, as a List: ${list('0', '100')}, or ${list('0', '1', '0.01')} with a step (0 to 100 by 1 when empty)`
                : kind === 'pad'
                    ? `The range, both ways: ${list('0', '1', '0.01')}, or across and up: ${list(list('20', '8000', '10'), list('0', '1', '0.01'))} (0 to 100 by 1 when empty)`
                : kind === 'keys'
                    ? `The keys it takes, as a List: ${list(notation().quote('ArrowLeft'), notation().quote('KeyZ'))} (the arrows and Space when empty)`
                : kind === 'serial'
                    ? `How fast its port talks, in bits a second: 115200 (${DEFAULT_BAUD} when empty)`
                    : FORMULA_PLACEHOLDER;
        if (document.activeElement !== formula) {
            formula.value = card.cell?.text ?? '';
        }
        paintKashin(card);
    };

    // ── 仮身: a shape's connections ──────────────────────────────────────────
    const connections = (): Map<string, Connections> => {
        linked ??= connectionsOf(sheets, (text, of) => {
            const read = guestOf(of).read(text);
            return isGuestError(read) ? null : read.names;
        });
        return linked;
    };
    /** A shape's value now, short, as its 仮身 shows it. */
    const kashinValue = (card: Card): string => {
        const result = values.get(card.id);
        if (result?.error !== undefined) return '!';
        if (!result?.value) return '';
        const text = showValue(result.value);
        return text.length > 14 ? `${text.slice(0, 13)}…` : text;
    };
    /** Whether the keyboard is a Mac's, whose ⌘ stands where Ctrl does elsewhere. */
    const MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/u.test(navigator.platform || navigator.userAgent);
    /** A closed 仮身 for `card`, named as `reader` writes it, that goes to it when pressed (in the formula bar, when Ctrl- or ⌘-clicked). */
    const kashinChip = (card: Card, reader: Sheet, label?: string, parts?: string, inBar?: { at: number }): HTMLButtonElement => {
        const home = sheetOf(card);
        const name = label ?? (home === reader ? card.name : `${home.name}.${card.name}`);
        const chip = el('button', 'kashin');
        chip.type = 'button';
        chip.append(el('span', 'kashin-name', name));
        const value = kashinValue(card);
        if (parts) chip.append(el('span', 'kashin-parts', parts));
        // In the formula bar the name alone, so the formula reads as written; its value is in the tooltip.
        if (value !== '' && !inBar) chip.append(el('span', 'kashin-value', value));
        const now = value === '' ? '' : ` (now ${value})`;
        chip.title = inBar
            ? `${home.name}.${card.name}${now}: ${MAC ? '⌘' : 'Ctrl'}+click goes to it`
            : `Go to ${home.name}.${card.name}${parts ? `: ${parts}` : ''}${now}`;
        chip.addEventListener('pointerdown', (event) => event.preventDefault());
        chip.addEventListener('click', (event) => {
            event.stopPropagation();
            // In the formula bar a click writes there, at the name, as a
            // click anywhere else in the bar does; Ctrl+click (⌘ on a Mac)
            // goes to the shape it names (S-12).
            if (inBar && !(event.ctrlKey || event.metaKey)) {
                formula.focus();
                formula.setSelectionRange(inBar.at, inBar.at);
                return;
            }
            goTo(card);
        });
        return chip;
    };
    /** Shows `card`, on whatever sheet it stands, chosen and in sight. */
    const goTo = (card: Card): void => {
        const index = sheets.indexOf(sheetOf(card));
        if (index >= 0 && index !== active) showSheetAt(index);
        select({ cardId: card.id });
        surface.querySelector(`.card[data-card="${CSS.escape(card.id)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        scroller.focus({ preventScroll: true });
    };
    /** The kinds of connection a shape may have with the chosen one, each drawn as a curve between them. */
    const LINK_KINDS = [
        ['reads', 'is-read', 'read by it'], ['readBy', 'is-reader', 'reads it'],
        ['drives', 'is-driven', 'driven by it'], ['drivenBy', 'is-driver', 'drives it']
    ] as const;
    /**
     * The chosen shape's connections, shown on the page itself: the shapes
     * not connected with it blur, and a curve runs from each shape it
     * depends on (reads, or is driven by) into it, amber, as the Ajisai
     * editor frames a word another word calls, and from it into each that
     * depends on it (reads it, or is driven by it), green (paintLinks); one on another sheet marks the
     * sheet's button, naming it. And its formula's names as 仮身 in the bar
     * while it is not written in.
     */
    const paintKashin = (card: Card | undefined): void => {
        // The selection moved: the editor's button follows the selected shape's language.
        noteLanguage();
        const reader = sheet();
        // Only one shape chosen alone shows its connections: several chosen
        // together are being copied, moved or sized, and nothing blurs then.
        // In the ops mode nothing blurs: the shapes are being used, not traced (U-03).
        const own = card && !flipped && picked.size === 0 && !using ? connections().get(card.id) : undefined;
        surface.querySelectorAll('.card.is-linked').forEach((each) => each.classList.remove('is-linked'));
        const elsewhere: string[] = [];
        const runs: typeof linkRuns = [];
        for (const [key, mark, how] of LINK_KINDS) {
            for (const id of own?.[key] ?? []) {
                const other = anyCard(id);
                if (!other || !card) continue;
                if (sheetOf(other) === reader) {
                    surface.querySelector(`.card[data-card="${CSS.escape(id)}"]`)?.classList.add('is-linked');
                    // A value goes from what is read, or what drives, to the other.
                    const into = key === 'reads' || key === 'drivenBy';
                    runs.push({ from: into ? id : card.id, to: into ? card.id : id, mark });
                } else {
                    elsewhere.push(`${sheetOf(other).name}.${other.name} (${how})`);
                }
            }
        }
        // Those not connected with it blur, so it and its connections stand out.
        if (card && runs.length > 0) surface.querySelector(`.card[data-card="${CSS.escape(card.id)}"]`)?.classList.add('is-linked');
        surface.classList.toggle('has-links', runs.length > 0);
        linkRuns = runs;
        paintLinks();
        sheetPlace.classList.toggle('has-links-elsewhere', elsewhere.length > 0);
        const base = sheetPlace.dataset.baseTitle ?? sheetPlace.title;
        sheetPlace.title = elsewhere.length > 0 ? `${base}\nConnected on other sheets: ${elsewhere.join(', ')}` : base;
        // The formula bar: names as 仮身, only at rest.
        formulaKashin.replaceChildren();
        const text = card && card.cell && card.cell.kind !== 'text' && card.cell.kind !== 'string' && card.cell.kind !== 'checkbox' && card.cell.kind !== 'button' ? card.cell.text : '';
        const read = text && card && document.activeElement !== formula && !text.includes('\n') ? guestOf(cardScope(card)).read(text) : null;
        const names = read && !isGuestError(read) ? read.names : [];
        const home = card ? sheetOf(card) : reader;
        // A name the formula binds is its own; one a shape here also has is marked, so the shape is not taken to be read (V-01).
        const shadowing = read && !isGuestError(read) ? (read.bound ?? []).filter((name) => home.children.some((each) => each.name.toUpperCase() === name.toUpperCase())) : [];
        const parts = names.length + shadowing.length > 0 ? formulaParts(text, [...names, ...shadowing]) : [];
        const isOwn = (name: string): boolean => shadowing.some((each) => each.toUpperCase() === name.toUpperCase());
        const target = (name: string): Card | undefined => {
            const dot = name.lastIndexOf('.');
            const where = dot > 0 ? sheets.find((each) => each.name.toUpperCase() === name.slice(0, dot).toUpperCase()) : home;
            const own = (dot > 0 ? name.slice(dot + 1) : name).toUpperCase();
            return where?.children.find((each) => each.name.toUpperCase() === own);
        };
        const chips = parts.some((part) => 'name' in part && (isOwn(part.name) || target(part.name)));
        formulaHolder.classList.toggle('shows-kashin', chips);
        if (!chips) return;
        let at = 0;
        for (const part of parts) {
            const own = 'name' in part && isOwn(part.name);
            const other = 'name' in part && !own ? target(part.name) : undefined;
            const written = 'text' in part ? part.text : part.written;
            if (own) {
                const mark = el('span', 'kashin-text is-bound', written);
                mark.title = `${written} is this formula's own name (it binds it), so the shape ${written} is not read here`;
                formulaKashin.append(mark);
            } else if (other && 'name' in part) formulaKashin.append(kashinChip(other, home, part.written, undefined, { at: at + written.length }));
            else formulaKashin.append(el('span', 'kashin-text', written));
            at += written.length;
        }
    };
    /**
     * The names offered while `card`'s formula is typed: the other shapes
     * of its sheet by name, every other sheet's shapes through their sheet
     * (`Sheet2.price`), then its language's words. None for words that are
     * not a formula (a Text shape, a label).
     */
    const formulaNames = (card: Card | undefined, context?: NameContext): readonly string[] => {
        if (!card || card.line || !takesNames(card)) return [];
        const home = sheetOf(card);
        // Inside quotes a name is a key, not a word: a table read just before offers its columns, and nothing else is offered (U-11).
        if (context?.quoted) {
            const last = context.before.trim().split(/\s+/u).at(-1) ?? '';
            const [sheetName, shapeName] = last.includes('.') ? last.split('.', 2) as [string, string] : [home.name, last];
            const read = sheetNamed(sheetName)?.children.find((each) => !each.line && each.name.toUpperCase() === shapeName.toUpperCase());
            const value = read ? values.get(read.id)?.value : undefined;
            return value ? tableViewOf(value)?.names ?? [] : [];
        }
        const byName = (a: string, b: string): number => a.localeCompare(b);
        const own = home.children.filter((each) => each !== card && !each.line).map((each) => each.name).sort(byName);
        const others = sheets.filter((each) => each !== home)
            .flatMap((each) => each.children.filter((shape) => !shape.line).map((shape) => `${each.name}.${shape.name}`)).sort(byName);
        return [...own, ...others, ...(guestOf(cardScope(card)).words?.() ?? [])];
    };
    /** What the selected shape's language says of a word offered, beside it. */
    const describeWord = (card: Card | undefined) => (name: string): string | undefined => (card ? guestOf(cardScope(card)).describe?.(name) : undefined);
    offerSuggestions(formula, (context) => formulaNames(selection ? selectedCard() : undefined, context), (name) => describeWord(selection ? selectedCard() : undefined)(name));
    formula.addEventListener('focus', () => paintKashin(selection ? selectedCard() : undefined));
    formula.addEventListener('blur', () => paintKashin(selection ? selectedCard() : undefined));

    /**
     * Whether an Enter pressed in `field` starts a new line of the formula
     * rather than putting it in: so with Shift (the browser does it) or Alt
     * (as a spreadsheet does, done here).
     */
    const newLine = (event: KeyboardEvent, field: HTMLTextAreaElement): boolean => {
        if (event.shiftKey) return true;
        if (!event.altKey) return false;
        event.preventDefault();
        field.setRangeText('\n', field.selectionStart, field.selectionEnd, 'end');
        field.dispatchEvent(new Event('input'));
        return true;
    };

    /** Puts `text` in `card`: text or a formula, decided now, once (`isPlainText`). */
    /** Gives the state `card` its start formula's value again, a change undone as any is; `then` once it is worked out. */
    const startOver = (card: Card, then?: () => void): void => {
        const cell = card.cell;
        if (cell?.kind !== 'state' || cell.held === undefined) return;
        stuck.delete(card.id);
        card.cell = { kind: 'state', text: cell.text };
        unpainted.add(card.id);
        onChanged(true);
        recompute(then);
    };
    const writeCard = (card: Card, text: string, entered = false): void => {
        if ((card.cell?.text ?? '') === text) {
            // The same start formula put in again with Enter starts a state that has moved over.
            if (entered && card.cell?.kind === 'state' && card.cell.held !== undefined) startOver(card);
            return;
        }
        // A state given a new start starts over, with nothing of its last Next value's error.
        if (card.cell?.kind === 'state') stuck.delete(card.id);
        // A checkbox's or a button's text is its label, words not worked out.
        if (card.cell?.kind === 'checkbox' || card.cell?.kind === 'button' || card.cell?.kind === 'dropdown' || card.cell?.kind === 'board' ||
            card.cell?.kind === 'clock' || card.cell?.kind === 'keys' || card.cell?.kind === 'serial' || isRangeKind(card.cell?.kind) || card.cell?.kind === 'pad') {
            card.cell = { ...card.cell!, text };
            unpainted.add(card.id);
            changed();
            return;
        }
        // A table's text is a formula whose value it shows; its squares stay as typed.
        if (card.cell?.kind === 'table') {
            const before = card.cell;
            card.cell = { ...card.cell, text };
            unpainted.add(card.id);
            changedValue(card, before);
            // A table still the size it was made is widened to its formula's table once, when that first shows (M-08).
            if (text.trim() !== '' && card.rows === DEFAULT_CARD.rows && card.columns === DEFAULT_CARD.columns) fitPending.set(card.id, current);
            else fitPending.delete(card.id);
            return;
        }
        // A Text shape keeps what is typed as its characters, empty or not.
        if (card.cell?.kind === 'string') {
            const before = card.cell;
            card.cell = { kind: 'string', text };
            unpainted.add(card.id);
            changedValue(card, before);
            return;
        }
        // A new start formula starts the state over.
        if (card.cell?.kind === 'state') {
            card.cell = { kind: 'state', text };
            unpainted.add(card.id);
            changed();
            return;
        }
        const before = card.cell;
        setCardText(card, text, isPlainText(text, readableNames(sheets, sheetOf(card)), guestOf(cardScope(card))) ? 'text' : 'formula');
        // Painted even if its value is the one it had: an empty cell shows nothing, a NIL shows NIL.
        unpainted.add(card.id);
        changedValue(card, before);
    };

    /**
     * A change of what `card` holds, from `before`: kept and recorded as
     * any change is, unless the shape's validation refuses a value that
     * breaks it, when the shape is put back as it was, nothing recorded,
     * and a note says why.
     */
    const changedValue = (card: Card, before: Card['cell']): void => {
        if (!card.check?.refuse || card.check.when.trim() === '') {
            changed();
            return;
        }
        recompute(() => {
            const verdict = checkVerdict(card, extraValues.get(card.id));
            if (!verdict?.broken) {
                onChanged();
                return;
            }
            card.cell = before;
            unpainted.add(card.id);
            recompute();
            toast(`${card.name} was left as it was: ${verdict.message}`);
        });
    };

    formula.addEventListener('keydown', (event) => {
        if (composing(event)) return;
        const card = selectedCard();
        if (!card || !selection) return;
        if (event.key === 'Enter' && newLine(event, formula)) return;
        if (event.key === 'Enter') {
            event.preventDefault();
            writeCard(card, formula.value, true);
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
    /**
     * Lays copies of `originals` on the shown sheet, as a drawing program's
     * Duplicate and Paste do: laid out as they are, at the nearest free
     * place on the page to where the originals stand, their formulas as
     * written but for references among them, which name the copies (the
     * originals' formulas written on the sheet `from`), each keeping its
     * name where no shape in the workbook has it (a cut shape pasted back)
     * and else named apart; the copies are then
     * the ones chosen, and one undo takes them all away.
     */
    const placeCopies = (originals: readonly Card[], done: string, from = sheet().name, written = languageOf(sheet())): void => {
        editor?.blur();
        const copies = duplicateCards(sheet().children, originals, makeId, area(), sheet().children, sheetNames(sheets), (name) => rules.reserved(name, sheet()),
            { rules, from, dest: sheet() });
        if (!copies || copies.length === 0) {
            toast(`There is no room on the page for ${originals.length === 1 ? 'a copy' : 'the copies'}.`);
            return;
        }
        // Pasted while a shape is open, the copies go into it.
        const into = openShape();
        if (into) for (const copy of copies) if (!copy.line && copy.parent === undefined) copy.parent = into.id;
        sheet().children.push(...copies);
        if (copies.length === 1) {
            selection = { cardId: copies[0]!.id };
            picked = new Set();
        } else {
            selection = null;
            picked = new Set(copies.map((card) => card.id));
        }
        const shapes = copies.filter((card) => !card.line);
        const lines = copies.length - shapes.length;
        const text = `${done} as ${shapes.map((card) => card.name).join(', ')}${lines === 0 ? '' : lines === 1 ? ', with the line between them' : `, with the ${lines} lines between them`}.`;
        toast(text);
        draw();
        onChanged();
        const read = languageOf(sheet());
        // Shapes written in another language are laid all the same (undo takes them back), and how many then fail is said (M-10).
        recompute(written === read ? undefined : (results) => {
            const failing = shapes.filter((card) => hasFormulaError(card, results, extraValues)).length;
            if (failing === 0) return;
            const one = shapes.length === 1;
            toast(`${text} ${one ? 'It was' : 'They were'} written in ${written} and ${one ? 'is' : 'are'} read as ${read} here: ${one ? 'it has' : `${failing} ${failing === 1 ? 'has' : 'have'}`} a formula in error.`);
        });
        surface.querySelector(`.card[data-card="${copies[0]!.id}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        scroller.focus({ preventScroll: true });
    };
    /** `chosen` with every line of the sheet between two of its shapes: a line goes with its shapes, and only with both. */
    const withLines = (chosen: readonly Card[]): Card[] => {
        // A shape takes every shape inside it along.
        const ids = new Set(withDescendants(chosen.filter((card) => !card.line), sheet().children).map((card) => card.id));
        const joins = (card: Card): boolean => ids.has(card.line?.from ?? '') && ids.has(card.line?.to ?? '');
        return sheet().children.filter((card) => card.line ? joins(card) : ids.has(card.id));
    };
    const LINE_ALONE = 'A line is not copied alone: it only joins two shapes. Choose both shapes, and it is copied with them.';
    /** Duplicates the chosen shapes (Ctrl+D). */
    const duplicate = (): void => {
        const originals = chosenCards();
        if (originals.length === 0) return;
        if (originals.every((card) => card.line)) {
            toast(LINE_ALONE);
            return;
        }
        placeCopies(withLines(originals), 'Duplicated');
    };
    /**
     * What Copy or Cut last took: the shapes (and the lines between them) as
     * they stood then, kept apart from the sheet, so a later change to them,
     * or their deletion, leaves it as it was. Paste lays it on the shown
     * sheet, any sheet of the workbook, as often as asked.
     */
    let clipboard: Card[] = [];
    /** What Copy put on the system clipboard as text, by which Paste knows its own copy. */
    let clipboardText = '';
    /** The sheet the clipboard's shapes were copied from, whose names their formulas were written with. */
    let clipboardSheet = '';
    /** The language that sheet's formulas were written in when they were copied. */
    let clipboardLanguage = '';
    /** Copies the chosen shapes; false when there is nothing to copy. */
    const copyChosen = (): boolean => {
        const chosen = chosenCards();
        if (chosen.length === 0) return false;
        if (chosen.every((card) => card.line)) {
            toast(LINE_ALONE);
            return false;
        }
        clipboard = structuredClone(withLines(chosen));
        clipboardSheet = sheet().name;
        clipboardLanguage = languageOf(sheet());
        const shapes = clipboard.filter((card) => !card.line);
        // Other programs get what the shapes say: each one's text or formula, else its name.
        clipboardText = shapes.map((card) => (card.cell?.text ?? '').trim() || card.name).join('\n');
        return true;
    };
    const copyCards = (): boolean => {
        if (!copyChosen()) return false;
        const shapes = clipboard.filter((card) => !card.line).map((card) => card.name);
        toast(`Copied ${shapes.join(', ')}. Paste (Ctrl+V) lays ${shapes.length === 1 ? 'a copy' : 'copies'} on any sheet.`);
        return true;
    };
    const cutCards = (): boolean => {
        if (!copyChosen()) return false;
        deleteCard(true);
        return true;
    };
    const pasteCards = (): void => {
        if (clipboard.length === 0) return;
        placeCopies(clipboard, 'Pasted', clipboardSheet, clipboardLanguage);
    };

    // ── Selecting and editing cards ──────────────────────────────────────────
    const select = (next: Selection | null): void => {
        // A table let go of forgets its chosen square, so the next Delete on
        // it, chosen again by its edge, deletes it rather than a square.
        if (selection && selection.cardId !== next?.cardId) tableCursors.delete(selection.cardId);
        selection = next;
        picked = new Set();
        draw();
        paintListening();
    };

    /** Chooses `cards` whole, leaving no cell selected. */
    const pick = (cards: readonly Card[]): void => {
        editor?.blur();
        selection = null;
        picked = new Set(cards.map((card) => card.id));
        draw();
        paintListening();
    };

    let editor: HTMLTextAreaElement | null = null;

    /**
     * Puts the moving gradient's animations on `cell` at the formula bar's
     * time, so the shape being written in is always the colour behind the
     * bar's name box rather than starting the cycle afresh.
     */
    const followFormulaBar = (cell: HTMLElement): void => {
        if (typeof CSSAnimation === 'undefined' || typeof cell.getAnimations !== 'function') return;
        const time = new Map<string, CSSNumberish | null>();
        for (const animation of formulaBar.getAnimations()) {
            if (animation instanceof CSSAnimation) time.set(animation.animationName, animation.currentTime);
        }
        for (const animation of cell.getAnimations()) {
            if (!(animation instanceof CSSAnimation)) continue;
            const at = time.get(animation.animationName);
            if (at !== undefined && at !== null) animation.currentTime = at;
        }
    };

    /**
     * Lays the moving gradient on `cell` as the very stretch of it that lies
     * straight above in the formula bar: one water under the whole canvas,
     * the shape a hole dug down to it (箱庭: every hole shows the same
     * floor). The gradient runs left to right only, so the bar's width and
     * left edge, put into the cell's own (unscaled) pixels, are all it needs.
     */
    const showWaterThrough = (cell: HTMLElement): void => {
        const bar = formulaBar.getBoundingClientRect();
        const at = cell.getBoundingClientRect();
        if (bar.width === 0 || at.width === 0 || cell.offsetWidth === 0) return;
        const scale = at.width / cell.offsetWidth;
        const barLeft = bar.left + formulaBar.clientLeft * (bar.width / formulaBar.offsetWidth);
        const barWidth = formulaBar.clientWidth * (bar.width / formulaBar.offsetWidth);
        const cellLeft = at.left + cell.clientLeft * scale;
        cell.style.setProperty('--water-width', `${barWidth / scale}px`);
        cell.style.setProperty('--water-x', `${(barLeft - cellLeft) / scale}px`);
    };

    /** Ticks or unticks a checkbox. */
    const toggle = (card: Card): void => {
        if (card.cell?.kind !== 'checkbox') return;
        const before = card.cell;
        card.cell = { ...card.cell, checked: !card.cell.checked };
        used(card, before);
    };

    /** Opens a dropdown's options under it, its choice marked; choosing one makes it the choice. */
    const openDropdown = (card: Card): void => {
        const element = surface.querySelector<HTMLElement>(`.card[data-card="${CSS.escape(card.id)}"]`);
        if (card.cell?.kind !== 'dropdown' || !element) return;
        const offered = dropdownOptions(extraValues.get(card.id)?.get('options'));
        if ('problem' in offered) {
            toast(offered.problem);
            formula.focus();
            return;
        }
        const choice = card.cell.choice ?? null;
        const box = element.getBoundingClientRect();
        const show = (value: GuestValue): string => showValue(value);
        const entries: MenuEntry[] = offered.options.map((option): MenuEntry => ({
            label: `${show(option)}${choice && sameValue(option, choice) ? ' ✓' : ''}`,
            ...(choice && sameValue(option, choice) ? { current: true } : {}),
            run: () => {
                const cell = card.cell;
                if (cell?.kind !== 'dropdown') return;
                card.cell = { ...cell, choice: plainValue(option) };
                used(card, cell);
            }
        }));
        if (entries.length === 0) entries.push({ label: 'The List of options is empty', disabled: true });
        showPopupMenu({ x: box.left, y: box.bottom + 2 }, card.name, entries, scroller);
    };

    /** Presses a button: its value, the times it has been pressed, goes up by one. */
    const press = (card: Card): void => {
        const cell = card.cell;
        if (cell?.kind !== 'button') return;
        card.cell = { ...cell, presses: (cell.presses ?? 0) + 1 };
        used(card, cell);
    };

    /**
     * Stands a slider or a knob at `notch`, kept within its range, and works
     * the shapes out at once, so what reads it follows a drag; nothing is
     * recorded. Whether it moved.
     */
    const standAt = (card: Card, notch: number): boolean => {
        const cell = card.cell;
        const range = rangeOf(card);
        if (!cell || !isRangeKind(cell.kind) || 'problem' in range) return false;
        const next = clampNotch(range, notch);
        if (next === (cell.notch ?? 0)) return false;
        card.cell = { ...cell, notch: next };
        unpainted.add(card.id);
        recompute();
        return true;
    };

    /** Moves a slider or a knob as a key does, `to` the notch it gives (from the notch it stands at and the range's steps): one use. */
    const stepRange = (card: Card, to: (notch: number, steps: number) => number): void => {
        const before = card.cell;
        const range = rangeOf(card);
        if (!before || !isRangeKind(before.kind) || 'problem' in range) return;
        if (standAt(card, to(clampNotch(range, before.notch ?? 0), range.steps))) used(card, before);
    };

    /**
     * Stands an XY pad at `x` across and `y` up, each kept within its
     * range, pressed or not, and works the shapes out at once, as a
     * slider's drag does; nothing is recorded. Whether it changed.
     */
    const padAt = (card: Card, x: number, y: number, touching: boolean): boolean => {
        const cell = card.cell;
        const range = padRangeOf(card);
        if (cell?.kind !== 'pad' || 'problem' in range) return false;
        const across = clampNotch(range.x, x);
        const up = clampNotch(range.y, y);
        if (across === (cell.notch ?? 0) && up === (cell.notchY ?? 0) && touching === (cell.touching === true)) return false;
        card.cell = { ...cell, notch: across, notchY: up, touching };
        unpainted.add(card.id);
        recompute();
        return true;
    };

    /** Makes the square at `row` and `column` (counted from 1) a board's value, as a click on it does. */
    const pickSquare = (card: Card, row: number, column: number): void => {
        const cell = card.cell;
        if (cell?.kind !== 'board' || !Number.isInteger(row) || !Number.isInteger(column)) return;
        const at = (n: number): GuestValue => ({ t: 'num', n: String(n), d: '1' });
        card.cell = { ...cell, pick: { t: 'list', items: [at(row), at(column)] } };
        used(card, cell);
    };

    /** The point of the drawing `canvas`, `card`'s, that `event` presses, in the drawing's own units (its view, or the box's pixels). */
    const drawingPointAt = (card: Card, canvas: HTMLCanvasElement, event: PointerEvent): GuestValue => {
        const box = canvas.getBoundingClientRect();
        const width = card.columns * SQUARE;
        const height = card.rows * SQUARE;
        const view = canvas.dataset.view ? (JSON.parse(canvas.dataset.view) as [number, number]) : null;
        const x = ((event.clientX - box.left) / (box.width || 1)) * width;
        const y = ((event.clientY - box.top) / (box.height || 1)) * height;
        return drawingPoint(x, y, width, height, view);
    };
    /** Makes `point` a drawing's value, as a click there does. */
    const pickPoint = (card: Card, point: GuestValue): void => {
        const cell = card.cell;
        if (cell?.kind !== 'board' || !cell.drawing) return;
        card.cell = { ...cell, pick: point };
        used(card, cell);
    };

    /** Whether the formula `text`, on `reader`, reads TRIGGER (and no shape there has that name), so every input used on its sheet moves it. */
    const readsTrigger = (text: string, reader: Sheet, scope: Scope = reader): boolean => {
        const read = guestOf(scope).read(text);
        return !isGuestError(read) && namesTrigger(read.names, reader);
    };

    /** The names each formula reads, by its language and text, so a walk through formula shapes at every tick reads each text once. */
    const namesRead = new Map<string, readonly string[] | null>();
    const namesOf = (text: string, of: Scope): readonly string[] | null => {
        const key = `${languageOf(of)}\u0000${text}`;
        if (namesRead.has(key)) return namesRead.get(key)!;
        if (namesRead.size > 4096) namesRead.clear();
        const names = rules.references(text, of);
        namesRead.set(key, names);
        return names;
    };
    /**
     * The shapes `state`'s Next value reaches, by id: those it reads, and
     * through each formula shape among them those that formula reads, and
     * so on (`reachedShapes`); none when it has no Next value.
     */
    const reachOf = (state: Card): Set<string> => {
        if (!state.next) return new Set();
        const reader = sheetOf(state);
        const names = namesOf(state.next, cardScope(state));
        const reach = names ? reachedShapes(names, reader, sheets, namesOf) : new Set<string>();
        // An input it reads only for its value moves it neither by its use nor by its change.
        for (const id of state.still ?? []) reach.delete(id);
        return reach;
    };
    /** Every state of the workbook with a Next value. */
    const allStates = (): Card[] => sheets.flatMap((each) => each.children.filter((card) => card.cell?.kind === 'state' && card.next !== undefined));
    /** Whether `state` moves by change: its Next value reads no input, nor TRIGGER (`movesByChange`). */
    const byChange = (state: Card): boolean => {
        const reader = sheetOf(state);
        const names = state.next ? namesOf(state.next, cardScope(state)) : null;
        return names !== null && movesByChange(names, reader, sheets, state.still);
    };
    /**
     * The states whose Next formula reads `input`, or TRIGGER on its sheet:
     * those its use moves on first; not those that read it only for its
     * value (`still`).
     */
    const movers = (input: Card): Card[] => {
        const inputSheet = sheetOf(input);
        // TRIGGER moves a state on any input of its own sheet.
        return allStates().filter((card) => {
            const reader = sheetOf(card);
            const names = namesOf(card.next!, cardScope(card));
            if (names === null) return false;
            if (reader === inputSheet && namesTrigger(names, reader)) return true;
            return !(card.still ?? []).includes(input.id) && namesReach(names, input, inputSheet, reader);
        });
    };
    /** The ids of the shapes whose results differ between `before` and `after`. */
    const changedBetween = (before: ReadonlyMap<string, ShapeResult>, after: ReadonlyMap<string, ShapeResult>): Set<string> => {
        const changed = new Set<string>();
        for (const [id, now] of after) {
            const was = before.get(id);
            const same = was !== undefined && (was.error !== undefined || now.error !== undefined
                ? was.error === now.error
                : sameValue(was.value, now.value));
            if (!same) changed.add(id);
        }
        return changed;
    };
    /**
     * Moves states on after `input`'s use: first the states that read it
     * (`movers`), worked out from the shapes as they stand after the use, so
     * states that move together read each other's values from before; then,
     * wave by wave, every state that moves by change (`byChange`) and has
     * not moved yet, whose Next formula reaches a shape that changed in the
     * wave before (the use itself counting as the first), worked out from
     * the values that wave left. Each state moves once at most, so it ends
     * within as many waves as there are states; with no state that moves by
     * change, the first wave is all. A state set to move once the others
     * settle (`settles`) is in no wave: when the waves run out, those of
     * them whose input was used, or which move by change and reach a shape
     * that changed since before the use, move on together, from the values
     * the waves left; then the waves go on with what they changed. Null
     * when `between`, asked after the first working out, says to stop.
     */
    const settleAndMove = async (input: Card, between?: () => boolean): Promise<Card[] | null> => {
        const moved: Card[] = [];
        const done = new Set<string>();
        const states = allStates();
        const changing = states.filter((card) => !card.settles && byChange(card));
        const settling = states.filter((card) => card.settles);
        const initial = values;
        const firstMovers = movers(input);
        const usedOn = new Set(firstMovers.map((card) => card.id));
        let before = values;
        let wave = firstMovers.filter((card) => !card.settles);
        let first = true;
        for (;;) {
            const asked = wave.map((card) => card.id);
            for (const id of asked) nextAsked.add(id);
            try {
                await settle();
                if (first && between && !between()) return null;
            } finally {
                for (const id of asked) nextAsked.delete(id);
            }
            if (!first || wave.length > 0) {
                moveStates(wave);
                for (const card of wave) done.add(card.id);
                moved.push(...wave);
            }
            first = false;
            const waiting = changing.filter((card) => !done.has(card.id));
            const unsettled = settling.filter((card) => !done.has(card.id));
            if (waiting.length === 0 && unsettled.length === 0) break;
            // What this wave changed, the use itself with the first.
            if (wave.length > 0) await settle();
            const changed = changedBetween(before, values);
            before = values;
            wave = waiting.filter((card) => [...reachOf(card)].some((id) => changed.has(id)));
            if (wave.length > 0) continue;
            // The waves have run out: the states that wait for them move on now, together.
            const since = changedBetween(initial, values);
            wave = unsettled.filter((card) => usedOn.has(card.id) || (byChange(card) && [...reachOf(card)].some((id) => since.has(id))));
            if (wave.length === 0) break;
        }
        return moved;
    };

    /**
     * Moves on each state of `wave`, each to what its Next formula gives now.
     * A Next formula in error leaves its state as it was and says why.
     */
    const moveStates = (wave: readonly Card[]): void => {
        for (const card of wave) {
            const cell = card.cell;
            if (cell?.kind !== 'state') continue;
            const result = extraValues.get(card.id)?.get(NEXT_EXTRA);
            if (!result) continue;
            if (result.error !== undefined) {
                // Marked on the state till it next moves, and said once for the same error (B-3).
                if (stuck.get(card.id) !== result.error) toast(`${card.name} stayed as it was: its Next value has an error: ${result.error}`);
                if (stuck.get(card.id) !== result.error) unpainted.add(card.id);
                stuck.set(card.id, result.error);
                continue;
            }
            if (stuck.delete(card.id)) unpainted.add(card.id);
            // Its random numbers go on from where this move left them.
            // Its value is kept as the guest gave it, so the next tick sends it back by number, not as data read afresh (試験 4 A-2).
            card.cell = { ...cell, held: result.value, ...(isSeed(result.seed) ? { seed: result.seed } : {}) };
            unpainted.add(card.id);
        }
    };

    /**
     * An input used: kept and recorded as any change is, with every state
     * that reads it moved on, in one step to undo; unless the input's
     * validation refuses its new value, when it is put back as it was,
     * nothing recorded, and a note says why.
     */
    const used = (card: Card, before: Card['cell']): void => {
        unpainted.add(card.id);
        void inTurn(async () => {
            trigger = card.name;
            const moved = await settleAndMove(card, () => {
                const verdict = card.check?.refuse && card.check.when.trim() !== '' ? checkVerdict(card, extraValues.get(card.id)) : null;
                if (!verdict?.broken) return true;
                card.cell = before;
                unpainted.add(card.id);
                recompute();
                toast(`${card.name} was left as it was: ${verdict.message}`);
                return false;
            });
            if (moved === null) return;
            onChanged();
            if (moved.length > 0) recompute();
        });
    };

    // ── Moving in turn: inputs used, clocks' ticks, keys ─────────────────────
    /**
     * Every use that moves states takes its turn, one after another, so
     * that each is worked out from the values the one before left: a
     * person's use of an input, a clock's tick, a key pressed or let go.
     */
    let turns: Promise<void> = Promise.resolve();
    /** How many uses wait for their turn, or take it now. */
    let waiting = 0;
    const inTurn = (task: () => Promise<void>): Promise<void> => {
        waiting += 1;
        turns = turns.then(task).catch((error: unknown) => toast(`The shapes could not be moved on: ${String(error)}`)).finally(() => {
            waiting -= 1;
        });
        return turns;
    };
    /** The shapes worked out as they stand now. */
    const settle = (): Promise<ReadonlyMap<string, ShapeResult>> => new Promise((resolve) => recompute(resolve));
    /** Any card of the workbook, by its id. */
    const anyCard = (id: string): Card | undefined => {
        for (const each of sheets) {
            const found = each.children.find((card) => card.id === id);
            if (found) return found;
        }
        return undefined;
    };
    /** Saves the session a moment after states that keep their value moved, not at every tick. */
    let saveTimer = 0;
    const saveSoon = (): void => {
        window.clearTimeout(saveTimer);
        saveTimer = window.setTimeout(saveSession, 1000);
    };
    /**
     * The use of a clock or keys shape, `input`, after `apply` changed it:
     * the states that read it move on, recorded for undo only if one of
     * them is set to have every move undone. `after` puts back what holds
     * only for this use (the key just pressed).
     */
    const moveBy = (id: string, apply: (input: Card) => boolean, after?: (input: Card) => void): Promise<void> => inTurn(async () => {
        const input = anyCard(id);
        if (!input || !apply(input)) return;
        unpainted.add(input.id);
        trigger = input.name;
        const moved = (await settleAndMove(input))!;
        if (after) {
            after(input);
            unpainted.add(input.id);
        }
        if (moved.some((card) => card.undoAll)) onChanged(true);
        else if (moved.some((card) => card.keepValue)) saveSoon();
        // The next use works the shapes out first: only the last paints them.
        if (waiting <= 1) recompute();
    });

    // ── Serial ports ─────────────────────────────────────────────────────────
    /** How fast `card`'s port is to talk, or why it cannot say. */
    function baudOf(card: Card): { baud: number } | { problem: string } {
        return serialBaud(card.cell?.text ?? '', extraValues.get(card.id)?.get(BAUD_EXTRA));
    }
    /**
     * Connects the serial port shape `card`, asking the person which port,
     * or closes it when open; only in the ops mode, where the workbook is
     * used.
     */
    async function connectSerial(card: Card): Promise<void> {
        if (ports.isOpen(card.id)) {
            await ports.close(card.id);
            return;
        }
        if (!ports.supported) {
            toast('This browser has no serial ports: Chrome, Edge and Firefox have them; Safari does not.');
            return;
        }
        if (!using) {
            toast(`${card.name} is connected in the ops mode (Ctrl+E): the dev mode draws and arranges shapes.`);
            return;
        }
        const baud = baudOf(card);
        if ('problem' in baud) {
            toast(`${card.name} cannot connect: ${asSentence(baud.problem)}`);
            return;
        }
        const outcome = await ports.open(card.id, baud.baud, true);
        if (!outcome.opened && outcome.reason !== null) toast(`${card.name} cannot connect: ${asSentence(outcome.reason)}`);
    }
    /**
     * Writes each serial port's Send, where its bytes changed; closes the
     * port of a shape no longer a serial port; and opens, unasked, each
     * port a serial port shape was last open on, once, where the browser
     * still allows it.
     */
    function driveSerial(): void {
        for (const id of ports.openIds()) {
            if (!serialCard(id)) {
                lastSent.delete(id);
                void ports.close(id);
            }
        }
        for (const [id, drive] of driven.drives) {
            if (drive.send === undefined || !ports.isOpen(id)) continue;
            const key = JSON.stringify(drive.send);
            if (lastSent.get(id) === key) continue;
            lastSent.set(id, key);
            ports.send(id, drive.send);
        }
        if (!ports.supported) return;
        for (const each of sheets) for (const card of each.children) {
            const ids = card.cell?.kind === 'serial' ? card.cell.serialPort : undefined;
            if (!ids || sought.has(card.id) || ports.isOpen(card.id)) continue;
            const baud = baudOf(card);
            if ('problem' in baud) continue;
            sought.add(card.id);
            void ports.open(card.id, baud.baud, false, ids);
        }
    }

    // ── Clocks ───────────────────────────────────────────────────────────────
    /** A running clock: since when it runs at `rate` ticks a second, and how many ticks it has been given or dropped since. */
    interface Run {
        since: number;
        rate: number;
        issued: number;
    }
    const runs = new Map<string, Run>();
    /** How many ticks each clock dropped, late, since it last started. */
    const late = new Map<string, number>();
    /** How many of each clock's ticks wait for their turn. */
    const pending = new Map<string, number>();
    let frame = 0;
    /**
     * Whether the canvas has a box on the page, as an observer last said:
     * asking the page itself at each frame would lay it out anew after
     * every tick's painting. Hidden behind the Ajisai editor, it has none.
     */
    let laidOut = root.getClientRects().length > 0;
    if (typeof IntersectionObserver !== 'undefined') {
        new IntersectionObserver((entries) => {
            const last = entries.at(-1);
            if (last) laidOut = last.boundingClientRect.width > 0 || last.boundingClientRect.height > 0;
        }).observe(root);
    }
    /** Whether the canvas can be seen: not behind the Ajisai editor, nor in a hidden tab. */
    const inSight = (): boolean => root.isConnected && laidOut && document.visibilityState !== 'hidden';
    /** One tick of the clock `id`: its count goes up by one, and the states reading it move on. */
    const tick = (id: string): Promise<void> => {
        pending.set(id, (pending.get(id) ?? 0) + 1);
        return moveBy(id, (clock) => {
            const cell = clock.cell;
            if (cell?.kind !== 'clock') return false;
            clock.cell = { ...cell, ticks: (cell.ticks ?? 0) + 1 };
            return true;
        }).finally(() => pending.set(id, (pending.get(id) ?? 1) - 1));
    };
    /** Gives each running clock the ticks now due, once the last it was given has had its turn. */
    const runClocks = (now: number): void => {
        frame = 0;
        if (!inSight()) {
            stopAll(true);
            return;
        }
        for (const [id, run] of runs) {
            const clock = anyCard(id);
            if (clock?.cell?.kind !== 'clock') {
                runs.delete(id);
                continue;
            }
            const rated = clockRate(clock.cell.text, extraValues.get(id)?.get(RATE_EXTRA));
            if ('problem' in rated) {
                stopClock(clock);
                toast(`${clock.name} stopped: ${rated.problem}.`);
                continue;
            }
            // A new rate counts from now.
            if (rated.rate !== run.rate) Object.assign(run, { since: now, rate: rated.rate, issued: 0 });
            if ((pending.get(id) ?? 0) > 0) continue;
            const { give, drop } = dueTicks(now - run.since, run.rate, run.issued);
            run.issued += give + drop;
            if (drop > 0) {
                late.set(id, (late.get(id) ?? 0) + drop);
                unpainted.add(id);
            }
            for (let n = 0; n < give; n += 1) void tick(id);
        }
        if (runs.size > 0) frame = requestAnimationFrame(runClocks);
    };
    /** Starts `clock`, if its formula says how fast it ticks. */
    /** The clocks of `of` that run now. */
    function runningClocks(of: Sheet): Card[] {
        return of.children.filter((card) => runs.has(card.id));
    }
    const startClock = (clock: Card): void => {
        if (clock.cell?.kind !== 'clock' || runs.has(clock.id)) return;
        const rated = clockRate(clock.cell.text, extraValues.get(clock.id)?.get(RATE_EXTRA));
        if ('problem' in rated) {
            toast(`${clock.name} cannot start: ${rated.problem}.`);
            return;
        }
        runs.set(clock.id, { since: performance.now(), rate: rated.rate, issued: 0 });
        late.set(clock.id, 0);
        paintNow(clock);
        paintTurns();
        if (frame === 0) frame = requestAnimationFrame(runClocks);
    };
    /**
     * Stops `clock`. Once its last tick has had its turn, what the run
     * moved is recorded, as one step to undo (unless `record` is false).
     */
    const stopClock = (clock: Card, record = true): void => {
        if (!runs.delete(clock.id)) return;
        if (runs.size === 0 && frame !== 0) {
            cancelAnimationFrame(frame);
            frame = 0;
        }
        paintNow(clock);
        paintTurns();
        if (record) void inTurn(async () => onChanged(true));
    };
    /** Stops every clock: the tab is hidden, the sheet turned over, a sheet about to be deleted. */
    function stopAll(record: boolean): void {
        for (const id of [...runs.keys()]) {
            const clock = anyCard(id);
            if (clock) stopClock(clock, record);
            else runs.delete(id);
        }
        releaseKeys();
    }
    /** Starts `clock`, or stops it if it runs. */
    const toggleClock = (clock: Card): void => {
        // A clock an effect drives runs or stops as the effect says, for as long as it says so.
        const driving = driven.drives.get(clock.id)?.running;
        if (driving !== undefined) {
            const by = [...(connections().get(clock.id)?.drivenBy ?? [])].map((id) => anyCard(id)?.name).filter(Boolean).join(', ');
            toast(`${clock.name} ${driving ? 'runs' : 'is stopped'} by an effect${by ? ` of ${by}` : ''}: it ${driving ? 'runs' : 'stays stopped'} while that effect's formula gives ${driving ? RIKYU_BUILDER_NOTATION.true : RIKYU_BUILDER_NOTATION.false}`);
            return;
        }
        if (runs.has(clock.id)) stopClock(clock);
        else startClock(clock);
    };
    /** Moves `clock` on by one tick, by hand, as one step to undo. */
    const stepClock = (clock: Card): void => {
        if (runs.has(clock.id)) return;
        void tick(clock.id).then(() => inTurn(async () => onChanged(true)));
    };
    /** Counts `clock`'s ticks from 0 again. */
    const resetClock = (clock: Card): void => {
        void inTurn(async () => {
            if (clock.cell?.kind !== 'clock') return;
            clock.cell = { ...clock.cell, ticks: 0 };
            late.set(clock.id, 0);
            unpainted.add(clock.id);
            recompute();
        });
    };
    /** Paints `card` again now, as it runs or stops. */
    const paintNow = (card: Card): void => {
        unpainted.add(card.id);
        paintValues(new Set([card.id]));
    };
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') stopAll(true);
        else driveClocks();
    });

    // ── Keys ─────────────────────────────────────────────────────────────────
    /**
     * Whether the keys shapes listen: while the canvas shows a sheet's face
     * and nothing else takes the keys: no field or menu, no shape being
     * written in, and no value shape selected or shapes chosen together
     * (whose arrows move them). A click on the empty page listens again.
     */
    const listening = (): boolean => {
        if (!inSight() || flipped || editor) return false;
        if (document.querySelector('.menu-bar-list, .code-editor-shade')) return false;
        const focused = document.activeElement as HTMLElement | null;
        if (focused && focused !== document.body && focused !== scroller && !scroller.contains(focused)) return false;
        if (focused?.closest('input, textarea, select, [contenteditable="true"]')) return false;
        if (picked.size > 1) return false;
        const chosen = selectedCard();
        return !chosen || inputKind(chosen) !== 'value';
    };
    /** Marks the keys shapes listening, or not. */
    const paintListening = (): void => {
        surface.classList.toggle('is-listening', listening());
    };
    /** The keys shapes of the shown sheet that take `code`. */
    const keysFor = (code: string): Card[] => sheet().children.filter((card) => {
        if (card.cell?.kind !== 'keys') return false;
        const taken = acceptedKeys(card.cell.text, extraValues.get(card.id)?.get(ACCEPT_EXTRA));
        return 'keys' in taken && taken.keys.includes(code);
    });
    /** Presses `code` on, or lets it go from, the keys shape `id`. */
    const keyOn = (id: string, code: string, down: boolean): Promise<void> => moveBy(id, (keys) => {
        const cell = keys.cell;
        if (cell?.kind !== 'keys') return false;
        const held = cell.keysHeld ?? [];
        if (down === held.includes(code)) return false;
        keys.cell = { ...cell, keysHeld: down ? [...held, code] : held.filter((each) => each !== code), keysPressed: down ? [code] : [] };
        return true;
    }, (keys) => {
        // A key pressed is pressed for the use it moves the states in, and no longer.
        if (keys.cell?.kind === 'keys' && (keys.cell.keysPressed ?? []).length > 0) keys.cell = { ...keys.cell, keysPressed: [] };
    });
    /** Lets go of every key held: the window lost the keyboard, or the clocks stopped. */
    function releaseKeys(): void {
        for (const each of sheets) for (const card of each.children) {
            if (card.cell?.kind !== 'keys') continue;
            for (const code of card.cell.keysHeld ?? []) void keyOn(card.id, code, false);
        }
    }
    window.addEventListener('keydown', (event) => {
        if (event.ctrlKey || event.metaKey || event.altKey || event.code === 'Escape' || event.code === '') return;
        if (!listening()) return;
        const taking = keysFor(event.code);
        if (taking.length === 0) return;
        // A key a keys shape takes is its alone: it neither scrolls the page nor moves a shape.
        event.preventDefault();
        event.stopPropagation();
        if (event.repeat) return;
        for (const keys of taking) void keyOn(keys.id, event.code, true);
    }, { capture: true });
    window.addEventListener('keyup', (event) => {
        for (const each of sheets) for (const card of each.children) {
            if (card.cell?.kind === 'keys' && (card.cell.keysHeld ?? []).includes(event.code)) void keyOn(card.id, event.code, false);
        }
    }, { capture: true });
    window.addEventListener('blur', () => releaseKeys());
    for (const type of ['focusin', 'focusout', 'pointerup'] as const) document.addEventListener(type, () => queueMicrotask(paintListening));

    /** What a shape's input does when used: a checkbox toggles, a dropdown opens; false for a value. */
    const useInput = (card: Card): boolean => {
        if (card.cell?.kind === 'checkbox') toggle(card);
        else if (card.cell?.kind === 'dropdown') openDropdown(card);
        else if (card.cell?.kind === 'button') press(card);
        else if (card.cell?.kind === 'clock') toggleClock(card);
        else if (card.cell?.kind === 'serial') void connectSerial(card);
        else if (card.cell?.kind === 'keys') {
            select(null);
            scroller.focus({ preventScroll: true });
            toast(listening() ? `${card.name} listens: press its keys` : `${card.name} listens once nothing else takes the keys`);
        }
        else return false;
        return true;
    };

    const startEdit = (initial?: string): void => {
        const card = selectedCard();
        if (!card || !selection) return;
        if (card.line) {
            toast(LINE_ONLY);
            return;
        }
        // An input is not typed into: it is used.
        if (card.cell?.kind === 'checkbox' || card.cell?.kind === 'dropdown' || card.cell?.kind === 'button') {
            if (initial === undefined || initial === ' ') useInput(card);
            return;
        }
        // A table is typed into square by square; one with a formula is written in the formula bar.
        if (card.cell?.kind === 'table') {
            if (card.cell.text.trim() !== '') {
                formula.focus();
                if (initial !== undefined && initial !== ' ') formula.value = initial;
                return;
            }
            editSquare(card, initial);
            return;
        }
        // A slider's, a knob's or an XY pad's range is written in the formula bar.
        if (isRangeKind(card.cell?.kind) || card.cell?.kind === 'pad') {
            formula.focus();
            if (initial !== undefined && initial !== ' ') formula.value = initial;
            return;
        }
        // A clock's, a keys shape's and a serial port's formula is written in the formula bar; Enter or Space starts or stops a clock, or connects a port.
        if (card.cell?.kind === 'clock' || card.cell?.kind === 'keys' || card.cell?.kind === 'serial') {
            if (initial === undefined || initial === ' ') {
                if (card.cell.kind !== 'keys') useInput(card);
                else formula.focus();
                return;
            }
            formula.focus();
            formula.value = initial;
            return;
        }
        const element = surface.querySelector<HTMLElement>(`.card[data-card="${card.id}"]`);
        const cell = element?.querySelector<HTMLElement>('.card-cell');
        const text = cell?.querySelector<HTMLElement>('.card-text');
        if (!element || !cell || !text) return;
        // The text is typed where the value stands, with no frame or shade:
        // the caret alone shows the card is being written in.
        element.classList.add('is-editing');
        followFormulaBar(cell);
        showWaterThrough(cell);
        // The hole stays over the same water while the canvas scrolls or the
        // window changes size under it.
        const follow = (): void => showWaterThrough(cell);
        scroller.addEventListener('scroll', follow, { passive: true });
        window.addEventListener('resize', follow);
        window.visualViewport?.addEventListener('resize', follow);
        text.querySelector('.card-cell-value')?.replaceChildren();
        const input = el('textarea', `card-cell-editor align-${card.align.across}`);
        input.rows = 1;
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.value = initial ?? card.cell?.text ?? '';
        text.append(input);
        editor = input;
        const offered = offerSuggestions(input, (context) => formulaNames(card, context), describeWord(card));
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
        let finished = false;
        const finish = (commit: boolean, entered = false): void => {
            if (finished) return;
            finished = true;
            editor = null;
            offered.dispose();
            scroller.removeEventListener('scroll', follow);
            window.removeEventListener('resize', follow);
            window.visualViewport?.removeEventListener('resize', follow);
            if (commit) writeCard(card, input.value, entered);
            input.remove();
            scroller.focus();
            draw();
        };
        input.addEventListener('keydown', (event) => {
            if (composing(event)) return;
            if (event.key === 'Enter' && newLine(event, input)) {
                event.stopPropagation();
                return;
            }
            if (event.key === 'Enter' || event.key === 'Tab') {
                event.preventDefault();
                finish(true, event.key === 'Enter');
            } else if (event.key === 'Escape') {
                event.preventDefault();
                finish(false);
            }
            event.stopPropagation();
        });
        input.addEventListener('input', () => { formula.value = input.value; });
        input.addEventListener('blur', () => finish(true));
    };

    /** Puts the selected shape's value, written exactly, on the system clipboard. */
    const copyExactValue = (): void => {
        const card = selectedCard();
        const result = card ? values.get(card.id) : undefined;
        if (!card || !result || result.error !== undefined || !result.value) {
            toast(card ? `${card.name} has no value to copy` : 'Select a shape to copy its value');
            return;
        }
        const text = exactText(result.value);
        void navigator.clipboard?.writeText(text).then(
            () => toast(`Copied ${card.name}'s exact value (${text.length.toLocaleString('en-US')} characters)`),
            () => toast('The clipboard could not be written to')
        );
    };
    const clearSelected = (): void => {
        const card = selectedCard();
        if (!card || !selection) return;
        // An input empties to its own blank: unticked, or nothing chosen.
        const cell = card.cell;
        if (cell?.kind === 'checkbox' || cell?.kind === 'dropdown') {
            if (cell.kind === 'checkbox' ? !cell.checked : !cell.choice) return;
            card.cell = cell.kind === 'checkbox' ? { ...cell, checked: false } : { ...cell, choice: null };
            unpainted.add(card.id);
            changedValue(card, cell);
            return;
        }
        // A slider or a knob goes back to the least value of its range.
        if (cell && (isRangeKind(cell.kind) || cell.kind === 'pad')) {
            if (!cell.notch && !cell.notchY) return;
            card.cell = cell.kind === 'pad' ? { ...cell, notch: 0, notchY: 0 } : { ...cell, notch: 0 };
            unpainted.add(card.id);
            changedValue(card, cell);
            return;
        }
        if (cell?.kind === 'board') {
            if (!cell.pick) return;
            card.cell = { ...cell, pick: null };
            unpainted.add(card.id);
            changed();
            return;
        }
        writeCard(card, '');
    };

    /**
     * Delete (or Backspace): with one value shape selected that holds
     * something, empties it, as a spreadsheet's Delete empties a cell, so a
     * form's field is never deleted with the formulas reading it; an empty
     * shape, an input, a line, or shapes chosen together are deleted, as a
     * drawing program's Delete does.
     */
    const deleteKey = (): void => {
        const card = picked.size === 0 && selection ? selectedCard() : undefined;
        const target = card ? deleteTarget(card, tableCursors.has(card.id)) : 'shape';
        // In the ops mode a table's square is emptied, and nothing else is: no shape is deleted, nor a formula emptied.
        if (using && target !== 'square') {
            if (card) toast(`Shapes are not deleted or emptied in the ops mode: switch to the dev mode (Ctrl+E) first.`);
            return;
        }
        if (card && target === 'square') {
            // A table's chosen square empties alone; the table stays (S-02).
            const { row, column } = cursorOf(card);
            writeSquare(card, row, column, '');
            paintValues(new Set([card.id]));
            return;
        }
        if (card && target === 'computed-square') {
            toast(`${card.name} is worked out by its formula: change the formula to change it, or use Delete in the shape menu to delete the table.`);
            return;
        }
        if (target === 'contents') {
            clearSelected();
            return;
        }
        deleteCard();
    };

    /** Moves the chosen cards one square, as a drawing program nudges shapes, unless one would leave the page. */
    const nudge = (columns: number, rows: number): void => {
        const cards = chosenCards().filter((card) => !card.line);
        if (cards.length === 0) {
            if (chosenCards().length > 0) toast(LINE_STAYS);
            return;
        }
        // Each stays within the inner trim of what it lies in, unless it lay past it already.
        const within = cards.map((card) => rectHolds(roomOf(card), cardRect(card)));
        const outcome = arrangeOnPage(cards, () => {
            let moved = false;
            for (const card of cards) {
                const x = snapToGrid(card.x + columns * SQUARE, gridAt().x);
                const y = snapToGrid(card.y + rows * SQUARE, gridAt().y);
                if (x !== card.x || y !== card.y) moved = true;
                card.x = x;
                card.y = y;
            }
            return moved && cards.every((card, i) => !within[i] || rectHolds(roomOf(card), cardRect(card))) ? true : moved ? null : false;
        });
        if (outcome === 'outside') toast('Shapes stay within the room at the edge of what they lie in: that would take one into it.');
        if (outcome !== 'moved') return;
        toast('');
        draw();
        onChanged();
    };

    scroller.addEventListener('keydown', (event) => {
        if (flipped) {
            if (event.key === 'Escape') flip(false);
            return;
        }
        if (drawMode) {
            // Escape stops New line.
            if (event.key !== 'Escape') return;
            stopDrawing();
            toast('');
            event.preventDefault();
            return;
        }
        if (editor || event.target !== scroller) return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        // A slider or a knob selected alone takes the arrow keys, as a slider
        // does anywhere: one step, ten with Page Up and Page Down, an end with
        // Home and End. Chosen with a box, it is moved by them as any shape.
        const ranged = selection && picked.size === 0 ? selectedCard() : undefined;
        if (ranged && isRangeKind(ranged.cell?.kind)) {
            const keys: Record<string, (notch: number, steps: number) => number> = {
                ArrowUp: (notch) => notch + 1,
                ArrowRight: (notch) => notch + 1,
                ArrowDown: (notch) => notch - 1,
                ArrowLeft: (notch) => notch - 1,
                PageUp: (notch) => notch + 10,
                PageDown: (notch) => notch - 10,
                Home: () => 0,
                End: (_notch, steps) => steps
            };
            const to = keys[event.key];
            if (to) {
                event.preventDefault();
                stepRange(ranged, to);
                return;
            }
        }
        // An XY pad selected alone takes the arrow keys, one step across or up.
        if (ranged?.cell?.kind === 'pad') {
            const steps: Record<string, [number, number]> = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
            const step = steps[event.key];
            if (step) {
                event.preventDefault();
                const before = ranged.cell;
                const range = padRangeOf(ranged);
                if ('problem' in range) return;
                const x = clampNotch(range.x, before.notch ?? 0) + step[0];
                const y = clampNotch(range.y, before.notchY ?? 0) + step[1];
                if (padAt(ranged, x, y, false)) used(ranged, before);
                return;
            }
        }
        const moves: Record<string, [number, number]> = {
            ArrowUp: [0, -1],
            ArrowDown: [0, 1],
            ArrowLeft: [-1, 0],
            ArrowRight: [1, 0]
        };
        const move = moves[event.key];
        // On a selected table typed into, the arrow keys choose its square, Tab too (Shift back).
        const table = picked.size === 0 && selection ? selectedCard() : undefined;
        if (table?.cell?.kind === 'table' && table.cell.text.trim() === '' && (move || event.key === 'Tab') && !event.ctrlKey && !event.metaKey && !event.altKey) {
            event.preventDefault();
            if (move) moveCursor(table, move[1], move[0]);
            else moveCursor(table, 0, event.shiftKey ? -1 : 1);
            return;
        }
        if (move && (selection || picked.size > 0)) {
            event.preventDefault();
            if (!using) nudge(move[0], move[1]);
            return;
        }
        if (!selection) {
            if (picked.size === 0) {
                if (event.key === 'Escape' && openShape()) openUp();
                return;
            }
            if (event.key === 'Delete' || event.key === 'Backspace') {
                event.preventDefault();
                deleteKey();
            } else if (event.key === 'Escape') {
                pick([]);
            }
            return;
        }
        if (event.key === 'Enter' || event.key === 'F2') {
            event.preventDefault();
            startEdit();
        } else if (event.key === 'Delete' || event.key === 'Backspace') {
            // Either empties a value shape that holds something, else deletes the shape or line (a Mac's delete key is Backspace).
            event.preventDefault();
            deleteKey();
        } else if (event.key === 'Escape') {
            select(null);
        } else if (event.key.length === 1) {
            event.preventDefault();
            // A key a keys shape here takes, pressed with a value shape
            // selected, writes in the shape, as any key does there; it is said
            // why it was not played, and how to play.
            const chosen = selectedCard();
            const player = chosen && inputKind(chosen) === 'value' ? keysFor(event.code)[0] : undefined;
            startEdit(event.key);
            if (player && chosen) toast(`${player.name} is not listening while ${chosen.name} is selected: press Escape twice, then play`);
        } else if (event.isComposing || event.keyCode === 229) {
            // An input method starts composing on the selected shape: the shape
            // is opened for writing now, before the composition begins, so it
            // composes there and its first character is not lost. Not
            // prevented, or the input method would not start.
            startEdit('');
        }
    });

    const cellUnder = (x: number, y: number): { card: Card } | null => {
        const target = document.elementFromPoint(x, y)?.closest<HTMLElement>('.card-cell, .card-hit');
        const card = findCard(target?.dataset.card);
        return card ? { card } : null;
    };

    /** Where a pointer is on the canvas surface. */
    const surfacePoint = (event: PointerEvent): { x: number; y: number } => {
        const box = surface.getBoundingClientRect();
        return { x: (event.clientX - box.left) / zoom, y: (event.clientY - box.top) / zoom };
    };

    /**
     * Follows a press until it is let go: `move` for each move once it has
     * gone `threshold` pixels (a hand's tremor on a click moves nothing), `up`
     * with whether it went that far.
     */
    const follow = (
        event: PointerEvent,
        move: (moved: PointerEvent, travelled: boolean) => void,
        up: (travelled: boolean, last: PointerEvent) => void,
        threshold = MOVE_THRESHOLD
    ): void => {
        let travelled = false;
        const onMove = (moved: PointerEvent): void => {
            if (!travelled && Math.hypot(moved.clientX - event.clientX, moved.clientY - event.clientY) < threshold) return;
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
    // menu. A touch screen has no right button: a long press opens them
    // when the finger is lifted, and a long press on the empty canvas that
    // goes on to move draws a box that chooses shapes, as a drag does with a
    // mouse.
    /** Whether the press in progress has opened its menu, so it opens once and moves nothing. */
    let pressMenuShown = false;
    /** Whether the touch in progress has rested long enough to open a menu or draw a box. */
    let longPressHeld = false;
    /**
     * What a touch pressed, taken when it came down: selecting a shape shows
     * the formula bar on a phone, which moves the canvas under the finger
     * before a long press has lasted long enough to open its menu.
     */
    let touchHit: { card: Card } | null | undefined;
    const openPressMenu = (x: number, y: number): void => {
        if (pressMenuShown) return;
        pressMenuShown = true;
        if (using) {
            openUseMenu({ x, y });
            return;
        }
        const hit = touchHit !== undefined ? touchHit : cellUnder(x, y);
        if (!hit) {
            openNewShapeMenu({ x, y });
            return;
        }
        // A shape not chosen is selected, as a click selects it, so the name
        // box and the formula bar show it too.
        if (!picked.has(hit.card.id) && selection?.cardId !== hit.card.id) select({ cardId: hit.card.id });
        openShapeMenu({ x, y });
    };
    // The platform's own menu never opens over the canvas; a
    // touch screen's long press is timed here, as not every one sends it.
    scroller.addEventListener('contextmenu', (event) => event.preventDefault());
    /** How long a touch must rest to open the menu or start a box, in milliseconds. */
    const LONG_PRESS = 500;
    /**
     * Watches a touch for a long press: once it has rested in place, the
     * page stops scrolling under it; over the empty canvas it
     * starts a box that, moved, chooses shapes and, lifted in place, opens
     * the menu; over a shape, lifted, it opens the shape menu.
     */
    const watchLongPress = (event: PointerEvent): void => {
        const timer = window.setTimeout(() => {
            stop();
            longPressHeld = true;
            navigator.vibrate?.(10);
            if (touchHit) {
                follow(event, () => {}, (travelled) => {
                    longPressHeld = false;
                    if (!travelled) openPressMenu(event.clientX, event.clientY);
                });
                return;
            }
            if (using) {
                follow(event, () => {}, (travelled) => {
                    longPressHeld = false;
                    if (!travelled) openPressMenu(event.clientX, event.clientY);
                });
                return;
            }
            startBand(event, () => openPressMenu(event.clientX, event.clientY));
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
    /** Whether the screen is a phone's: the canvas then lies over the panel, and the page keeps its size. */
    const isNarrow = (): boolean => typeof window.matchMedia === 'function' && window.matchMedia('(width <= 768px)').matches;
    /** The canvas still gliding after a flick, stopped by the next press. */
    let glide = 0;
    /**
     * On a phone a drag over the empty canvas moves the page
     * under it freely, across and down at once, as a hand moves paper: the
     * canvas scrolls across, and the screen, with the panel under the
     * canvas, down. A flick lets it glide on. A press held still first is a
     * long press, which draws a box instead.
     */
    const startPan = (event: PointerEvent): void => {
        let lastX = event.clientX;
        let lastY = event.clientY;
        let lastAt = event.timeStamp;
        let speedX = 0;
        let speedY = 0;
        let moving = false;
        const move = (moved: PointerEvent): void => {
            if (moved.pointerId !== event.pointerId || longPressHeld) return;
            if (!moving && Math.hypot(moved.clientX - event.clientX, moved.clientY - event.clientY) < MOVE_THRESHOLD * 2) return;
            moving = true;
            const dx = moved.clientX - lastX;
            const dy = moved.clientY - lastY;
            const dt = Math.max(1, moved.timeStamp - lastAt);
            scroller.scrollLeft -= dx;
            workspaceAreas.scrollTop -= dy;
            speedX = 0.8 * (dx / dt) + 0.2 * speedX;
            speedY = 0.8 * (dy / dt) + 0.2 * speedY;
            lastX = moved.clientX;
            lastY = moved.clientY;
            lastAt = moved.timeStamp;
        };
        const end = (ended: PointerEvent): void => {
            if (ended.pointerId !== event.pointerId) return;
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', end);
            window.removeEventListener('pointercancel', end);
            // A drag that stopped before it was let go does not glide, nor one a second finger turned into a pinch.
            if (!moving || longPressHeld || ended.type === 'pointercancel' || ended.timeStamp - lastAt > 80) return;
            let frameAt = performance.now();
            const step = (now: number): void => {
                const dt = now - frameAt;
                frameAt = now;
                scroller.scrollLeft -= speedX * dt;
                workspaceAreas.scrollTop -= speedY * dt;
                const fade = Math.pow(0.995, dt);
                speedX *= fade;
                speedY *= fade;
                glide = Math.hypot(speedX, speedY) > 0.02 ? requestAnimationFrame(step) : 0;
            };
            glide = requestAnimationFrame(step);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', end);
        window.addEventListener('pointercancel', end);
    };
    // Two fingers pinch the page larger or smaller, about the point between
    // them; whatever the first finger had begun is called off. On a
    // trackpad a pinch (a wheel with Ctrl held, as browsers send it) does
    // the same.
    const fingers = new Map<number, { x: number; y: number }>();
    let pinch: { first: number; second: number; apart: number; from: number } | null = null;
    const apart = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
    scroller.addEventListener('pointerdown', (event) => {
        if (event.pointerType !== 'touch') return;
        fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (fingers.size !== 2 || pinch || flipped || drawMode || openShape()) return;
        const [first, second] = [...fingers.keys()] as [number, number];
        const a = fingers.get(first)!;
        event.stopImmediatePropagation();
        event.preventDefault();
        window.dispatchEvent(new PointerEvent('pointercancel', { pointerId: first, pointerType: 'touch', clientX: a.x, clientY: a.y }));
        longPressHeld = false;
        pinch = { first, second, apart: apart(a, fingers.get(second)!), from: pinched };
    }, { capture: true });
    window.addEventListener('pointermove', (event) => {
        if (!fingers.has(event.pointerId)) return;
        fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
        if (!pinch || (event.pointerId !== pinch.first && event.pointerId !== pinch.second)) return;
        event.stopImmediatePropagation();
        const a = fingers.get(pinch.first);
        const b = fingers.get(pinch.second);
        if (!a || !b) return;
        pinchTo(pinch.from * (apart(a, b) / pinch.apart), (a.x + b.x) / 2, (a.y + b.y) / 2);
    }, { capture: true });
    const liftFinger = (event: PointerEvent): void => {
        // The cancel sent above to call off the first finger's work passes by.
        if (!event.isTrusted) return;
        fingers.delete(event.pointerId);
        if (pinch && (event.pointerId === pinch.first || event.pointerId === pinch.second)) {
            event.stopImmediatePropagation();
            pinch = null;
        }
    };
    window.addEventListener('pointerup', liftFinger, { capture: true });
    window.addEventListener('pointercancel', liftFinger, { capture: true });
    // No finger left on the screen: none is counted, whatever was missed.
    const allLifted = (event: TouchEvent): void => {
        if (event.touches.length > 0) return;
        fingers.clear();
        pinch = null;
    };
    window.addEventListener('touchend', allLifted, { capture: true });
    window.addEventListener('touchcancel', allLifted, { capture: true });
    scroller.addEventListener('wheel', (event) => {
        if (!event.ctrlKey || flipped || openShape()) return;
        event.preventDefault();
        pinchTo(pinched * Math.exp(-event.deltaY * 0.003), event.clientX, event.clientY);
    }, { passive: false });
    // A touch held long enough draws its box instead of scrolling the page.
    scroller.addEventListener('touchmove', (event) => {
        if (longPressHeld && event.cancelable) event.preventDefault();
    }, { passive: false });

    // Presses are taken over the whole canvas, not the page alone, so a box
    // can be started beside the page, as on a drawing program's pasteboard.
    scroller.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 && event.button !== 2) return;
        if (glide !== 0) {
            cancelAnimationFrame(glide);
            glide = 0;
        }
        // A sheet's back holds its own controls, and no shapes to take.
        if (flipped) return;
        if (drawMode) {
            drawPress(event);
            return;
        }
        // The canvas's scroll bars scroll it.
        const frame = scroller.getBoundingClientRect();
        if (event.clientX - frame.left >= scroller.clientWidth || event.clientY - frame.top >= scroller.clientHeight) return;
        const touch = event.pointerType === 'touch';
        pressMenuShown = false;
        longPressHeld = false;
        touchHit = touch ? cellUnder(event.clientX, event.clientY) : undefined;
        if (touch) watchLongPress(event);
        // A press elsewhere finishes the edit in progress first.
        editor?.blur();
        const right = event.button === 2;
        // A handle of a chosen shape shapes it, with the others chosen; a
        // line's end dots only mark it chosen, and a press on one moves nothing.
        const handle = (event.target as HTMLElement).closest<HTMLElement>('.card-handle');
        const shaped = findCard(handle?.dataset.card);
        if (handle && shaped?.line && !right) {
            // Taken here, a press on a line's end dot reaches no shape under it.
            event.preventDefault();
            scroller.focus({ preventScroll: true });
            return;
        }
        if (handle && shaped && !right) {
            event.preventDefault();
            scroller.focus({ preventScroll: true });
            startResize(event, shaped, handle.dataset.at as Handle);
            return;
        }
        const hit = cellUnder(event.clientX, event.clientY);
        if (!hit) {
            // On a phone, with a finger or a mouse alike, a drag over the
            // empty canvas moves the page; held still first, it draws a box.
            if (isNarrow() && !right) {
                if (!touch) {
                    event.preventDefault();
                    watchLongPress(event);
                }
                select(null);
                startPan(event);
                return;
            }
            // On a touch screen a drag over the empty canvas scrolls it.
            if (touch) {
                select(null);
                return;
            }
            event.preventDefault();
            scroller.focus({ preventScroll: true });
            // In the ops mode no shapes are chosen together: a press lets go of the one chosen, a right-click opens the use menu.
            if (using) {
                if (right) follow(event, () => {}, (_travelled, last) => openPressMenu(last.clientX, last.clientY));
                else select(null);
                return;
            }
            startBand(event);
            return;
        }
        event.preventDefault();
        scroller.focus({ preventScroll: true });
        const card = hit.card;
        if (right) {
            // A right-click on a card not yet chosen selects it alone, as a
            // click does, so the name box and the formula bar show it.
            if (!picked.has(card.id) && selection?.cardId !== card.id) select({ cardId: card.id });
            follow(event, () => {}, (_travelled, last) => openPressMenu(last.clientX, last.clientY));
            return;
        }
        if ((event.ctrlKey || event.metaKey || event.shiftKey) && !using) {
            // Ctrl+click or Shift+click adds a card to the chosen, or takes it
            // out: a grouped one with its group.
            const next = new Set(picked);
            if (selection && next.size === 0) next.add(selection.cardId);
            const members = withGroups(sheet().children, [card]);
            if (next.has(card.id)) for (const each of members) next.delete(each.id);
            else for (const each of members) next.add(each.id);
            pick(sheet().children.filter((each) => next.has(each.id)));
            return;
        }
        const startX = event.clientX;
        const startY = event.clientY;
        // A grouped shape not yet chosen is taken with its group, as a
        // drawing program takes a group whole; a click on it once the group
        // is chosen selects it alone, to write in it or style it.
        let tookGroup = false;
        if (!using && outerGroup(card) && !picked.has(card.id) && selection?.cardId !== card.id) {
            const members = withGroups(sheet().children, [card]);
            if (members.length > 1) {
                pick(members);
                tookGroup = true;
            }
        }
        if (picked.has(card.id) && picked.size > 1) {
            // A press on one of several chosen cards moves them all; let go without moving, it selects that card alone.
            const movable = chosenCards().filter((each) => !each.line);
            const lead = card.line ? movable[0] : card;
            let moving: ((move: PointerEvent | null) => void) | null = null;
            follow(event, (move) => {
                if ((pressMenuShown || longPressHeld) && !moving) return;
                if (!lead) return;
                moving ??= startMove(movable, lead, startX, startY);
                moving(move);
            }, (travelled) => {
                if (moving) moving(null);
                if (!travelled && !tookGroup && !pressMenuShown && !longPressHeld) select({ cardId: card.id });
            });
            return;
        }
        // A slider or a knob is set by a drag on it, chosen or not, and not
        // moved: a slider stands where it is pressed and follows the pointer;
        // a knob turns as the pointer goes up or down, its whole range over
        // KNOB_TRAVEL pixels. The press, the drag and the letting go are one
        // use. The shape itself is moved from its margin, or chosen with a box.
        // An XY pad is pressed and dragged on its field: it stands where it
        // is pressed, follows the pointer, and is held while pressed.
        const padArea = (event.target as HTMLElement).closest<HTMLElement>('.card-pad-area');
        if (padArea && card.cell?.kind === 'pad') {
            const before = card.cell;
            const range = padRangeOf(card);
            const field = padArea.getBoundingClientRect();
            if (selection?.cardId !== card.id) select({ cardId: card.id });
            if ('problem' in range) return;
            const place = (at: PointerEvent, touching: boolean): void => {
                const along = (to: number): number => Math.min(Math.max(to, 0), 1);
                // The dot's middle runs from half a dot in from one edge to half a dot in from the other.
                const inset = PAD_DOT / 2;
                padAt(card, notchAt(range.x, along((at.clientX - field.left - inset) / Math.max(field.width - PAD_DOT, 1))),
                    notchAt(range.y, along((field.bottom - inset - at.clientY) / Math.max(field.height - PAD_DOT, 1))), touching);
            };
            place(event, true);
            // Every pixel a pad's or a slider's drag goes counts: it stands where the pointer is.
            follow(event, (move) => place(move, true), () => {
                const cell = card.cell;
                if (cell?.kind === 'pad') padAt(card, cell.notch ?? 0, cell.notchY ?? 0, false);
                if (card.cell?.notch !== before.notch || card.cell?.notchY !== before.notchY) used(card, before);
            }, 0);
            return;
        }
        const rangeControl = (event.target as HTMLElement).closest<HTMLElement>('.card-range');
        if (rangeControl && isRangeKind(card.cell?.kind)) {
            const before = card.cell;
            const range = rangeOf(card);
            const track = rangeControl.querySelector('.card-range-track')?.getBoundingClientRect();
            const across = rangeControl.classList.contains('is-across');
            if (selection?.cardId !== card.id) select({ cardId: card.id });
            if ('problem' in range) return;
            const from = clampNotch(range, before!.notch ?? 0);
            const place = (at: PointerEvent): number => {
                if (!track) return from + Math.round(((event.clientY - at.clientY) / KNOB_TRAVEL) * range.steps);
                const along = across ? (at.clientX - track.left) / track.width : (track.bottom - at.clientY) / track.height;
                return notchAt(range, Math.min(Math.max(along, 0), 1));
            };
            if (track) standAt(card, place(event));
            // A slider follows every pixel; a knob, turned many steps a pixel, only a drag past the threshold, so a click never turns it.
            follow(event, (move) => {
                standAt(card, place(move));
            }, () => {
                if (card.cell !== before) used(card, before);
            }, track ? 0 : MOVE_THRESHOLD);
            return;
        }
        // A click on a checkbox's box ticks it, and anywhere on a dropdown
        // opens it, chosen or not; a press there that moves on moves the
        // shape as anywhere.
        const square = (event.target as HTMLElement).closest<HTMLElement>('.card-square');
        // A press on a table's square chooses it to type into.
        const tableSquare = (event.target as HTMLElement).closest<HTMLElement>('.card-table-square');
        if (tableSquare && card.cell?.kind === 'table' && !(event.target as HTMLElement).closest('.card-table-editor')) {
            tableCursors.set(card.id, { row: Number(tableSquare.dataset.row), column: Number(tableSquare.dataset.column) });
            unpainted.add(card.id);
        }
        if ((event.target as HTMLElement).closest('.card-table-editor')) return;
        // A click on a drawing makes the point clicked its value, in the drawing's own units.
        const drawn = (event.target as HTMLElement).closest<HTMLCanvasElement>('.card-drawing');
        const drawnAt = drawn ? drawingPointAt(card, drawn, event) : null;
        // A button, a clock, a serial port and a dropdown are each their whole shape: a click anywhere on it uses it, as a drag still moves it.
        const control = (event.target as HTMLElement).closest('.card-check, .card-button, .card-clock-toggle, .card-serial-toggle') !== null || square !== null ||
            drawnAt !== null || card.cell?.kind === 'dropdown' || card.cell?.kind === 'button' || card.cell?.kind === 'clock' || card.cell?.kind === 'serial';
        if (selection?.cardId !== card.id) select({ cardId: card.id });
        // A card is taken anywhere, as a shape is in a drawing program: a
        // press selects it, and moving on from it moves it.
        let moving: ((move: PointerEvent | null) => void) | null = null;
        follow(event, (move) => {
            // A long press opened the menu: the press moves nothing after it.
            if ((pressMenuShown || longPressHeld) && !moving) return;
            // A line is not moved: it is drawn between its shapes, and its ends are moved by their handles.
            // In the ops mode no shape is moved (U-03).
            if (using || card.line) return;
            moving ??= startMove([card], card, startX, startY);
            moving(move);
        }, (travelled) => {
            moving?.(null);
            if (control && !travelled && !pressMenuShown && !longPressHeld) {
                if (square) pickSquare(card, Number(square.dataset.row), Number(square.dataset.column));
                else if (drawnAt) pickPoint(card, drawnAt);
                else useInput(card);
            }
        });
    });

    /**
     * Shapes `card` by the handle `at`, taken at the press `event`: the edges
     * the handle stands on follow the pointer, square by square, the card
     * never smaller than one square. When `card` is one of several chosen,
     * every chosen card's same edges move by the same amount, as a drawing
     * program resizes a selection. A shape may grow over another.
     */
    /**
     * Whether the shape `card`, drawn as `element`, keeps what it holds
     * readable at `width` by `height` pixels, with the room the design
     * language leaves at an area's edge (`edgeRoom`) round it: a value or a label on one line, or on as many lines as it then
     * wraps onto, never cut (a number down to three digits, as a number
     * gives up digits to fit); a slider's value and a groove a thumb can
     * travel; a knob's dial and an XY pad's field large enough to take a
     * finger. A board, a drawing, a table and an empty shape always do.
     */
    const SLIDER_GROOVE = 24;
    const SLIDER_THUMB = 14;
    /** The least a knob's dial or an XY pad's field may be, each way. */
    const LEAST_DIAL = 40;
    /** The room `card`'s value leaves at its edges, its inner trim, as the canvas's style gives it: 8 pixels all round. */
    const edgeRoom = (_card: Card, _width: number, _height: number): { x: number; y: number } => ({ x: INNER_TRIM, y: INNER_TRIM });
    /** What each shape being stretched holds, laid out on one line: its width, a line's height, its font size and whether it never wraps. */
    const measures = new Map<string, { whole: number; line: number; em: number; nowrap: boolean }>();
    const roomForContent = (card: Card, element: HTMLElement, width: number, height: number): boolean => {
        const kind = card.cell?.kind;
        if (!card.cell || kind === 'board' || kind === 'table' || card.line) return true;
        const text = element.querySelector<HTMLElement>('.card-text');
        const value = text?.querySelector<HTMLElement>('.card-cell-value');
        if (!text || !value) return true;
        // The room an outline holds grows and shrinks with its box: a rectangle's is the whole box.
        // Both are read as the shape is drawn now, which a drag has already stretched.
        const { x: edgeX, y: edgeY } = edgeRoom(card, width, height);
        const roomX = width * (text.offsetWidth / Math.max(element.offsetWidth, 1)) - 2 * edgeX;
        const roomY = height * (text.offsetHeight / Math.max(element.offsetHeight, 1)) - 2 * edgeY;
        if (kind === 'knob' || kind === 'pad') return roomX >= LEAST_DIAL && roomY >= LEAST_DIAL;
        if (kind === 'slider') {
            const control = value.querySelector<HTMLElement>('.card-range');
            const written = control?.querySelector<HTMLElement>('.card-range-value');
            if (!control || !written) return true;
            const style = getComputedStyle(control);
            const gap = parseFloat(style.columnGap) || 0;
            const valueWidth = Math.max(written.scrollWidth, parseFloat(getComputedStyle(written).minWidth) || 0);
            const line = written.offsetHeight || parseFloat(style.fontSize) * 1.25;
            return width >= height
                ? roomX >= valueWidth + gap + SLIDER_THUMB + SLIDER_GROOVE && roomY >= SLIDER_THUMB
                : roomX >= Math.max(valueWidth, SLIDER_THUMB) && roomY >= line + gap + SLIDER_THUMB + SLIDER_GROOVE;
        }
        if ((value.textContent ?? '').trim() === '' && value.childElementCount === 0) return true;
        // What it holds, laid out on one line, unseen: measured once a drag.
        let measured = measures.get(card.id);
        if (!measured) {
            const probe = value.cloneNode(true) as HTMLElement;
            Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', whiteSpace: 'nowrap', width: 'max-content', maxWidth: 'none', maxHeight: 'none' });
            text.append(probe);
            const style = getComputedStyle(value);
            const em = parseFloat(style.fontSize) || 12;
            // A line is read by its capitals' height: the room over and under them may run into the edge room.
            measured = { whole: probe.offsetWidth, line: Math.max(probe.offsetHeight, em * 1.25), em, nowrap: style.whiteSpace.startsWith('nowrap') || element.querySelector('.card-cell.is-number') !== null };
            probe.remove();
            measures.set(card.id, measured);
        }
        const { whole, line, em, nowrap } = measured;
        if (nowrap) {
            // A number gives up digits down to three, with its mark: about four characters.
            const least = element.querySelector('.card-cell.is-number') ? Math.min(whole, 2.6 * em) : whole;
            return roomX >= least && roomY >= 0.75 * em;
        }
        // Words wrap onto as many lines as the width leaves; each line is a line's height.
        if (roomX < Math.min(whole, 2 * em)) return false;
        return roomY >= (Math.ceil(whole / Math.max(roomX, 1)) - 1) * line + 0.75 * em;
    };
    const startResize = (event: PointerEvent, card: Card, at: Handle): void => {
        if (using) return;
        /** A shape refused to be made too small to read, said once the drag ends. */
        let cramped: string | null = null;
        measures.clear();
        const cards = picked.has(card.id) && picked.size > 1 ? chosenCards() : [card];
        const shapes = cards.flatMap((each) => {
            const element = surface.querySelector<HTMLElement>(`.card[data-card="${each.id}"]`);
            return element ? [{ card: each, element, before: cardRect(each), shaped: cardRect(each), bound: roomOf(each), inside: all.filter((child) => child.parent === each.id && !child.line) }] : [];
        });
        if (shapes.length === 0) return;
        const from = surfacePoint(event);
        // A shape is not stretched past the inner trim of what it lies in.
        const all = sheet().children;
        for (const shape of shapes) shape.element.classList.add('is-resizing');
        follow(event, (move) => {
            const to = surfacePoint(move);
            // Every shape's edges move by the same whole number of squares.
            const dx = Math.round((to.x - from.x) / SQUARE) * SQUARE;
            const dy = Math.round((to.y - from.y) / SQUARE) * SQUARE;
            for (const shape of shapes) {
                const { before, bound } = shape;
                // Nor so small that a shape inside it falls out of its inner trim.
                const holdsInside = (box: Rect): boolean => shape.inside.every((child) => rectHolds(innerTrim(box), cardRect(child)));
                let left = before.x;
                let top = before.y;
                let right = before.x + before.width;
                let bottom = before.y + before.height;
                const [farX, farY] = [bound.x + bound.width, bound.y + bound.height];
                if (at.includes('w')) left = Math.min(Math.max(Math.min(bound.x, left), before.x + dx), right - SQUARE);
                if (at.includes('e')) right = Math.max(Math.min(right + dx, Math.max(farX, right)), left + SQUARE);
                if (at.includes('n')) top = Math.min(Math.max(Math.min(bound.y, top), before.y + dy), bottom - SQUARE);
                if (at.includes('s')) bottom = Math.max(Math.min(bottom + dy, Math.max(farY, bottom)), top + SQUARE);
                if (move.shiftKey) {
                    // With Shift held a shape is stretched in steps of the silver ratio: a square or a 1 : √2 rectangle, its sides from 8·√2ⁿ, the step nearest the pointer, the corner or edge across from the handle staying put; a step too small to read what it holds gives way to the next one up, and one past the page's edge to the next one down.
                    const fitted = (size: { rows: number; columns: number }) => {
                        const width = size.columns * SQUARE;
                        const height = size.rows * SQUARE;
                        const x = at.includes('w') ? before.x + before.width - width : before.x;
                        const y = at.includes('n') ? before.y + before.height - height : before.y;
                        return { x, y, width, height };
                    };
                    const onPage = (box: { x: number; y: number; width: number; height: number }) =>
                        box.x >= Math.min(bound.x, before.x) && box.y >= Math.min(bound.y, before.y) &&
                        box.x + box.width <= Math.max(bound.x + bound.width, before.x + before.width) && box.y + box.height <= Math.max(bound.y + bound.height, before.y + before.height);
                    let step = 0;
                    let box = fitted(silverSize((right - left) / SQUARE, (bottom - top) / SQUARE));
                    while (step < 24 && !(roomForContent(shape.card, shape.element, box.width, box.height) && holdsInside(box))) {
                        cramped = shape.card.name;
                        box = fitted(silverSize((right - left) / SQUARE, (bottom - top) / SQUARE, ++step));
                    }
                    while (!onPage(box) && step > -24) {
                        const smaller = fitted(silverSize((right - left) / SQUARE, (bottom - top) / SQUARE, --step));
                        if (smaller.width === box.width && smaller.height === box.height) break;
                        box = smaller;
                    }
                    shape.shaped = onPage(box) ? box : before;
                    continue;
                }
                // No shape is made too small to read what it holds: each edge dragged stops a square at a time short of where it was asked, at the least size that holds it.
                // One already too small is not made smaller still, but may be stretched.
                const toward = (from: number, to: number): number => (from < to ? Math.min(from + SQUARE, to) : Math.max(from - SQUARE, to));
                while ((right - left < before.width || bottom - top < before.height) &&
                    !(roomForContent(shape.card, shape.element, right - left, bottom - top) && holdsInside({ x: left, y: top, width: right - left, height: bottom - top }))) {
                    cramped = shape.card.name;
                    left = toward(left, before.x);
                    top = toward(top, before.y);
                    right = toward(right, before.x + before.width);
                    bottom = toward(bottom, before.y + before.height);
                }
                shape.shaped = { x: left, y: top, width: right - left, height: bottom - top };
            }
            for (const shape of shapes) placeElement(shape.element, shape.shaped);
            followLines(new Map(shapes.map(({ card: each, shaped }) =>
                [each.id, { ...each, x: shaped.x, y: shaped.y, rows: shaped.height / SQUARE, columns: shaped.width / SQUARE }])));
        }, () => {
            for (const shape of shapes) shape.element.classList.remove('is-resizing');
            if (cramped !== null) toast(`${cramped} stays large enough to read what it holds, with the room at its edges`);
            const same = (a: { x: number; y: number; width: number; height: number }, b: typeof a): boolean =>
                a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
            if (shapes.every((shape) => same(shape.shaped, shape.before))) return;
            for (const shape of shapes) {
                shape.card.x = shape.shaped.x;
                shape.card.y = shape.shaped.y;
                resizeCard(shape.card, shape.shaped.height / SQUARE, shape.shaped.width / SQUARE);
            }
            draw();
            onChanged();
        });
    };

    /**
     * A drag over the empty canvas draws a box and chooses the cards wholly
     * inside it, with either button, as a drawing program does; a click there
     * with the left button chooses nothing, and with the right opens the
     * menu there. A touch held long starts one too, and lifted in place it
     * does `still` instead.
     */
    const startBand = (event: PointerEvent, still?: () => void): void => {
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
            if (!band.isConnected) {
                surface.append(band);
                // Choosing several is work on shapes as shapes: no shape's connections show meanwhile.
                paintKashin(undefined);
            }
            Object.assign(band.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, height: `${box.height}px` });
        }, (travelled, last) => {
            band.remove();
            longPressHeld = false;
            if (!travelled && still) {
                still();
            } else if (travelled) {
                const box = boxTo(surfacePoint(last));
                // A group is chosen when all of it is inside.
                // A line is chosen by a click on it alone: a box chooses shapes.
                const inside = sheet().children.filter((card) => !card.line && inOpened(card) && rectHolds(box, cardRect(card)));
                pick(inside.filter((card) => withGroups(sheet().children, [card]).every((member) => inside.includes(member))));
            } else if (event.button === 2) {
                openPressMenu(last.clientX, last.clientY);
            } else {
                select(null);
            }
        });
    };

    surface.addEventListener('dblclick', (event) => {
        if (drawMode) {
            // A double-click while New line is on turns no sheet over.
            event.stopImmediatePropagation();
            return;
        }
        // A double-click on an input's own control has used it twice already.
        if ((event.target as HTMLElement).closest('.card-check, .card-drop, .card-button, .card-square, .card-range') || cellUnder(event.clientX, event.clientY)?.card.cell?.kind === 'dropdown') return;
        if (cellUnder(event.clientX, event.clientY)) startEdit();
    });

    // ── Drawing lines ────────────────────────────────────────────────────────
    // New line takes two shapes, one press on each (or a drag from one to
    // the other), and joins them with a line, as a line only joins two
    // shapes, and two shapes are joined by one line at most.
    /** The radius of the mark on the shape a new line starts from. */
    const LINE_MARK = 5;
    /** Whether New line is on, waiting for the shapes a line joins. */
    let drawMode = false;
    let drawing: { readonly preview: SVGSVGElement } | null = null;
    /** The shape a new line starts from, once pressed. */
    let lineFrom: Card | null = null;
    const startDrawing = (): void => {
        editor?.blur();
        if (picked.size > 0 || selection) select(null);
        drawMode = true;
        root.classList.add('is-drawing');
        toast('Press the shape the line starts from, then the shape it goes to (or drag from one to the other). Escape stops.');
        scroller.focus({ preventScroll: true });
    };
    const stopDrawing = (): void => {
        drawMode = false;
        root.classList.remove('is-drawing');
        drawing?.preview.remove();
        drawing = null;
        lineFrom = null;
    };
    /** A point on the page: a point beside it is taken to its edge. */
    const onPagePoint = ({ x, y }: { x: number; y: number }): Point => {
        const { width, height } = page();
        return [Math.min(Math.max(0, x), width), Math.min(Math.max(0, y), height)];
    };
    /** The middle of `card`'s box, where a new line's preview starts. */
    const cardMiddle = (card: Card): Point => {
        const box = cardRect(card);
        return [box.x + box.width / 2, box.y + box.height / 2];
    };
    /** Shows the line from the shape it starts from to `pointer`, its end filled over a shape it may join. */
    const paintLinePreview = (pointer: Point): void => {
        if (!lineFrom) return;
        if (!drawing) {
            const preview = document.createElementNS(SVG, 'svg');
            preview.setAttribute('class', 'canvas-stroke');
            preview.setAttribute('aria-hidden', 'true');
            drawing = { preview };
        }
        const { width, height } = page();
        drawing.preview.setAttribute('width', String(width));
        drawing.preview.setAttribute('height', String(height));
        const [x, y] = cardMiddle(lineFrom);
        const under = shapeAt(pointer);
        drawing.preview.classList.toggle('is-closing', !!under && under !== lineFrom);
        drawing.preview.innerHTML = `<polyline points="${x},${y} ${pointer[0]},${pointer[1]}"/><circle cx="${x}" cy="${y}" r="${LINE_MARK}"/>`;
        if (!drawing.preview.isConnected) surface.append(drawing.preview);
    };
    /** A press while New line is on: the first shape pressed starts the line, the second ends it. */
    const drawPress = (event: PointerEvent): void => {
        event.preventDefault();
        scroller.focus({ preventScroll: true });
        if (event.button === 2) {
            follow(event, () => {}, () => {
                stopDrawing();
                toast('');
            });
            return;
        }
        const at = onPagePoint(surfacePoint(event));
        const shape = shapeAt(at);
        if (!lineFrom) {
            if (!shape) {
                toast('Press a shape: a line only joins two shapes. Escape stops.');
                return;
            }
            lineFrom = shape;
            paintLinePreview(at);
            toast(`From ${shape.name}: now press the shape the line goes to. Escape stops.`);
        }
        const from = lineFrom;
        follow(event, (move) => {
            if (lineFrom === from) paintLinePreview(onPagePoint(surfacePoint(move)));
        }, (travelled, last) => {
            if (lineFrom !== from) return;
            // Let go on the shape it was pressed on, the line waits for its second shape.
            const to = shapeAt(onPagePoint(surfacePoint(travelled ? last : event)));
            if (!to || to === from) {
                if (shape && shape !== from) return;
                if (travelled && !to) toast(`A line only joins two shapes: press the shape it goes to from ${from.name}. Escape stops.`);
                return;
            }
            stopDrawing();
            const line = joinWithLine(from, to);
            if (!line) return;
            toast(`Joined ${from.name} and ${to.name} with a line. ${LINE_ONLY}`);
            select({ cardId: line.id });
        });
    };
    scroller.addEventListener('pointermove', (event) => {
        if (drawMode && lineFrom && event.buttons === 0) paintLinePreview(onPagePoint(surfacePoint(event)));
    });
    /** The shape in front at `point` on the canvas, lines aside, its edge taken a few pixels wide. */
    const shapeAt = (point: Point): Card | undefined =>
        [...shownCards()].reverse().find((card) => !card.line && onRings(point, pixelRings(card), 6));
    /**
     * Joins the shapes `from` and `to` with a new line, laid between them,
     * unless a line already joins them, as two shapes are joined by one
     * line at most; answers the line, or null.
     */
    const joinWithLine = (from: Card, to: Card): Card | null => {
        const joined = sheet().children.some((card) => card.line &&
            ((card.line.from === from.id && card.line.to === to.id) || (card.line.from === to.id && card.line.to === from.id)));
        if (joined) {
            toast(`${from.name} and ${to.name} are already joined by a line: two shapes are joined by one line at most.`);
            return null;
        }
        const line: Card = {
            id: makeId(), name: '', x: from.x, y: from.y, rows: 1, columns: 1, corners: 4, align: DEFAULT_ALIGN, cell: null,
            style: { ...DEFAULT_STYLE, fill: 'none', line: 'grey-2' },
            line: { points: [[0, 0], [1, 1]], arrows: 'none', from: from.id, to: to.id }
        };
        routeLine(line, [...sheet().children, line]);
        // A line lies behind every shape, as it only shows how they stand.
        sheet().children = [line, ...sheet().children];
        draw();
        onChanged();
        return line;
    };
    /** Joins the two chosen shapes with a line. */
    const joinChosen = (): void => {
        const shapes = chosenCards().filter((card) => !card.line);
        if (shapes.length !== 2) {
            toast('Choose two shapes to join them with a line.');
            return;
        }
        if (joinWithLine(shapes[0]!, shapes[1]!)) toast(`Joined ${shapes[0]!.name} and ${shapes[1]!.name} with a line. ${LINE_ONLY}`);
    };

    // ── Moving cards ─────────────────────────────────────────────────────────
    /** Why a line is not moved, turned or arranged as a shape is. */
    const LINE_STAYS = 'A line is not moved: it is drawn between the two shapes it joins, and follows them. To join other shapes, delete it and make a new line.';
    /**
     * Lays again, and draws again, every line on a shape of `standIns` (each
     * a shape as it is while being moved or stretched), so a line follows
     * the shapes it joins as the pointer moves, not only when they are put
     * down; a line moving with them moves as they do; and so do the chosen
     * shape's connections.
     */
    const followLines = (standIns: ReadonlyMap<string, Card>): void => {
        const cards = sheet().children.map((card) => standIns.get(card.id) ?? card);
        if (linkRuns.length > 0) paintLinks(standIns);
        for (const line of sheet().children) {
            const own = line.line;
            if (!own || standIns.has(line.id)) continue;
            if (!(own.from && standIns.has(own.from)) && !(own.to && standIns.has(own.to))) continue;
            if (!routeLine(line, cards)) continue;
            const was = surface.querySelector<HTMLElement>(`.card[data-card="${line.id}"]`);
            if (!was) continue;
            const element = cardElement(line);
            was.replaceWith(element);
            drawn.set(line.id, { element, key: drawnKey(line) });
        }
    };
    /**
     * Starts moving `cards` together, `lead` taken at (`startX`, `startY`):
     * the answer follows the pointer with each move it is given and puts the
     * cards down when given `null`. The lead comes to rest on the grid, and
     * the rest keep their places beside it. Let go over other cards, they
     * lie over them, in front, as they were while moving.
     */
    const startMove = (chosen: readonly Card[], lead: Card, startX: number, startY: number): ((move: PointerEvent | null) => void) => {
        // A shape carries every shape inside it; one inside a chosen shape is not moved twice.
        const cards = withDescendants(chosen.filter((card) => !ancestorsOf(card, sheet().children).some((above) => chosen.includes(above))), sheet().children).filter((card) => !card.line);
        const origins = cards.map((card) => ({ x: card.x, y: card.y }));
        const elements = cards.map((card) => surface.querySelector<HTMLElement>(`.card[data-card="${card.id}"]`));
        for (const element of elements) element?.classList.add('is-moving');
        // No card goes past the inner trim of what it lies in, the page or the shape it is inside (one past it already may stay, or come back in).
        const outermost = cards.filter((card) => !ancestorsOf(card, sheet().children).some((above) => cards.includes(above)));
        const range = outermost.reduce((both, card) => {
            const room = roomOf(card);
            const box = cardRect(card);
            const low = { x: room.x - box.x, y: room.y - box.y };
            const high = { x: room.x + room.width - box.x - box.width, y: room.y + room.height - box.y - box.height };
            return {
                low: { x: Math.max(both.low.x, Math.min(low.x, 0)), y: Math.max(both.low.y, Math.min(low.y, 0)) },
                high: { x: Math.min(both.high.x, Math.max(high.x, 0)), y: Math.min(both.high.y, Math.max(high.y, 0)) }
            };
        }, { low: { x: -Infinity, y: -Infinity }, high: { x: Infinity, y: Infinity } });
        let shift = { x: 0, y: 0 };
        return (move: PointerEvent | null): void => {
            if (move) {
                const at = snapRect({ ...cardRect(lead), x: lead.x + (move.clientX - startX) / zoom, y: lead.y + (move.clientY - startY) / zoom }, gridAt());
                shift = {
                    x: Math.max(range.low.x, Math.min(at.x - lead.x, range.high.x)),
                    y: Math.max(range.low.y, Math.min(at.y - lead.y, range.high.y))
                };
                elements.forEach((element, index) => {
                    if (!element) return;
                    element.style.left = `${origins[index]!.x + shift.x}px`;
                    element.style.top = `${origins[index]!.y + shift.y}px`;
                });
                followLines(new Map(cards.map((card, index) => [card.id, { ...card, x: origins[index]!.x + shift.x, y: origins[index]!.y + shift.y }])));
                return;
            }
            for (const element of elements) element?.classList.remove('is-moving');
            if (shift.x === 0 && shift.y === 0) return;
            cards.forEach((card, index) => {
                card.x = origins[index]!.x + shift.x;
                card.y = origins[index]!.y + shift.y;
            });
            sizeSurface();
            paintOverlaps();
            onChanged();
        };
    };

    // ── Arranging cards ──────────────────────────────────────────────────────
    /** Arranges the chosen cards; they may come to lie over others. */
    const arranged = (arrange: () => boolean): void => {
        if (arrangeOnPage(sheet().children, arrange) === 'unchanged') return;
        toast('');
        draw();
        onChanged();
    };
    /**
     * The chosen shapes as an arrangement moves them: a group as one, by the
     * box that holds it, and each shape not grouped alone; a shape fixed to
     * the canvas, or a group holding one, stays where it is.
     */
    const movingUnits = (): { unit: Card; members: Card[] }[] => {
        const units = new Map<string, Card[]>();
        for (const card of chosenCards()) {
            // A line is not arranged: it is drawn between its shapes.
            if (card.line) continue;
            const key = outerGroup(card) ?? card.id;
            units.set(key, [...(units.get(key) ?? []), card]);
        }
        return [...units.values()].map((members) => {
            const rects = members.map(cardRect);
            const x = Math.min(...rects.map((r) => r.x));
            const y = Math.min(...rects.map((r) => r.y));
            const columns = Math.round((Math.max(...rects.map((r) => r.x + r.width)) - x) / SQUARE);
            const rows = Math.round((Math.max(...rects.map((r) => r.y + r.height)) - y) / SQUARE);
            return { unit: { ...members[0]!, x, y, rows, columns }, members };
        });
    };
    /** Runs `arrange` over the chosen shapes as units, moving each unit's shapes together. */
    const arrangeUnits = (least: number, arrange: (units: Card[]) => boolean, refusal: string): void => {
        const units = movingUnits();
        if (units.length < least) {
            toast(refusal);
            return;
        }
        arranged(() => {
            const before = units.map(({ unit }) => ({ x: unit.x, y: unit.y }));
            if (!arrange(units.map(({ unit }) => unit))) return false;
            units.forEach(({ unit, members }, index) => {
                const dx = unit.x - before[index]!.x;
                const dy = unit.y - before[index]!.y;
                for (const card of members) {
                    card.x += dx;
                    card.y += dy;
                }
            });
            return true;
        });
    };
    const align = (how: Alignment): void =>
        arrangeUnits(2, (units) => alignCards(units, how),
            'Choose two or more shapes or groups to align: drag a box around them on the empty canvas, or Ctrl+click each.');
    const distribute = (axis: 'horizontal' | 'vertical'): void =>
        arrangeUnits(3, (units) => distributeCards(units, axis),
            'Choose three or more shapes or groups to space evenly: drag a box around them on the empty canvas, or Ctrl+click each.');
    /** Moves the chosen shapes in front of or behind others, as a drawing program does; one undo puts them back. */
    // ── Shapes inside shapes ────────────────────────────────────────────────
    /**
     * The shape the chosen shapes would be put into: of several, the one
     * whose box holds all the others; of one, the smallest shape of the
     * sheet whose box holds it, other than the one it is in already. None
     * where no shape holds them, or where it lies inside one of them.
     */
    const containerFor = (cards: readonly Card[]): Card | null => {
        const shapes = cards.filter((card) => !card.line);
        const all = sheet().children;
        // A shape holds another within its inner trim, as the page does.
        const holds = (outer: Card, inner: Card): boolean => outer !== inner && rectHolds(innerTrim(cardRect(outer)), cardRect(inner));
        const fits = (into: Card, those: readonly Card[]): boolean =>
            those.length > 0 && those.every((card) => holds(into, card) && card.parent !== into.id && !ancestorsOf(into, all).includes(card));
        if (shapes.length >= 2) {
            const into = shapes.find((each) => shapes.every((card) => card === each || holds(each, card)));
            const rest = shapes.filter((card) => card !== into && !ancestorsOf(card, all).some((above) => shapes.includes(above)));
            return into && fits(into, rest) ? into : null;
        }
        if (shapes.length !== 1) return null;
        const card = shapes[0]!;
        const area = (each: Card): number => each.rows * each.columns;
        const around = all.filter((each) => !each.line && fits(each, [card])).sort((a, b) => area(a) - area(b));
        return around[0] ?? null;
    };
    const putInto = (into: Card): void => {
        const all = sheet().children;
        const shapes = chosenCards().filter((card) => !card.line && card !== into && !ancestorsOf(card, all).some((above) => above !== into && chosenCards().includes(above)));
        if (shapes.length === 0) return;
        for (const card of shapes) card.parent = into.id;
        selection = null;
        picked = new Set(shapes.map((card) => card.id));
        toast(`Put ${shapes.map((card) => card.name).join(', ')} into ${into.name}.`);
        linked = null;
        onChanged();
        draw();
        recompute();
    };
    const takeOut = (): void => {
        const all = sheet().children;
        const shapes = chosenCards().filter((card) => !card.line && card.parent !== undefined);
        if (shapes.length === 0) return;
        for (const card of shapes) {
            const above = parentOf(card, all);
            if (above?.parent !== undefined) card.parent = above.parent;
            else delete card.parent;
        }
        toast(`Took ${shapes.map((card) => card.name).join(', ')} out.`);
        linked = null;
        onChanged();
        draw();
        recompute();
    };
    const restack = (how: Restack): void => {
        if (!restackCards(sheet().children, chosenCards(), how)) {
            toast(how === 'forward' ? 'Nothing lies over the chosen shapes to bring them in front of.'
                : how === 'backward' ? 'Nothing lies under the chosen shapes to send them behind.'
                    : '');
            return;
        }
        toast('');
        draw();
        onChanged();
    };
    // ── Turning, grouping, fixing and joining ───────────────────────────────
    /**
     * Turns or flips the chosen shapes together, as a drawing program does;
     * refused, every shape staying as it was, where one would then run past
     * the page's edge.
     */
    const turn = (how: Turn): void => {
        // A line is not turned: it is drawn between its shapes.
        const chosen = chosenCards().filter((card) => !card.line);
        const cards = chosen;
        if (chosen.length === 0 && chosenCards().length > 0) toast(LINE_STAYS);
        if (cards.length === 0) return;
        const before = cards.map((card) => ({ x: card.x, y: card.y, rows: card.rows, columns: card.columns, path: card.path, line: card.line }));
        if (!turnCards(cards, how)) return;
        if (!cards.every((card) => rectHolds(roomOf(card), cardRect(card)))) {
            cards.forEach((card, index) => {
                const was = before[index]!;
                Object.assign(card, { x: was.x, y: was.y, rows: was.rows, columns: was.columns });
                if (was.path) card.path = was.path;
                else delete card.path;
                if (was.line) card.line = was.line;
            });
            toast('Shapes stay on the page: turned, one would run past its edge.');
            return;
        }
        if (cards.length === chosen.length) toast('');
        draw();
        onChanged();
    };
    /**
     * Makes `card`'s formula a Word of its language's shared code named
     * `name` (W-04): the shapes it reads become the Word's parameters, in the
     * order the formula first reads them, the definition goes at the end of
     * the shared code, and the formula becomes a call of it, reading the
     * same shapes. Kept only when the shape's value comes out the same,
     * as one change undone as any is; otherwise all is put back, saying why.
     */
    const makeWord = (card: Card, name: string): string | null => {
        const written = guestOf(cardScope(card));
        const language = written.name;
        const text = card.cell?.kind === 'formula' ? card.cell.text : '';
        const before = values.get(card.id);
        if (!written.wordOf || text.trim() === '') return `${card.name} has no formula to make a Word of.`;
        if (!before || before.error !== undefined) return `${card.name}'s formula is in error: put it right first, so the Word can be checked against its value.`;
        if (!/^[^\s'"[\]{}#.]+$/u.test(name) || /^[\d+-]/u.test(name) || name.startsWith('_')) return `'${name}' cannot name a Word: one word, not starting with a digit, a sign or _ , with no quote, bracket, # or dot.`;
        if (written.reserved(name)) return `${name} already means something in ${language}, or the shared code defines it: choose another name.`;
        const clash = [...sheets, ...bookCards(sheets)].find((each) => each.name.toUpperCase() === name.toUpperCase());
        if (clash) return `${clash.name} is already a ${sheets.includes(clash as Sheet) ? 'sheet' : 'shape'}'s name: choose another for the Word.`;
        const read = written.read(text);
        if (isGuestError(read)) return `${card.name}'s formula cannot be read: ${read.error}`;
        // Each reference, a shape of its own sheet or of another (`Stock.onhand`), becomes a parameter named as the shape.
        const params: string[] = [];
        const replacements = new Map<string, string>();
        for (const reference of read.names) {
            const [sheetName, shapeName] = reference.includes('.') ? reference.split('.', 2) as [string, string] : [sheetOf(card).name, reference];
            const shape = sheetNamed(sheetName)?.children.find((each) => !each.line && each.name.toUpperCase() === shapeName.toUpperCase());
            if (!shape) return `${card.name}'s formula reads ${reference}, which is no shape: put it right first.`;
            let param = shapeName;
            for (let n = 2; params.some((each) => each.toUpperCase() === param.toUpperCase()); n += 1) param = `${shapeName}${n}`;
            params.push(param);
            if (param !== reference) replacements.set(reference.toUpperCase(), param);
        }
        const word = written.wordOf(written.rename(text, replacements), name, params);
        const library = libraries.get(language) ?? '';
        const reads = read.names.length > 0 ? ` (${read.names.join(' ')})` : '';
        const code = `${library.trimEnd()}${library.trim() === '' ? '' : '\n\n'}# ${name}: made from ${sheetOf(card).name}.${card.name}'s formula${reads}\n${word.code}\n`;
        const putBack = (): void => {
            libraries.set(language, library);
            applyLibrary(language);
            if (card.cell) card.cell = { ...card.cell, text };
            unpainted.add(card.id);
            engine.reset();
            recompute();
        };
        libraries.set(language, code);
        const problem = applyLibrary(language);
        if (problem !== null) {
            putBack();
            return `The Word could not be defined: ${problem}`;
        }
        card.cell = { ...card.cell!, text: word.call(read.names) };
        unpainted.add(card.id);
        engine.reset();
        recompute((results) => {
            const after = results.get(card.id);
            if (after?.value === undefined || !sameValue(after.value, before.value)) {
                putBack();
                toast(`${name} did not give ${card.name} the same value${after?.error ? ` (${after.error})` : ''}; its formula and the shared code are as they were.`);
                return;
            }
            const field = document.getElementById('sheet-back-shared-code');
            if (field instanceof HTMLTextAreaElement && guest().name === language) field.value = code;
            onChanged();
            draw();
            toast(`${card.name} now calls ${name}, defined at the end of the shared code (${language}), with the same value. Undo (Ctrl+Z) puts its formula back.`);
        });
        return null;
    };
    /** A dialog naming the Word `card`'s formula is made into. */
    const wordDialog = (card: Card): SideMenu => (close) => {
        const dialog = el('div', 'canvas-choices is-rules');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-label', 'Make a Word of this formula');
        const status = el('div', 'canvas-rule-status');
        const input = el('input', 'canvas-rule-when');
        input.type = 'text';
        input.spellcheck = false;
        input.autocomplete = 'off';
        const written = guestOf(cardScope(card));
        let suggested = `${card.name.toUpperCase()}-OF`;
        for (let n = 2; written.reserved(suggested); n += 1) suggested = `${card.name.toUpperCase()}-OF${n}`;
        input.value = suggested;
        input.setAttribute('aria-label', 'The Word\'s name');
        const apply = (): void => {
            const problem = makeWord(card, input.value.trim());
            if (problem !== null) {
                status.textContent = problem;
                status.classList.add('is-error');
                return;
            }
            close();
        };
        input.addEventListener('keydown', (event) => {
            if (composing(event)) return;
            if (event.key === 'Enter') {
                event.preventDefault();
                apply();
            }
            if (event.key !== 'Escape') event.stopPropagation();
        });
        const button = el('button', 'canvas-rule-add', 'Make Word');
        button.type = 'button';
        button.addEventListener('click', apply);
        const fields = el('div', 'canvas-check-fields');
        fields.append(input, button, status);
        dialog.append(el('p', 'canvas-rules-note', `The formula goes into the shared code (${written.name}) as a Word of this name, the shapes it reads becoming what the Word is given, and ${card.name} calls it instead. Kept only if ${card.name}'s value stays the same`), fields);
        window.setTimeout(() => input.select(), 0);
        return dialog;
    };
    /** A dialog for turning the chosen shapes by any angle, in degrees clockwise. */
    const angleDialog = (): SideMenu => (close) => {
        const dialog = el('div', 'canvas-choices is-rules');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-label', 'Turn by an angle');
        const status = el('div', 'canvas-rule-status');
        const input = el('input', 'canvas-rule-when');
        input.type = 'text';
        input.inputMode = 'decimal';
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.value = '15';
        input.setAttribute('aria-label', 'Degrees clockwise');
        const apply = (): void => {
            const degrees = Number(input.value.trim());
            if (input.value.trim() === '' || !Number.isFinite(degrees) || Math.abs(degrees) > 3600) {
                status.textContent = 'An angle is a number of degrees, clockwise; a negative one turns the other way';
                status.classList.add('is-error');
                return;
            }
            close();
            turn({ degrees });
        };
        input.addEventListener('keydown', (event) => {
            if (composing(event)) return;
            if (event.key === 'Enter') {
                event.preventDefault();
                apply();
            }
            if (event.key !== 'Escape') event.stopPropagation();
        });
        const button = el('button', 'canvas-rule-add', 'Turn');
        button.type = 'button';
        button.addEventListener('click', apply);
        const fields = el('div', 'canvas-check-fields');
        fields.append(input, button, status);
        dialog.append(el('p', 'canvas-rules-note', 'Degrees, clockwise. The outline turns and its box stays upright, so its handles still stretch it; its value is always read upright'), fields);
        window.setTimeout(() => input.select(), 0);
        return dialog;
    };
    /** Makes the chosen shapes one group, or takes them out of their outermost group. */
    const group = (together: boolean): void => {
        const cards = chosenCards();
        if (together) {
            const id = `g${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
            if (!groupCards(cards, id)) {
                toast(cards.length < 2 ? 'Choose two or more shapes to group: drag a box around them, or Ctrl+click each.' : 'They are one group already.');
                return;
            }
            toast(`Grouped ${cards.length} shapes: a click takes them together, a second click one alone.`);
        } else if (!ungroupCards(cards)) {
            toast('No chosen shape is in a group.');
            return;
        } else {
            toast('');
        }
        draw();
        onChanged();
    };
    /**
     * Joins the chosen shapes into one, as an image editor joins paths: the
     * one furthest back takes the joined outline, keeping its name, its
     * contents, its style and its place in the order, and the others are
     * deleted (a formula that read one says so, and a line on one lets go).
     */
    const join = (how: Join): void => {
        const cards = chosenCards().filter((card) => !card.line);
        if (cards.length < 2) {
            toast('Choose two or more shapes laid over one another to join them.');
            return;
        }
        const joined = joinOutlines(cards, how);
        if (!joined) {
            toast(how === 'intersect' ? 'The chosen shapes have no part where they all overlap.' : 'Joined that way, nothing is left.');
            return;
        }
        const [kept, ...gone] = cards as [Card, ...Card[]];
        Object.assign(kept, { x: joined.x, y: joined.y, rows: joined.rows, columns: joined.columns, path: joined.rings });
        sheet().children = sheet().children.filter((card) => !gone.includes(card));
        for (const card of gone) deleted.set(card.name.toUpperCase(), 'shape');
        selection = { cardId: kept.id };
        picked = new Set();
        toast(`Joined into ${kept.name}; ${gone.map((card) => card.name).join(', ')} ${gone.length === 1 ? 'is' : 'are'} gone.`);
        draw();
        changed();
    };
    /** Gives the chosen lines arrowheads at the ends `arrows` names. */
    const setArrows = (arrows: Arrows): void => {
        let changedAny = false;
        for (const card of chosenCards()) {
            if (!card.line || card.line.arrows === arrows) continue;
            card.line = { ...card.line, arrows };
            changedAny = true;
        }
        if (!changedAny) return;
        draw();
        onChanged();
    };
    /** The shape menu's entries for turning, grouping, fixing, joining and arrowheads. */
    const drawingEntries = (): MenuEntry[] => {
        const cards = chosenCards();
        const entries: MenuEntry[] = [{
            label: 'Turn',
            side: [
                { label: 'Turn right 90°', run: () => turn({ degrees: 90 }) },
                { label: 'Turn left 90°', run: () => turn({ degrees: -90 }) },
                { label: 'Turn 180°', run: () => turn({ degrees: 180 }) },
                { label: 'By an angle…', side: angleDialog() },
                'separator',
                { label: 'Flip left to right', run: () => turn({ flip: 'horizontal' }) },
                { label: 'Flip top to bottom', run: () => turn({ flip: 'vertical' }) }
            ]
        }];
        const shapes = cards.filter((card) => !card.line);
        if (shapes.length >= 2) {
            entries.push({
                label: 'Join shapes',
                title: 'The shape furthest back takes the joined outline; the others are deleted',
                side: JOINS.map((how): MenuEntry => ({ label: JOIN_NAMES[how], run: () => join(how) }))
            });
        }
        const lines = cards.filter((card) => card.line);
        if (lines.length > 0) {
            const own = new Set(lines.map((card) => card.line!.arrows));
            entries.push({
                label: 'Arrowheads',
                detail: el('span', undefined, own.size === 1 ? ARROW_NAMES[[...own][0]!] : ''),
                side: ARROWS.map((arrows): MenuEntry => ({ label: own.size === 1 && own.has(arrows) ? `${ARROW_NAMES[arrows]} ✓` : ARROW_NAMES[arrows], run: () => setArrows(arrows) }))
            });
        }
        const into = containerFor(cards);
        if (into) {
            entries.push({
                label: `Put into ${into.name}`,
                title: `Puts the chosen shapes inside ${into.name}: they move with it, are seen only within it, and are written in its language`,
                run: () => putInto(into)
            });
        }
        const inside = cards.filter((card) => !card.line && card.parent !== undefined);
        if (inside.length > 0) {
            const outer = new Set(inside.map((card) => parentOf(card, sheet().children)?.name));
            entries.push({ label: outer.size === 1 ? `Take out of ${[...outer][0]}` : 'Take out', title: 'Moves the chosen shapes out of the shape they are inside, onto what that shape lies on', run: takeOut });
        }
        const grouped = cards.some((card) => outerGroup(card));
        if (cards.length >= 2) entries.push({ label: 'Group', shortcut: 'Ctrl+G', run: () => group(true) });
        if (grouped) entries.push({ label: 'Ungroup', shortcut: 'Ctrl+Shift+G', run: () => group(false) });
        return entries;
    };

    /**
     * The shape menu, opened by a right-click on a shape (a long press on a
     * touch screen): the chosen shapes' style, then aligning and spacing as
     * far as their count allows, their outline, and deleting them.
     */
    /** A small speaker, for a sound's button. */
    const speakerIcon = (): SVGSVGElement => {
        const svg = document.createElementNS(SVG, 'svg');
        for (const [name, value] of [['width', '12'], ['height', '12'], ['viewBox', '0 0 24 24'], ['fill', 'none'], ['stroke', 'currentColor'], ['stroke-width', '2'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round'], ['aria-hidden', 'true']] as const) {
            svg.setAttribute(name, value);
        }
        const path = document.createElementNS(SVG, 'path');
        path.setAttribute('d', 'M4 9h4l5-4v14l-5-4H4zM17 9a4 4 0 0 1 0 6');
        svg.append(path);
        return svg;
    };

    /**
     * The conditional style of the selected shape, as a dialog beside its
     * menu item: each rule's formula, its look and what it gives now, and a
     * button that adds a rule. A formula is kept as it is written, and the
     * shapes are worked out again, when it is let go or Enter is pressed.
     */
    const rulesDialog = (card: Card): SideMenu => () => {
        const dialog = el('div', 'canvas-choices is-rules');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-label', 'Conditional style');
        const statuses: HTMLElement[] = [];
        /** Says under each rule what its formula gives now. */
        const paintStatus = (): void => {
            const results = extraValues.get(card.id);
            (card.rules ?? []).forEach((rule, index) => {
                const status = statuses[index];
                if (!status) return;
                const result = results?.get(ruleExtra(index));
                status.className = 'canvas-rule-status';
                if (rule.when.trim() === '') status.textContent = 'Write a formula that gives TRUE or FALSE';
                else if (!result) status.textContent = '';
                else if (result.error !== undefined) {
                    status.textContent = result.error;
                    status.classList.add('is-error');
                } else {
                    const now = shortValue(result.value);
                    const holds = result.value.t === 'bool' && result.value.v;
                    status.textContent = holds ? `Now ${now}: applies` : `Now ${now}: does not apply`;
                    if (holds) status.classList.add('is-on');
                }
            });
        };
        /** Sets the rules; `focus` redraws the dialog, then puts the focus there, so Escape still closes it. */
        const setRules = (next: readonly StyleRule[], focus?: string): void => {
            card.rules = next;
            unpainted.add(card.id);
            onChanged();
            recompute(paintStatus);
            if (focus === undefined) return;
            render();
            dialog.querySelector<HTMLElement>(focus)?.focus();
        };
        const example = examples().above(card.name, 100);
        const render = (): void => {
            dialog.replaceChildren();
            statuses.length = 0;
            const note = el('p', 'canvas-rules-note', `The first rule whose formula gives ${RIKYU_BUILDER_NOTATION.true} styles ${card.name}, and a rule's sound plays each time its formula turns ${RIKYU_BUILDER_NOTATION.true}; a formula reads its value as ${card.name}`);
            dialog.append(note);
            const rules = card.rules ?? [];
            rules.forEach((rule, index) => {
                const row = el('div', 'canvas-rule');
                const input = el('input', 'canvas-rule-when');
                input.type = 'text';
                input.spellcheck = false;
                input.autocomplete = 'off';
                input.value = rule.when;
                input.placeholder = example;
                input.setAttribute('aria-label', `Rule ${index + 1} formula`);
                const commit = (): void => {
                    const now = card.rules?.[index];
                    if (!now || now.when === input.value) return;
                    setRules(rules.map((each, at) => (at === index ? { ...each, when: input.value } : each)));
                };
                input.addEventListener('change', commit);
                input.addEventListener('keydown', (event) => {
                    if (composing(event)) return;
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        commit();
                    }
                    // Escape closes the dialog; any other key is the field's.
                    if (event.key !== 'Escape') event.stopPropagation();
                });
                const remove = el('button', 'canvas-rule-remove', '×');
                remove.type = 'button';
                remove.title = 'Remove this rule';
                remove.setAttribute('aria-label', `Remove rule ${index + 1}`);
                remove.addEventListener('click', () => setRules(rules.filter((_, at) => at !== index), '.canvas-rule-add'));
                const looks = el('div', 'canvas-rule-looks');
                for (const look of RULE_LOOKS) {
                    const button = el('button', 'canvas-rule-look', 'Aa');
                    button.type = 'button';
                    button.style.background = cssColor(look.fill);
                    button.style.color = cssColor(look.textColor);
                    const chosen = look.fill === rule.fill && look.textColor === rule.textColor;
                    button.setAttribute('aria-pressed', String(chosen));
                    button.title = `${look.fill.split('-')[0]} ${look.textColor === 'white' ? 'deep' : 'pale'}`;
                    button.addEventListener('click', () => {
                        commit();
                        const now = card.rules ?? [];
                        setRules(now.map((each, at) => (at === index ? { ...each, ...look } : each)), `.canvas-rule:nth-of-type(${index + 1}) [aria-pressed="true"]`);
                    });
                    looks.append(button);
                }
                // Its sound: none, or one of four, each heard when chosen.
                const sounds = el('div', 'canvas-rule-sounds');
                const soundChoices: (RuleSound | undefined)[] = [undefined, ...RULE_SOUNDS];
                for (const sound of soundChoices) {
                    const button = el('button', `canvas-rule-sound${sound ? ` hue-${RULE_SOUND_HUES[sound]}` : ''}`);
                    button.type = 'button';
                    button.append(sound ? speakerIcon() : el('span', undefined, 'None'));
                    if (sound) button.append(el('span', undefined, RULE_SOUND_NAMES[sound]));
                    button.title = sound ? `Play ${RULE_SOUND_NAMES[sound].toLowerCase()} when it turns ${RIKYU_BUILDER_NOTATION.true}` : 'Play no sound';
                    button.setAttribute('aria-pressed', String(rule.sound === sound));
                    button.addEventListener('click', () => {
                        if (sound) playSound(sound);
                        commit();
                        const now = card.rules ?? [];
                        const next = (each: StyleRule): StyleRule => {
                            const { sound: _old, ...rest } = each;
                            return sound ? { ...rest, sound } : rest;
                        };
                        setRules(now.map((each, at) => (at === index ? next(each) : each)), `.canvas-rule:nth-of-type(${index + 1}) .canvas-rule-sound[aria-pressed="true"]`);
                    });
                    sounds.append(button);
                }
                const status = el('div', 'canvas-rule-status');
                statuses.push(status);
                row.append(el('span', 'canvas-rule-number', String(index + 1)), input, remove, looks, sounds, status);
                dialog.append(row);
            });
            const add = el('button', 'canvas-rule-add', 'Add rule');
            add.type = 'button';
            add.addEventListener('click', () => {
                setRules([...(card.rules ?? []), NEW_RULE], `.canvas-rule:nth-of-type(${rules.length + 1}) .canvas-rule-when`);
            });
            dialog.append(add);
            paintStatus();
            // A dialog grown by a rule stays inside the window.
            requestAnimationFrame(() => {
                const box = dialog.getBoundingClientRect();
                if (box.bottom > window.innerHeight - 4) dialog.style.top = `${Math.max(4, window.innerHeight - box.height - 4)}px`;
            });
        };
        render();
        return dialog;
    };

    /**
     * The validation of the selected shape, as a dialog beside its menu
     * item: the formula its value must meet, the message shown when it
     * does not, whether a value that breaks it is refused, and what it says
     * of the value now.
     */
    const checkDialog = (card: Card): SideMenu => () => {
        const dialog = el('div', 'canvas-choices is-rules');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-label', 'Validation');
        const current = (): ValueCheck => card.check ?? { when: '', message: '', refuse: false };
        const status = el('div', 'canvas-rule-status');
        const paintStatus = (): void => {
            const verdict = checkVerdict(card, extraValues.get(card.id));
            status.className = 'canvas-rule-status';
            if (current().when.trim() === '') status.textContent = 'Write a formula that gives TRUE for a good value';
            else if (!verdict) status.textContent = 'The value now meets it';
            else {
                status.textContent = verdict.broken ? `The value now breaks it: ${verdict.message}` : verdict.message;
                status.classList.add('is-error');
            }
            if (!verdict && current().when.trim() !== '') status.classList.add('is-on');
        };
        const setCheck = (next: ValueCheck | undefined): void => {
            if (next) card.check = next;
            else delete card.check;
            unpainted.add(card.id);
            onChanged();
            recompute(paintStatus);
        };
        const field = (value: string, placeholder: string, label: string, mono: boolean, commit: (text: string) => void): HTMLInputElement => {
            const input = el('input', mono ? 'canvas-rule-when' : 'canvas-rule-when is-words');
            input.type = 'text';
            input.spellcheck = !mono;
            input.autocomplete = 'off';
            input.value = value;
            input.placeholder = placeholder;
            input.setAttribute('aria-label', label);
            input.addEventListener('change', () => commit(input.value));
            input.addEventListener('keydown', (event) => {
                if (composing(event)) return;
                if (event.key === 'Enter') {
                    event.preventDefault();
                    commit(input.value);
                }
                if (event.key !== 'Escape') event.stopPropagation();
            });
            return input;
        };
        dialog.append(el('p', 'canvas-rules-note', `${card.name}'s value must meet a formula that reads it as ${card.name}; a value that breaks it is marked at the shape's corner`));
        const when = field(current().when, examples().above(card.name, 0), 'Validation formula', true, (text) => {
            if (text !== current().when) setCheck({ ...current(), when: text });
        });
        const message = field(current().message, 'Message, such as: a number above 0', 'Validation message', false, (text) => {
            if (text !== current().message) setCheck({ ...current(), message: text });
        });
        const refuse = el('label', 'canvas-check-refuse');
        const box = el('input');
        box.type = 'checkbox';
        box.checked = current().refuse;
        box.addEventListener('change', () => setCheck({ ...current(), refuse: box.checked }));
        refuse.append(box, el('span', undefined, 'Refuse a value that breaks it'));
        const remove = el('button', 'canvas-rule-add', 'Remove validation');
        remove.type = 'button';
        remove.addEventListener('click', () => {
            when.value = '';
            message.value = '';
            box.checked = false;
            setCheck(undefined);
        });
        const fields = el('div', 'canvas-check-fields');
        fields.append(when, message, refuse, status, remove);
        dialog.append(fields);
        paintStatus();
        return dialog;
    };

    /**
     * The Show when formula of the selected shape, as a dialog beside its
     * menu item: the formula, and whether the shape is shown now.
     */
    const showDialog = (card: Card): SideMenu => () => {
        const dialog = el('div', 'canvas-choices is-rules');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-label', 'Show when');
        const status = el('div', 'canvas-rule-status');
        const paintStatus = (): void => {
            const result = extraValues.get(card.id)?.get('show');
            status.className = 'canvas-rule-status';
            if (!card.showWhen || card.showWhen.trim() === '') status.textContent = 'Always shown';
            else if (result?.error !== undefined) {
                status.textContent = `Shown, as the formula has an error: ${result.error}`;
                status.classList.add('is-error');
            } else if (isShown(card, extraValues.get(card.id))) {
                status.textContent = 'Shown now';
                status.classList.add('is-on');
            } else status.textContent = 'Hidden now';
        };
        const setShow = (text: string): void => {
            if (text.trim() === '') delete card.showWhen;
            else card.showWhen = text;
            unpainted.add(card.id);
            onChanged();
            recompute(paintStatus);
        };
        const input = el('input', 'canvas-rule-when');
        input.type = 'text';
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.value = card.showWhen ?? '';
        input.placeholder = examples().ticked('done');
        input.setAttribute('aria-label', 'Show when formula');
        const commit = (): void => {
            if (input.value !== (card.showWhen ?? '')) setShow(input.value);
        };
        input.addEventListener('change', commit);
        input.addEventListener('keydown', (event) => {
            if (composing(event)) return;
            if (event.key === 'Enter') {
                event.preventDefault();
                commit();
            }
            if (event.key !== 'Escape') event.stopPropagation();
        });
        const remove = el('button', 'canvas-rule-add', 'Always show');
        remove.type = 'button';
        remove.addEventListener('click', () => {
            input.value = '';
            setShow('');
        });
        const fields = el('div', 'canvas-check-fields');
        fields.append(input, status, remove);
        dialog.append(el('p', 'canvas-rules-note', `${card.name} is shown while this formula gives ${RIKYU_BUILDER_NOTATION.true}; hidden, it stays faint here to be chosen, and is not printed`), fields);
        paintStatus();
        return dialog;
    };

    /**
     * A shape's effects, as a dialog beside its menu item: each the shape it
     * drives, the part, and the formula whose value drives it (NIL drives
     * nothing), with what it gives now; a shape may drive itself.
     */
    const effectsDialog = (card: Card): SideMenu => () => {
        const dialog = el('div', 'canvas-choices is-rules is-effects');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-label', 'Effects');
        const statuses: HTMLElement[] = [];
        const paintStatus = (): void => {
            const results = extraValues.get(card.id);
            (card.effects ?? []).forEach((effect, index) => {
                const status = statuses[index];
                if (!status) return;
                const result = results?.get(effectExtra(index));
                const problem = (driven.problems.get(card.id) ?? []).find((text) => text.startsWith(`Effect ${index + 1}`) || text.includes(` by ${card.name} `) || text.includes(` and ${card.name}`));
                status.className = 'canvas-rule-status';
                if (effect.when.trim() === '') status.textContent = `Write a formula giving ${EFFECT_ITEM_HINTS[effect.item]}; ${RIKYU_BUILDER_NOTATION.nil} drives nothing`;
                else if (problem) {
                    status.textContent = problem.replace(/^Effect \d+ \([^)]*\): /u, '');
                    status.classList.add('is-error');
                } else if (!result?.value) status.textContent = '';
                else if (result.value.t === 'nil') status.textContent = `Now ${RIKYU_BUILDER_NOTATION.nil}: drives nothing, so its own setting holds`;
                else {
                    // A volume of 0 drives the part as any value does, and is heard as nothing: say so.
                    const silent = effect.item === 'volume' && numberOf(result.value) === 0;
                    status.textContent = `Now ${shortValue(result.value)}: drives it${silent ? ', so it is silent' : ''}`;
                    status.classList.add('is-on');
                }
            });
        };
        const setEffects = (next: readonly Effect[], focus?: string): void => {
            if (next.length > 0) card.effects = next;
            else delete card.effects;
            unpainted.add(card.id);
            onChanged();
            recompute(paintStatus);
            if (focus === undefined) return;
            render();
            dialog.querySelector<HTMLElement>(focus)?.focus();
        };
        const reader = sheetOf(card);
        // Every shape of the workbook, this sheet's first, by the name a formula here would write.
        const targets = [...reader.children.filter((each) => !each.line).map((each) => [each.id, each.name] as const),
            ...sheets.filter((each) => each !== reader).flatMap((each) => each.children.filter((other) => !other.line).map((other) => [other.id, `${each.name}.${other.name}`] as const))];
        const render = (): void => {
            dialog.replaceChildren();
            statuses.length = 0;
            dialog.append(el('p', 'canvas-rules-note', `Each effect drives a part of a shape with its formula's value, for as long as it gives it; ${RIKYU_BUILDER_NOTATION.nil} drives nothing, leaving the shape's own setting. Two effects giving one part different values are both set aside. Start over and Play sound happen once, as the formula turns from ${RIKYU_BUILDER_NOTATION.false} to ${RIKYU_BUILDER_NOTATION.true}; Sound on sounds for as long as it is ${RIKYU_BUILDER_NOTATION.true}, following its Pitch, Volume, Timbre, Filter and Resonance as they change; Sound, Pitch, Volume, Sound length, Timbre, Decay, Attack, Filter and Resonance shape what Play sound plays, Release how a held sound fades`));
            const effects = card.effects ?? [];
            effects.forEach((effect, index) => {
                const row = el('div', 'canvas-rule canvas-effect');
                const change = (part: Partial<Effect>, focus?: string): void => {
                    const now = card.effects ?? [];
                    setEffects(now.map((each, at) => (at === index ? { ...each, ...part } : each)), focus);
                };
                const target = el('select', 'canvas-effect-target');
                target.setAttribute('aria-label', `Effect ${index + 1}: the shape it drives`);
                if (!targets.some(([id]) => id === effect.target)) target.append(new Option('(gone)', effect.target, true, true));
                for (const [id, name] of targets) target.append(new Option(name, id, false, id === effect.target));
                target.addEventListener('change', () => change({ target: target.value }, `.canvas-effect:nth-of-type(${index + 1}) .canvas-effect-target`));
                const item = el('select', 'canvas-effect-item');
                item.setAttribute('aria-label', `Effect ${index + 1}: the part it drives`);
                for (const each of EFFECT_ITEMS) item.append(new Option(EFFECT_ITEM_NAMES[each], each, false, each === effect.item));
                item.addEventListener('change', () => change({ item: item.value as EffectItem }, `.canvas-effect:nth-of-type(${index + 1}) .canvas-effect-item`));
                const input = el('input', 'canvas-rule-when');
                input.type = 'text';
                input.spellcheck = false;
                input.autocomplete = 'off';
                input.value = effect.when;
                input.placeholder = effectExample(effect.item, notation());
                input.title = `Takes ${EFFECT_ITEM_HINTS[effect.item]}`;
                input.setAttribute('aria-label', `Effect ${index + 1} formula`);
                const commit = (): void => {
                    const now = card.effects?.[index];
                    if (!now || now.when === input.value) return;
                    change({ when: input.value });
                };
                input.addEventListener('change', commit);
                input.addEventListener('keydown', (event) => {
                    if (composing(event)) return;
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        commit();
                    }
                    if (event.key !== 'Escape') event.stopPropagation();
                });
                const remove = el('button', 'canvas-rule-remove', '×');
                remove.type = 'button';
                remove.title = 'Remove this effect';
                remove.setAttribute('aria-label', `Remove effect ${index + 1}`);
                remove.addEventListener('click', () => setEffects(effects.filter((_, at) => at !== index), '.canvas-rule-add'));
                const status = el('div', 'canvas-rule-status');
                statuses.push(status);
                const parts = el('div', 'canvas-effect-parts');
                parts.append(target, item);
                row.append(el('span', 'canvas-rule-number', String(index + 1)), input, remove, parts, status);
                dialog.append(row);
            });
            const add = el('button', 'canvas-rule-add', 'Add effect');
            add.type = 'button';
            add.addEventListener('click', () => {
                // A new effect drives what the one before it drives, as effects mostly come several to one shape.
                const last = (card.effects ?? []).at(-1);
                setEffects([...(card.effects ?? []), { target: last?.target ?? card.id, item: 'fill', when: '' }], `.canvas-effect:nth-of-type(${effects.length + 1}) .canvas-rule-when`);
            });
            dialog.append(add);
            paintStatus();
            requestAnimationFrame(() => {
                const box = dialog.getBoundingClientRect();
                if (box.bottom > window.innerHeight - 4) dialog.style.top = `${Math.max(4, window.innerHeight - box.height - 4)}px`;
            });
        };
        render();
        return dialog;
    };

    /**
     * A state's Next formula, as a dialog beside its menu item: the formula
     * (of several lines if need be), which inputs move it on, what it would
     * move on to now, and Start over, back to its start formula's value.
     */
    const nextDialog = (card: Card): SideMenu => (closeMenu) => {
        const dialog = el('div', 'canvas-choices is-rules');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-label', 'Next value');
        const status = el('div', 'canvas-rule-status');
        // A state a clock or keys move is not taken back by undo, nor is a person's use that moves it (P-04).
        const undoNote = el('p', 'canvas-rules-note', 'It reads a clock or keys, so undo does not take its moves back, not even one a click made; Undo takes back: Every move makes it');
        const paintStatus = (): void => {
            undoNote.hidden = card.undoAll === true || !isLive(card);
            const result = extraValues.get(card.id)?.get(NEXT_EXTRA);
            status.className = 'canvas-rule-status';
            const reader = sheetOf(card);
            const read = card.next ? guestOf(cardScope(card)).read(card.next) : null;
            const { any: anyInput, inputs } = read && !isGuestError(read) ? stateMovers(read.names, reader, sheets, card.still) : { any: false, inputs: [] };
            paintUsed(read && !isGuestError(read) ? read.names : [], anyInput);
            // A state that reads no input moves when what it reads changes; itself, it moves only by that.
            const reads = read && !isGuestError(read) ? reader.children.filter((each) => each !== card && !each.line && namesReach(read.names, each, reader, reader)).map((each) => each.name)
                .concat(sheets.filter((each) => each !== reader).flatMap((home) => home.children.filter((each) => !each.line && namesReach(read.names, each, home, reader)).map((each) => `${home.name}.${each.name}`))) : [];
            if (!card.next || card.next.trim() === '') status.textContent = 'No Next value: it stays at its start';
            else if (result?.error !== undefined) {
                status.textContent = `The formula has an error: ${result.error}`;
                status.classList.add('is-error');
            } else if (!anyInput && inputs.length === 0 && (reads.length === 0 || reads.every((name) => stillNames.includes(name)))) {
                status.textContent = `It reads no checkbox, dropdown, button, slider, knob, XY pad, board, clock, keys or other shape, nor ${TRIGGER}, so nothing moves it on`;
                status.classList.add('is-error');
            } else {
                const next = result ? shortValue(result.value) : '…';
                // What TRIGGER names matters only to a state that reads it.
                const after = anyInput && trigger !== null ? ` after ${trigger}` : '';
                status.textContent = anyInput
                    ? `Moves on when any input on ${reader.name} is used, a clock ticks or a key is pressed or let go, ${TRIGGER} naming which; next${after}: ${next}`
                    : inputs.length > 0
                        ? `Moves on when ${inputs.join(', ')} ${inputs.length === 1 ? 'is' : 'are'} used (a clock at each tick, keys as a key is pressed or let go); next${after}: ${next}`
                        : `Reads no input${stillNames.length > 0 ? ` it is moved on by` : ''}, so moves on when ${reads.filter((name) => !stillNames.includes(name)).join(', ')} ${reads.length === 1 ? 'changes' : 'change'} (directly or through what ${reads.length === 1 ? 'it reads' : 'they read'}), once in each use; next: ${next}`;
                status.classList.add('is-on');
            }
        };
        /** The inputs the Next value reads, each ticked while its use moves the state on: untick one to read only its value. */
        const used = el('fieldset', 'canvas-next-used');
        let stillNames: string[] = [];
        const paintUsed = (names: readonly string[], anyInput: boolean): void => {
            const reader = sheetOf(card);
            const read = sheets.flatMap((home) => home.children
                .filter((each) => movesStates(each) && namesReach(names, each, home, reader))
                .map((each) => ({ input: each, name: home === reader ? each.name : `${home.name}.${each.name}` })));
            stillNames = read.filter(({ input }) => (card.still ?? []).includes(input.id)).map(({ name }) => name);
            used.hidden = read.length === 0;
            const legend = el('legend', undefined, 'Moves on when used');
            const rows = read.map(({ input, name }) => {
                const row = el('label', 'canvas-next-input');
                const box = el('input');
                box.type = 'checkbox';
                box.checked = anyInput || !(card.still ?? []).includes(input.id);
                box.disabled = anyInput;
                box.addEventListener('change', () => {
                    const still = (card.still ?? []).filter((id) => id !== input.id);
                    if (!box.checked) still.push(input.id);
                    if (still.length > 0) card.still = still;
                    else delete card.still;
                    unpainted.add(card.id);
                    onChanged();
                    recompute(paintStatus);
                });
                row.append(box, el('span', undefined, name));
                return row;
            });
            used.replaceChildren(legend, ...rows, ...(anyInput ? [el('p', 'canvas-rules-note', `It reads ${TRIGGER}, so every input on ${reader.name} moves it on`)] : []));
        };
        const setNext = (text: string): void => {
            if (text.trim() === '') delete card.next;
            else card.next = text;
            stuck.delete(card.id);
            unpainted.add(card.id);
            onChanged();
            recompute(paintStatus);
        };
        const input = el('textarea', 'canvas-rule-when is-lines');
        input.rows = 4;
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.value = card.next ?? '';
        input.placeholder = examples().plus(card.name, 1);
        input.setAttribute('aria-label', 'Next value formula');
        const commit = (): void => {
            if (input.value !== (card.next ?? '')) setNext(input.value);
        };
        input.addEventListener('change', commit);
        input.addEventListener('keydown', (event) => {
            if (composing(event)) return;
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                commit();
            }
            if (event.key !== 'Escape') event.stopPropagation();
        });
        const restart = el('button', 'canvas-rule-add', 'Start over');
        restart.type = 'button';
        restart.title = `Gives ${card.name} its start formula's value again`;
        restart.addEventListener('click', () => startOver(card, paintStatus));
        const large = el('button', 'canvas-rule-add', 'Large editor');
        large.type = 'button';
        large.title = 'Edit the Next value with numbered lines, the line an error names marked';
        large.addEventListener('click', () => {
            closeMenu();
            const open = openCodeEditor(`${card.name}: Next value`, card.next ?? '', (text) => {
                if (text !== (card.next ?? '')) setNext(text);
            }, () => extraValues.get(card.id)?.get(NEXT_EXTRA)?.error ?? null, { names: (context) => formulaNames(card, context), describe: describeWord(card) });
            nextEdited = { id: card.id, open };
            recompute(() => open.dispatchEvent(new Event('repaint')));
        });
        const buttons = el('div', 'canvas-rule-buttons');
        buttons.append(large, restart);
        const fields = el('div', 'canvas-check-fields');
        fields.append(input, status, used, undoNote, buttons);
        // While the dialog is open its state's Next value is worked out, to show what it would move on to.
        nextEdited = { id: card.id, open: dialog };
        recompute(paintStatus);
        dialog.append(el('p', 'canvas-rules-note', `Each time a checkbox, dropdown, button, slider, knob, XY pad or board this formula reads is used, a clock it reads ticks, or a key of keys it reads is pressed or let go, ${card.name} becomes what it gives; it reads ${card.name} as it was, ${TRIGGER} as the name of the input used (reading ${TRIGGER}, any input on its sheet moves it), and RANDOM, a number from its Random seed. Ctrl+Enter puts it in`), fields);
        paintStatus();
        return dialog;
    };

    /**
     * The dialog that gives a state the seed its random numbers start from:
     * the same seed, the same numbers, every time it starts over.
     */
    const seedDialog = (card: Card): SideMenu => () => {
        const dialog = el('div', 'canvas-choices is-rules');
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-label', 'Random seed');
        const status = el('div', 'canvas-rule-status');
        const input = el('input', 'canvas-rule-when');
        input.type = 'text';
        input.inputMode = 'numeric';
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.value = String(card.seed ?? DEFAULT_SEED);
        input.setAttribute('aria-label', 'Random seed');
        const apply = (): void => {
            const seed = Number(input.value.trim());
            status.className = 'canvas-rule-status';
            if (input.value.trim() === '' || !isSeed(seed)) {
                status.textContent = 'A seed is a whole number from 0 to 4294967295';
                status.classList.add('is-error');
                return;
            }
            if (seed === (card.seed ?? DEFAULT_SEED)) return;
            if (seed === DEFAULT_SEED) delete card.seed;
            else card.seed = seed;
            // A new seed starts the state over, so its numbers start from it.
            if (card.cell?.kind === 'state') card.cell = { kind: 'state', text: card.cell.text };
            unpainted.add(card.id);
            onChanged(true);
            recompute();
            status.textContent = `${card.name} started over with seed ${seed}`;
        };
        input.addEventListener('change', apply);
        input.addEventListener('keydown', (event) => {
            if (composing(event)) return;
            if (event.key === 'Enter') {
                event.preventDefault();
                apply();
            }
            if (event.key !== 'Escape') event.stopPropagation();
        });
        const fields = el('div', 'canvas-check-fields');
        fields.append(input, status);
        dialog.append(el('p', 'canvas-rules-note', `RANDOM, in ${card.name}'s Next value${examples().random ? ` (${examples().random} too)` : ''}, gives a number from 0 up to 1, drawn from this seed: the same seed, the same numbers. Start over goes back to it`), fields);
        return dialog;
    };

    /** Makes the chosen shapes `kind` of input, or values again, keeping what each holds as far as it can. */
    const makeKind = (kind: InputKind): void => {
        const cards = chosenCards();
        // Written into a formula, so in the formulas' language.
        const show = (value: GuestValue): string => showValue(value, { notation: notation() });
        const valueOf = (card: Card): GuestValue | undefined => values.get(card.id)?.value;
        if (!setInputKind(cards, kind, valueOf, (value) => formulaOf(value, notation(), show))) return;
        for (const card of cards) unpainted.add(card.id);
        if (kind === 'dropdown') toast('Write the options in the formula bar, as a List or the name of a shape holding one');
        if (kind === 'table') toast('Type into its squares: the first row names the columns, and its value is a Record of its columns. Paste rows copied from a spreadsheet or drop a CSV file to fill it; a formula in the formula bar shows its value as a table instead');
        if (kind === 'drawing') toast(`Write what it draws in the formula bar: a List of items such as { rect: [ 0 0 40 16 ] fill: 'blue' }, oval, path [ x1 y1 x2 y2 … ] and text with at: [ x y ]; a List where a number goes draws one per element, view: [ width height ] sets its units, and clip: [ x y width height ] keeps an item inside a box.${guest().name === 'Ajisai' ? ' Names inside [ ] are Symbols: write { xs ys 8 16 } to use their values.' : ''} A click makes the point its value, [x y]`);
        if (kind === 'board' || kind === 'checkered') {
            // The row and the column are counted from 1, as a board's are read by eye (S-10); Ajisai's GET counts from 0.
            toast(`Write the picture in the formula bar, a List of rows: 1 to 9 or a colour name fill a square, 0 leaves it empty, other values are written in it. A click on a square makes it the value, [row column], each counted from 1${guest().name === 'Ajisai' ? ': subtract 1 from each before GET, which counts from 0' : ''}`);
        }
        if (kind === 'button' || kind === 'checkbox') toast(`Write the ${kind}'s label in the formula bar`);
        if (kind === 'text') toast('What is typed in it stays characters, whatever the language: never a formula, a date or JSON');
        if (kind === 'state') toast('Write the start value in the formula bar, and how it moves on under Next value in the shape menu');
        if (kind === 'clock') toast(`Write how many times a second it ticks in the formula bar (${DEFAULT_RATE} when empty); click it to start or stop it`);
        if (kind === 'slider' || kind === 'knob') toast(`Write the range in the formula bar, as a List of the least value, the greatest and the step (0 to 100 by 1 when empty); ${kind === 'knob' ? 'drag it up or down to turn it' : 'drag it to set it'}`);
        if (kind === 'pad') toast('Write the range in the formula bar, one for both ways or a List of two, across and up (0 to 100 by 1 when empty). Its value is {x, y, held}, held TRUE while it is pressed');
        if (kind === 'keys') toast('Write the keys it takes in the formula bar, as a List of key names (the arrows and Space when empty)');
        if (kind === 'serial') toast(`Write how fast its port talks in the formula bar (${DEFAULT_BAUD} bits a second when empty); in the ops mode, Connect opens a port. Its value is {line, count}, the last line the port sent and how many, NIL while closed; an effect's Send writes to it`);
        draw();
        changed();
    };

    const openShapeMenu = (at: { x: number; y: number }): void => {
        if (chosenCards().length === 0) return;
        if (chosenCards().every((card) => card.line)) {
            openLineMenu(at);
            return;
        }
        // Shapes and lines chosen together: the shape menu is the shapes'.
        narrowToShapes();
        showPopupMenu(at, 'Shape', shapeMenuEntries(), scroller);
    };
    /** Of shapes and lines chosen together, keeps the shapes, as the shape menu works on them alone. */
    const narrowToShapes = (): void => {
        if (chosenCards().some((card) => card.line) && chosenCards().some((card) => !card.line)) pick(chosenCards().filter((card) => !card.line));
    };
    /** The shape menu's items, for the shapes chosen: opened by a right-click, or laid out on the panel's back. */
    const shapeMenuEntries = (): MenuEntry[] => {
        const count = chosenCards().filter((card) => !card.line).length;
        const entries: MenuEntry[] = [...styleEntries(), 'separator'];
        if (count === 2) entries.push({ label: 'New line', icon: menuIcon(ICONS.drawLine), title: 'A line between the two shapes, that shows how they stand and follows them', run: joinChosen });
        if (count >= 2) {
            entries.push({
                label: 'Align shapes',
                side: [
                    { label: 'Left edges', run: () => align('left') },
                    { label: 'Centres', run: () => align('center') },
                    { label: 'Right edges', run: () => align('right') },
                    'separator',
                    { label: 'Top edges', run: () => align('top') },
                    { label: 'Middles', run: () => align('middle') },
                    { label: 'Bottom edges', run: () => align('bottom') }
                ]
            });
        }
        if (count >= 3) {
            entries.push({
                label: 'Space evenly',
                side: [
                    { label: 'Across', run: () => distribute('horizontal') },
                    { label: 'Down', run: () => distribute('vertical') }
                ]
            });
        }
        // What the shapes are to the person using them: a value, or an input.
        const kinds = new Set(chosenCards().map(inputKind));
        const kindMark = (kind: InputKind): string => (kinds.size === 1 && kinds.has(kind) ? `${INPUT_KIND_NAMES[kind]} ✓` : INPUT_KIND_NAMES[kind]);
        const ruled = chosenCards().find((card) => !card.line)!;
        entries.push({
            label: 'Conditional style',
            ...(count === 1
                ? { side: rulesDialog(ruled), detail: el('span', undefined, (ruled.rules ?? []).length > 0 ? String(ruled.rules!.length) : '') }
                : { disabled: true, title: 'Choose one shape to give it a conditional style' })
        });
        entries.push({
            label: 'Show when',
            ...(count === 1
                ? { side: showDialog(ruled), detail: el('span', undefined, ruled.showWhen ? 'Formula' : '') }
                : { disabled: true, title: 'Choose one shape to decide when it is shown' })
        });
        entries.push({
            label: 'Effects',
            ...(count === 1
                ? { side: effectsDialog(ruled), detail: el('span', undefined, (ruled.effects ?? []).length > 0 ? String(ruled.effects!.length) : '') }
                : { disabled: true, title: 'Choose one shape to give it effects' })
        });
        if (count === 1 && ruled.cell?.kind === 'state') {
            entries.push({ label: 'Next value', side: nextDialog(ruled), detail: el('span', undefined, ruled.next ? 'Formula' : '') });
            entries.push({ label: 'Random seed', side: seedDialog(ruled), detail: el('span', undefined, String(ruled.seed ?? DEFAULT_SEED)) });
            const setting = (label: string, on: boolean, set: (on: boolean) => void, choices: [string, string], title: string): MenuEntry => ({
                label,
                title,
                detail: el('span', undefined, on ? choices[1] : choices[0]),
                side: [
                    { label: `${choices[0]}${on ? '' : ' ✓'}`, run: () => set(false) },
                    { label: `${choices[1]}${on ? ' ✓' : ''}`, run: () => set(true) }
                ]
            });
            entries.push(
                setting('Undo takes back', ruled.undoAll === true, (on) => {
                    if (on) ruled.undoAll = true;
                    else delete ruled.undoAll;
                    onChanged();
                }, ['A person\'s use', 'Every move'], 'Whether undo takes back each move a clock or keys make, or only a person\'s use of an input (a clock\'s run is one step once it stops)'),
                setting('Saved value', ruled.keepValue === true, (on) => {
                    if (on) ruled.keepValue = true;
                    else delete ruled.keepValue;
                    onChanged();
                }, ['Its start', 'As it is'], 'Whether the workbook saves the value a clock or keys moved this state on to, or only its start'),
                setting('Moves', ruled.settles === true, (on) => {
                    if (on) ruled.settles = true;
                    else delete ruled.settles;
                    onChanged();
                }, ['In its wave', 'After the others settle'], 'Whether it moves on in its wave, reading the other states as they were, or once every other state of the use has moved, reading what they settled to')
            );
        }
        if (count === 1 && ruled.cell?.kind === 'clock') {
            const running = runs.has(ruled.id);
            entries.push(
                { label: running ? 'Stop clock' : 'Start clock', run: () => toggleClock(ruled) },
                { label: 'Step one tick', disabled: running, title: running ? 'Stop the clock first' : 'Moves the clock on by one tick', run: () => stepClock(ruled) },
                { label: 'Count from 0', run: () => resetClock(ruled) }
            );
        }
        // A formula made into a Word of the shared code, called in its place (W-04).
        if (count === 1 && ruled.cell?.kind === 'formula' && ruled.cell.text.trim() !== '' && guestOf(cardScope(ruled)).wordOf) {
            entries.push({ label: 'Make a Word of this formula…', side: wordDialog(ruled) });
        }
        entries.push({
            label: 'Validation',
            ...(count === 1
                ? { side: checkDialog(ruled), detail: el('span', undefined, ruled.check && ruled.check.when.trim() !== '' ? (ruled.check.refuse ? 'Refuse' : 'Warn') : '') }
                : { disabled: true, title: 'Choose one shape to give it a validation' })
        });
        entries.push({
            label: 'Kind',
            detail: el('span', undefined, kinds.size === 1 ? INPUT_KIND_NAMES[[...kinds][0]!] : ''),
            side: INPUT_KINDS.map((kind): MenuEntry => ({ label: kindMark(kind), run: () => makeKind(kind) }))
        });
        // The outline, as a drawing program's tools offer it: the shape's own
        // marked, and every count of corners one step further.
        const own = new Set(chosenCards().map((card) => card.corners));
        const mark = (corners: number, label: string): string => (own.size === 1 && own.has(corners) ? `${label} ✓` : label);
        const fits = new Set(chosenCards().map((card) => card.image?.fit));
        const pictured = chosenCards().some((card) => card.image);
        entries.push({
            label: 'Background image',
            detail: el('span', undefined, pictured && fits.size === 1 && !fits.has(undefined) ? IMAGE_FIT_NAMES[[...fits][0]!] : ''),
            side: [
                { label: 'Choose image…', run: () => chooseImage((image) => setImage(() => ({ ...image, fit: imageFit(chosenCards()) }))) },
                ...(pictured
                    ? [
                        'separator' as const,
                        ...IMAGE_FITS.map((fit): MenuEntry => ({
                            label: fits.size === 1 && fits.has(fit) ? `${IMAGE_FIT_NAMES[fit]} ✓` : IMAGE_FIT_NAMES[fit],
                            run: () => setImage((card) => card.image && { ...card.image, fit })
                        })),
                        'separator' as const,
                        { label: 'Remove image', run: () => setImage(() => undefined) }
                    ]
                    : [])
            ]
        });
        entries.push({
            label: 'Order',
            side: [
                { label: 'Bring to front', shortcut: 'Ctrl+Shift+]', run: () => restack('front') },
                { label: 'Bring forward', shortcut: 'Ctrl+]', run: () => restack('forward') },
                { label: 'Send backward', shortcut: 'Ctrl+[', run: () => restack('backward') },
                { label: 'Send to back', shortcut: 'Ctrl+Shift+[', run: () => restack('back') }
            ]
        });
        entries.push(...drawingEntries());
        entries.push(
            {
                label: 'Outline',
                detail: el('span', undefined, own.size === 1 ? outlineName([...own][0]!) : ''),
                side: [
                    ...CORNER_CHOICES.map((corners): MenuEntry => ({ label: mark(corners, outlineName(corners)), icon: outlineIcon(corners), run: () => reshape(corners) }))
                ]
            },
            roundingEntry(),
            'separator',
            { label: 'Cut', shortcut: 'Ctrl+X', run: () => { cutCards(); } },
            { label: 'Copy', shortcut: 'Ctrl+C', run: () => { copyCards(); } },
            // Every digit of the value, which the shape may show rounded (P-07, P-08).
            ...(count === 1 && selection ? [{ label: 'Copy exact value', title: 'Copies the shape\'s value written exactly, every digit, as its language writes it', run: copyExactValue }] : []),
            // Emptying a shape, which Backspace did before it deleted, as Delete does.
            ...(count === 1 && selection ? [{ label: 'Clear contents', title: 'Empties the shape: its formula or text, a tick, a choice', run: clearSelected }] : []),
            // A shape turns over as a sheet does, to its back: its name, standing, language, Print and Delete.
            ...(count === 1 && selection ? [{ label: 'Open', title: 'Fills the canvas with the shape, as a sheet: only the shapes inside it show, and what you make or paste goes into it', run: () => { const card = selectedCard(); if (card) openAt(card); } }] : []),
            ...(count === 1 && selection ? [{ label: 'Turn over', title: 'Shows the shape\'s back, as a sheet\'s: its name, which way it stands, its language, Print and Delete', icon: menuIcon(ICONS.flip), run: () => { const card = selectedCard(); if (card) flip(true, card); } }] : []),
            { label: count === 1 ? 'Duplicate shape' : `Duplicate ${count} shapes`, shortcut: 'Ctrl+D', run: duplicate },
            { label: count === 1 ? 'Delete shape' : `Delete ${count} shapes`, shortcut: 'Del', run: () => deleteCard() }
        );
        return entries;
    };
    /**
     * The menu of chosen lines: only how they are drawn, and deleting them,
     * as a line is no shape but how two shapes stand.
     */
    const openLineMenu = (at: { x: number; y: number }): void => showPopupMenu(at, 'Line', lineMenuEntries(), scroller);
    const lineMenuEntries = (): MenuEntry[] => {
        const count = chosenCards().length;
        const lineStyle = new Set(['Line colour', 'Line width', 'Line style']);
        const entries: MenuEntry[] = styleEntries().filter((entry) => entry !== 'separator' && lineStyle.has(entry.label));
        entries.push(...drawingEntries().filter((entry) => entry !== 'separator' && entry.label === 'Arrowheads'));
        entries.push('separator', { label: count === 1 ? 'Delete line' : `Delete ${count} lines`, shortcut: 'Del', run: () => deleteCard() });
        return entries;
    };

    /**
     * The right-click menu of the empty canvas: undo and redo, then a new
     * shape of each outline, made where the menu was opened, as a drawing
     * program's tools make one where they are used.
     */
    const openNewShapeMenu = (at: { x: number; y: number }): void => {
        const box = surface.getBoundingClientRect();
        showPopupMenu(at, 'New shape', canvasMenuEntries({ x: (at.x - box.left) / zoom, y: (at.y - box.top) / zoom }), scroller);
    };
    /** The empty canvas's menu items, a new shape made at `point` (on the canvas, unzoomed). */
    const canvasMenuEntries = (point: { x: number; y: number }): MenuEntry[] => {
        const make = (corners: number): void => {
            const card = newCardAt(sheet().children, makeId(), point, corners, bookCards(sheets), sheetNames(sheets), Math.random, (name) => rules.reserved(name, sheet()), gridAt());
            if (!card) return;
            const into = openShape();
            if (!rectHolds(into ? innerTrim(cardRect(into)) : area(), cardRect(card))) {
                toast(into ? `There is no room for a new shape there: it would run past ${into.name}'s edge.` : 'There is no room for a new shape there: it would run past the page\'s edge.');
                return;
            }
            if (into) card.parent = into.id;
            placeNew(card);
        };
        // Beside the page, on the canvas, no shape can be made: only undo and redo.
        const onPage = rectHolds(area(), { ...point, width: 0, height: 0 });
        return [
            ...(onPage ? newShapeEntries(make) : []),
            ...(onPage ? [
                { label: 'New line', icon: menuIcon(ICONS.drawLine), title: 'Press one shape, then another: a line joins them', run: startDrawing },
                'separator' as const
            ] : []),
            ...(onPage && clipboard.length > 0 ? [
                { label: 'Paste', shortcut: 'Ctrl+V', run: pasteCards },
                'separator' as const
            ] : []),
            { label: `Turn ${(openShape() ?? sheet()).name} over`, icon: menuIcon(ICONS.flip), run: () => flip(true, openShape()) },
            { label: `Show names${showNames ? ' ✓' : ''}`, title: 'Shows each shape\'s name outside its top-left corner, printed while shown', run: () => setShowNames(!showNames) },
            { label: `Show grid${showGrid ? ' ✓' : ''}`, title: 'Grid paper under the shapes: a dot where shapes snap, a dotted line every 4 squares, a pale line every 8; printed while shown', run: () => setShowGrid(!showGrid) },
            { label: 'Ops mode', shortcut: 'Ctrl+E', title: 'Shapes are used and typed into, never moved, and choosing one blurs nothing', run: () => setUsing(true) },
            ...(sheets.length > 1 ? [{ label: 'Go to sheet', side: sheetEntries() } as MenuEntry] : []),
            'separator',
            { label: 'Undo', icon: menuIcon(ICONS.undo), shortcut: 'Ctrl+Z', disabled: !history.canUndo(), run: () => undo() },
            { label: 'Redo', icon: menuIcon(ICONS.redo), shortcut: 'Ctrl+Y', disabled: !history.canRedo(), run: () => redo() }
        ];
    };
    /** Puts the canvas in the ops mode or the dev mode, as the workbook keeps it, saying so to the header. */
    function noteUsing(on: boolean): void {
        using = on;
        root.classList.toggle('is-using', on);
        nameBox.readOnly = on;
        callbacks.onMode?.(on);
    }
    /**
     * Switches between the dev mode and the ops mode (U-03): what is chosen
     * together is let go and New line stops, and the workbook keeps the mode
     * it was left in, so a finished workbook opens ready to use.
     */
    function setUsing(on: boolean): void {
        if (on === using) return;
        if (drawMode) stopDrawing();
        if (picked.size > 0) picked = new Set();
        noteUsing(on);
        draw();
        paintKashin(selectedCard());
        toast(on ? 'Ops mode: shapes are used and typed into, not moved. Ctrl+E develops them again.' : 'Dev mode: shapes are drawn, moved and arranged. Ctrl+E puts them in operation.');
        saveSession();
    }
    /** The ops mode's menu, on a shape or the empty canvas alike: going to a sheet, undo and redo, and back to the dev mode. */
    const openUseMenu = (at: { x: number; y: number }): void => showPopupMenu(at, 'Ops', useMenuEntries(), scroller);
    const useMenuEntries = (): MenuEntry[] => [
        ...(sheets.length > 1 ? [{ label: 'Go to sheet', side: sheetEntries() } as MenuEntry, 'separator' as const] : []),
        { label: 'Undo', icon: menuIcon(ICONS.undo), shortcut: 'Ctrl+Z', disabled: !history.canUndo(), run: () => undo() },
        { label: 'Redo', icon: menuIcon(ICONS.redo), shortcut: 'Ctrl+Y', disabled: !history.canRedo(), run: () => redo() },
        'separator',
        { label: 'Dev mode', shortcut: 'Ctrl+E', title: 'Shapes are drawn, moved and arranged again', run: () => setUsing(false) }
    ];
    /** Whether every shape's name is shown beside it, a setting the workbook keeps. */
    let showNames = false;
    const setShowNames = (on: boolean): void => {
        showNames = on;
        root.classList.toggle('shows-names', on);
        saveSession();
    };
    const setShowGrid = (on: boolean): void => {
        showGrid = on;
        draw();
        saveSession();
    };
    /**
     * The one way a shape is made: New shape, then a circle, a triangle or
     * a rectangle, from which every other form is made: its count of corners
     * and how round they are changed in the shape menu, other forms joined.
     */
    const newShapeEntries = (make: (corners: number) => void): MenuEntry[] => [
        { label: 'New shape', side: NEW_SHAPE_CORNERS.map((corners): MenuEntry => ({ label: outlineName(corners), icon: outlineIcon(corners), run: () => make(corners) })) }
    ];
    /** The shape menu's Corners: how round the chosen shapes' corners are, sharp or one of three radii, the same on any outline. */
    const roundingEntry = (): MenuEntry => {
        const roundable = chosenCards().filter(canRound);
        const radii = new Set(roundable.map((card) => card.rounded ?? 0));
        const one = radii.size === 1 ? [...radii][0]! : null;
        if (roundable.length === 0) return { label: 'Corners', disabled: true, title: 'An ellipse has no corners to round' };
        return {
            label: 'Corners',
            detail: el('span', undefined, one === null ? '' : ROUNDING_NAMES[ROUNDINGS.indexOf(one)]!),
            side: ROUNDINGS.map((radius, i): MenuEntry => ({
                label: one === radius ? `${ROUNDING_NAMES[i]!} ✓` : ROUNDING_NAMES[i]!,
                title: radius === 0 ? 'Every corner sharp' : `Every corner rounded by ${radius * SQUARE} pixels, the same on any outline`,
                run: () => roundCorners(radius)
            }))
        };
    };

    // ── Undo and redo ────────────────────────────────────────────────────────
    /**
     * Puts the workbook back as `state` holds it, showing the first sheet the
     * step changed, so an undo is never out of sight.
     */
    const applyState = (state: string | null, moves: boolean, how: 'Undid' | 'Redid'): void => {
        if (state === null) return;
        const shownBefore = sheets[active];
        editor?.blur();
        current = state;
        const { libraries: shared = {}, sheets: target, ticks = {} } = JSON.parse(state) as { libraries?: Record<string, string>; sheets: { language?: string }[]; ticks?: Record<string, number> };
        const languageBefore = new Map(sheets.map((each) => [each.name, languageOf(each)]));
        const put = (): void => {
            const now = new Map(Object.entries(shared));
            const libraryChanged = [...new Set([...now.keys(), ...libraries.keys()])].filter((name) => (now.get(name) ?? '') !== (libraries.get(name) ?? ''));
            if (libraryChanged.length > 0) {
                libraries = now;
                for (const name of libraryChanged) applyLibrary(name);
                engine.reset();
            }
            const before = saveSheets(sheets).map((each) => JSON.stringify(each));
            const was = sheets;
            // A shape the step leaves with its sheet's name and its own keeps its id, so what was worked out
            // for it stands and only what the step changed is worked out again (M-11); a step that changes
            // a language or shared code works everything out afresh, as before.
            const turning = (target as { name?: unknown; language?: string }[]).some((each) => {
                const there = typeof each.name === 'string' ? sheetNamed(each.name) : undefined;
                return there !== undefined && languageOf(there) !== (each.language ?? firstLanguage);
            });
            const ids = new Map<string, string>();
            if (!turning && libraryChanged.length === 0) {
                for (const each of was) for (const card of each.children) if (!card.line) ids.set(`${each.name.toUpperCase()}\u0000${card.name.toUpperCase()}`, card.id);
            }
            ({ sheets } = readSavedBook({ format: BOOK_FORMAT, grid: SQUARE, book: { children: target } }, makeId, rules,
                (sheetName, name) => ids.get(`${sheetName.toUpperCase()}\u0000${name.toUpperCase()}`)));
            // A state marked for its Next value's error was unmarked when its id changed; with the id kept, it is unmarked here.
            for (const id of stuck.keys()) unpainted.add(id);
            stuck.clear();
            keepMoving(was, !moves, ticks);
            // The sheet shown is the first the step changed, once what clocks and keys moved has kept its value (B-2):
            // a state a clock moves, on another sheet, is not taken back, so it is no change to go to.
            const changedAt = saveSheets(sheets).findIndex((each, index) => JSON.stringify(each) !== before[index]);
            active = Math.min(changedAt === -1 ? active : changedAt, sheets.length - 1);
            selection = null;
            picked = new Set();
            linked = null;
            draw();
            recompute();
            // The state put back is written out again as it now reads, so turning to another sheet
            // is no change of itself: a value read back may write its keys in another order (U-02).
            if (current === state) {
                const fresh = snapshot(marksMoves(state));
                history.amend(fresh);
                current = fresh;
            }
            saveSession();
            // A step that changed a sheet's language changes it back, and says so.
            const turned = sheets.filter((each) => languageBefore.has(each.name) && languageBefore.get(each.name) !== languageOf(each));
            // A step shown on another sheet says where it went, so the turn is never a surprise (U-05).
            const moved = shownBefore !== undefined && sheets[active]?.name !== shownBefore.name ? [`${how} a change on ${sheet().name}.`] : [];
            toast([...moved, ...turned.map((each) => `${each.name}'s formulas are in ${guestOf(each).name} again.`)].join(' '));
        };
        startLanguages(target.map((each) => each.language ?? firstLanguage), put);
    };
    /** Whether `state` takes back what clocks and keys moved: a run stopped, a tick stepped by hand, a state started over. */
    const marksMoves = (state: string | null): boolean => state !== null && state !== unmarked(state);
    // Undo takes a step's moves back when the step it leaves was a run; redo, when the step it goes to is.
    const undo = (): void => {
        const leaving = current;
        applyState(history.undo(), marksMoves(leaving), 'Undid');
    };
    const redo = (): void => {
        const state = history.redo();
        applyState(state, marksMoves(state), 'Redid');
    };
    /**
     * After undo or redo put back the sheets `was` replaced: what is of the
     * moment stays as it was, as do the running clocks (a clock's count,
     * unless the step undone or redone was a run, and the keys held); so does what clocks and keys moved (a state they move
     * keeps the value it has now, unless set to have every move undone),
     * when `live` and the step was not a run.
     */
    const keepMoving = (was: readonly Sheet[], live: boolean, ticks: Readonly<Record<string, number>>): void => {
        const old = new Map<string, Card>();
        for (const each of was) for (const card of each.children) old.set(`${each.name.toUpperCase()}\u0000${card.name.toUpperCase()}`, card);
        const moved = new Map<string, string>();
        for (const each of sheets) for (const card of each.children) {
            const before = old.get(`${each.name.toUpperCase()}\u0000${card.name.toUpperCase()}`);
            const cell = card.cell;
            if (!before || !cell || before.cell?.kind !== cell.kind) continue;
            moved.set(before.id, card.id);
            // A run undone takes its clock's ticks back with what it moved; any other step leaves the count as it is.
            const counted = ticks[`${each.name.toUpperCase()}.${card.name.toUpperCase()}`];
            if (cell.kind === 'clock') card.cell = { ...cell, ticks: !live && typeof counted === 'number' ? counted : before.cell.ticks ?? 0 };
            else if (cell.kind === 'keys') card.cell = { ...cell, keysHeld: before.cell.keysHeld ?? [], keysPressed: [] };
            else if (cell.kind === 'serial') {
                // A port open stays open across a step undone, what it sent with it: the hardware is not undone.
                const { serialOpen, serialLine, serialCount } = before.cell;
                card.cell = { ...cell, ...(serialOpen ? { serialOpen, serialCount: serialCount ?? 0, ...(serialLine !== undefined ? { serialLine } : {}) } : {}) };
                ports.rekey(before.id, card.id);
                if (sought.has(before.id) && before.id !== card.id) {
                    sought.delete(before.id);
                    sought.add(card.id);
                }
                const sent = lastSent.get(before.id);
                if (sent !== undefined && before.id !== card.id) {
                    lastSent.delete(before.id);
                    lastSent.set(card.id, sent);
                }
            }
            else if (cell.kind === 'state' && live && !card.undoAll && cell.text === before.cell.text && isLive(card)) {
                const { held, seed } = before.cell;
                card.cell = { kind: 'state', text: cell.text, ...(held !== undefined ? { held, ...(seed !== undefined ? { seed } : {}) } : {}) };
            }
        }
        for (const [id, run] of [...runs]) {
            runs.delete(id);
            const now = moved.get(id);
            if (now) runs.set(now, run);
        }
        for (const [id, count] of [...late]) {
            late.delete(id);
            const now = moved.get(id);
            if (now) late.set(now, count);
        }
        // A tick waiting for its turn was the old shape's, and is not given.
        pending.clear();
    };
    /**
     * Whether `card` is a state a clock or keys move: its Next value reads
     * one, or reads TRIGGER on a sheet that has one.
     */
    const isLive = (card: Card, seen = new Set<string>()): boolean => {
        const next = card.next;
        if (card.cell?.kind !== 'state' || !next || seen.has(card.id)) return false;
        seen.add(card.id);
        const reader = sheetOf(card);
        const live = (input: Card): boolean => input.cell?.kind === 'clock' || input.cell?.kind === 'keys' || input.cell?.kind === 'serial';
        if (!byChange(card)) {
            return sheets.some((each) => each.children.some((input) => live(input) &&
                ((!(card.still ?? []).includes(input.id) && namesReach(namesOf(next, cardScope(card)) ?? [], input, each, reader)) || (each === reader && readsTrigger(next, reader, cardScope(card))))));
        }
        // A state that moves by change moves with a clock or keys it reaches, or with a state they move.
        const reach = reachOf(card);
        return sheets.some((each) => each.children.some((input) => reach.has(input.id) && (live(input) || isLive(input, seen))));
    };
    // Ctrl+Z and Ctrl+Y (Ctrl+Shift+Z too) anywhere on the Sheet but in a
    // field, which keeps its own undo for the text being typed.
    // On the document, so that they work while nothing has the focus too
    // (a button pressed on a sheet's back can be drawn again, and the focus
    // lost with it), as long as the Sheet shows.
    document.addEventListener('keydown', (event) => {
        if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
        const target = event.target as HTMLElement;
        const nowhere = target === document.body || target === document.documentElement;
        if (!(root.contains(target) || (nowhere && root.isConnected && root.getClientRects().length > 0))) return;
        const key = event.key.toLowerCase();
        if (key === 'pageup' || key === 'pagedown') {
            if (flipped) return;
            if (key === 'pageup') turnBack();
            else if (active < sheets.length - 1) showSheetAt(active + 1);
            event.preventDefault();
            return;
        }
        if (target.closest('input, textarea, [contenteditable="true"]')) return;
        if (key === 'e' && !event.shiftKey) {
            // The dev mode and the ops mode, in turn (U-03).
            event.preventDefault();
            if (!flipped) setUsing(!using);
            return;
        }
        // Duplicating, grouping and restacking are the dev mode's.
        if (using && (key === 'd' || key === 'g' || event.code === 'BracketRight' || event.code === 'BracketLeft')) {
            event.preventDefault();
            return;
        }
        if (key === 'd' && !event.shiftKey) {
            // Duplicate, as a drawing program's Ctrl+D (Cmd+D) is, never the browser's bookmark.
            event.preventDefault();
            if (!flipped) duplicate();
            return;
        }
        if (key === 'g') {
            // Group, and with Shift ungroup, as a drawing program's Ctrl+G is.
            event.preventDefault();
            if (!flipped && chosenCards().length > 0) group(!event.shiftKey);
            return;
        }
        if (event.code === 'BracketRight' || event.code === 'BracketLeft') {
            // In front of or behind, as a drawing program's Ctrl+] and Ctrl+[ are; with Shift, all the way.
            event.preventDefault();
            if (!flipped && chosenCards().length > 0) {
                const front = event.code === 'BracketRight';
                restack(event.shiftKey ? (front ? 'front' : 'back') : (front ? 'forward' : 'backward'));
            }
            return;
        }
        if (key === 'z' && !event.shiftKey) undo();
        else if (key === 'y' || (key === 'z' && event.shiftKey)) redo();
        else return;
        event.preventDefault();
    });

    // Escape when nothing has the keyboard (a button pressed on the sheet's
    // back can be drawn again, and the focus lost with it): it turns the
    // back over, or lets go of what is chosen, as it does on the canvas.
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !root.isConnected || root.getClientRects().length === 0) return;
        const focused = document.activeElement;
        if (focused && focused !== document.body) return;
        if (document.querySelector('.menu-bar-list')) return;
        if (flipped) flip(false);
        else if (picked.size > 0) pick([]);
        else if (selection) select(null);
        else return;
        event.preventDefault();
        scroller.focus({ preventScroll: true });
    });
    // Delete or Backspace when nothing has the keyboard deletes what is
    // chosen, as on the canvas, so it never takes a second click.
    document.addEventListener('keydown', (event) => {
        if (event.key !== 'Delete' && event.key !== 'Backspace') return;
        if (event.ctrlKey || event.metaKey || event.altKey) return;
        if (flipped || drawMode || editor || !root.isConnected || root.getClientRects().length === 0) return;
        const focused = document.activeElement;
        if (focused && focused !== document.body) return;
        if (document.querySelector('.menu-bar-list') || chosenCards().length === 0) return;
        event.preventDefault();
        deleteKey();
        scroller.focus({ preventScroll: true });
    });

    // ── Sheets: turning through them, and each one's back ───────────────────
    const showSheetAt = (index: number): void => {
        if (index === active) return;
        opened = null;
        editor?.blur();
        // Keys listen on the shown sheet alone: those left go quiet, letting go of what they held without moving anything.
        let quieted = false;
        for (const card of sheet().children) {
            if (card.cell?.kind === 'keys' && (card.cell.keysHeld ?? []).length > 0) {
                card.cell = { ...card.cell, keysHeld: [], keysPressed: [] };
                unpainted.add(card.id);
                quieted = true;
            }
        }
        if (quieted) recompute();
        active = index;
        flipped = false;
        backOf = null;
        selection = null;
        picked = new Set();
        toast('');
        draw();
        scroller.scrollTo({ left: 0, top: 0 });
        onChanged();
    };

    const addSheet = (): void => {
        // A new sheet is written in the language of the one it follows.
        sheets.push(newSheet(sheets, makeId, false, sheet().language, Math.random, (name) => rules.reserved(name)));
        showSheetAt(sheets.length - 1);
        changed();
    };

    /** The sheet after this one, or a new one after the last. */
    const turnForward = (): void => {
        const at = openShape();
        if (at) {
            const siblings = openedSiblings(at);
            const next = siblings[siblings.indexOf(at) + 1];
            if (next) openAt(next);
            return;
        }
        if (active < sheets.length - 1) showSheetAt(active + 1);
        else addSheet();
    };
    const turnBack = (): void => {
        const at = openShape();
        if (at) {
            const siblings = openedSiblings(at);
            const before = siblings[siblings.indexOf(at) - 1];
            if (before) openAt(before);
            return;
        }
        if (active > 0) showSheetAt(active - 1);
    };

    /** The buttons at the page's sides: none before the first sheet, and + after the last; and the sheet's place among them. */
    function paintTurns(): void {
        scroller.setAttribute('aria-label', callbacks.projectName?.() || 'Project');
        surface.setAttribute('aria-label', (openShape() ?? sheet()).name);
        const at = openShape();
        if (at) {
            // An open shape's place: the shapes it lies in, from its sheet down, and which of its siblings it is.
            const siblings = openedSiblings(at);
            const place = siblings.indexOf(at);
            const path = openedPath(at);
            // Where it lies, from its sheet down, so an opened shape is never taken for a sheet (U-05).
            sheetPlace.replaceChildren(el('span', 'canvas-sheet-place-name', path), el('span', 'canvas-sheet-place-count', `${place + 1}/${siblings.length}`));
            sheetPlace.title = `${at.name} is open: press to go back up (Escape goes back to ${homeOf(at).name})`;
            sheetPlace.dataset.baseTitle = sheetPlace.title;
            sheetPlace.setAttribute('aria-label', `${path}, shape ${place + 1} of ${siblings.length}: go back up`);
            previousBtn.hidden = place <= 0;
            nextBtn.classList.remove('is-add');
            nextBtn.hidden = place >= siblings.length - 1;
            nextBtn.setAttribute('aria-label', 'Next shape');
            nextBtn.title = 'The shape after this one, in the same shape';
            const arrow = nextBtn.querySelector('svg');
            if (arrow) arrow.innerHTML = ICONS.next;
            return;
        }
        nextBtn.hidden = false;
        // The sheet's name and its place, so where one is is always seen (U-05);
        // on a phone, where the panel lies under the page, the project's name before it (U-10).
        const project = isNarrow() ? callbacks.projectName?.() ?? '' : '';
        sheetPlace.replaceChildren(el('span', 'canvas-sheet-place-name', project ? `${project} › ${sheet().name}` : sheet().name), el('span', 'canvas-sheet-place-count', `${active + 1}/${sheets.length}`));
        // A clock running on another sheet is marked here, as it keeps running unseen (B-5).
        const elsewhere = sheets.filter((each, index) => index !== active && runningClocks(each).length > 0).map((each) => each.name);
        sheetPlace.classList.toggle('has-clock-elsewhere', elsewhere.length > 0);
        sheetPlace.title = elsewhere.length > 0
            ? `A clock runs on ${elsewhere.join(', ')}: press to stop it or go there (Ctrl+PageUp / Ctrl+PageDown turn one sheet)`
            : 'Go to another sheet (Ctrl+PageUp / Ctrl+PageDown turn one sheet)';
        sheetPlace.dataset.baseTitle = sheetPlace.title;
        sheetPlace.setAttribute('aria-label', `${sheet().name}, sheet ${active + 1} of ${sheets.length}${elsewhere.length > 0 ? `, a clock runs on ${elsewhere.join(', ')}` : ''}: go to another sheet`);
        previousBtn.hidden = active === 0;
        const last = active === sheets.length - 1;
        nextBtn.classList.toggle('is-add', last);
        nextBtn.setAttribute('aria-label', last ? 'Add sheet' : 'Next sheet');
        nextBtn.title = last ? 'Add a sheet after this one' : 'The sheet after this one';
        const svg = nextBtn.querySelector('svg');
        if (svg) svg.innerHTML = last ? ICONS.add : ICONS.next;
    }
    previousBtn.addEventListener('click', turnBack);
    nextBtn.addEventListener('click', turnForward);
    /** Every sheet, numbered, the shown one marked: choosing one shows it. */
    const sheetEntries = (): MenuEntry[] => sheets.map((each, index): MenuEntry => {
        const ticking = runningClocks(each).length > 0;
        return {
            label: `${index + 1}  ${each.name}${ticking ? '  ⏱' : ''}`,
            detail: el('span', 'canvas-sheet-entry-shapes', index === active ? '✓' : `${each.children.length}`),
            title: `${each.children.length} ${each.children.length === 1 ? 'shape' : 'shapes'}${ticking ? '; a clock runs on it' : ''}`,
            run: () => showSheetAt(index)
        };
    });
    zoomBtn.addEventListener('click', () => {
        const box = zoomBtn.getBoundingClientRect();
        const entry = (label: string, title: string, kind: Fitting): MenuEntry => ({
            label: fitting === kind && pinched === 1 ? `${label} ✓` : label,
            title,
            run: () => fitTo(kind)
        });
        showPopupMenu({ x: box.left, y: box.bottom + 2 }, 'Zoom', [
            entry('Whole page', 'The whole page in sight, drawn smaller where the canvas is smaller', 'whole'),
            entry('Fit width', 'The page as wide as the canvas, its letters larger on a large screen; the canvas scrolls down', 'width'),
            entry('Actual size', 'The page at its own size, 100%', 'actual')
        ]);
    });
    sheetPlace.addEventListener('click', () => {
        const box = sheetPlace.getBoundingClientRect();
        const at = openShape();
        if (at) {
            // Back up to any shape the open one lies in, or to its sheet.
            const up = [...ancestorsOf(at, sheet().children)];
            showPopupMenu({ x: box.left, y: box.top }, 'Open', [
                ...up.map((each): MenuEntry => ({ label: each.name, run: () => openAt(each) })),
                { label: sheet().name, title: 'The whole sheet', run: () => openAt(null) }
            ]);
            return;
        }
        // Each sheet a clock runs on can have its clocks stopped from here, without going to it (B-5).
        const stops = sheets.filter((each) => runningClocks(each).length > 0).map((each): MenuEntry => ({
            label: `Stop clocks on ${each.name}`,
            title: `Stops ${runningClocks(each).map((clock) => clock.name).join(', ')}`,
            run: () => {
                for (const clock of runningClocks(each)) stopClock(clock);
            }
        }));
        showPopupMenu({ x: box.left, y: box.top }, 'Sheets', [
            ...sheetEntries(),
            ...(stops.length > 0 ? ['separator' as const, ...stops] : []),
            'separator',
            { label: 'Add sheet', icon: menuIcon(ICONS.add), run: () => addSheet() }
        ]);
    });

    // A swipe across the canvas turns the sheet, where the page cannot scroll
    // that way any further, so a swipe that scrolls the page still does.
    let swipe: { x: number; y: number; atLeft: boolean; atRight: boolean } | null = null;
    scroller.addEventListener('touchstart', (event) => {
        const touch = event.touches[0];
        if (event.touches.length !== 1 || !touch || cellUnder(touch.clientX, touch.clientY)) {
            swipe = null;
            return;
        }
        swipe = {
            x: touch.clientX,
            y: touch.clientY,
            atLeft: scroller.scrollLeft <= 0,
            atRight: scroller.scrollLeft >= scroller.scrollWidth - scroller.clientWidth - 1
        };
    }, { passive: true });
    scroller.addEventListener('touchend', (event) => {
        const touch = event.changedTouches[0];
        const start = swipe;
        swipe = null;
        if (!start || !touch || longPressHeld) return;
        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;
        if (Math.abs(dx) < 80 || Math.abs(dy) > Math.abs(dx) / 2) return;
        if (dx > 0 && start.atLeft) turnBack();
        else if (dx < 0 && start.atRight && active < sheets.length - 1) showSheetAt(active + 1);
    }, { passive: true });

    const deleteSheet = (): void => {
        if (sheets.length < 2) return;
        const gone = sheet();
        const count = gone.children.length;
        const shapes = count === 0 ? 'It has no shapes.' : `${count === 1 ? 'Its shape goes' : `Its ${count} shapes go`} with it; a formula that reads them will say so.`;
        // Nothing runs while the question waits.
        stopAll(true);
        if (!window.confirm(`Delete ${gone.name}? ${shapes}`)) return;
        sheets.splice(active, 1);
        deleted.set(gone.name.toUpperCase(), 'sheet');
        for (const card of gone.children) deleted.set(card.name.toUpperCase(), 'shape');
        active = Math.min(active, sheets.length - 1);
        flipped = false;
        backOf = null;
        selection = null;
        toast(`Deleted ${gone.name}.`);
        draw();
        changed();
    };

    /** Stands the shown sheet's page as `orientation`, if every shape still lies on it. */
    /**
     * Stands `card` as `orientation`, as a sheet's page is stood: its width
     * and height change places, its top-left kept, if it then still lies on
     * the page.
     */
    const turnShape = (card: Card, orientation: Orientation): void => {
        if (orientationOf(card) === orientation || card.rows === card.columns) return;
        if (!rectHolds(roomOf(card), { x: card.x, y: card.y, width: card.rows * SQUARE, height: card.columns * SQUARE })) {
            toast(`${card.name} cannot stand ${orientation === 'portrait' ? 'upright' : 'wide'} here: it would lie past the page's edge. Move it first.`);
            return;
        }
        resizeCard(card, card.columns, card.rows);
        toast('');
        draw();
        changed();
    };
    /** Deletes `shape`, from its back, and turns back to the sheet. */
    const deleteShapeFromBack = (shape: Card): void => {
        flip(false);
        selection = null;
        picked = new Set([shape.id]);
        deleteCard();
    };
    const turnPage = (orientation: Orientation): void => {
        const shown = sheet();
        if (orientationOf(shown) === orientation) return;
        if (!cardsFitPage(shown.children, orientation)) {
            toast(`The page cannot stand ${orientation === 'portrait' ? 'upright' : 'wide'}: some shapes would lie past its edge. Move them in first.`);
            return;
        }
        setOrientation(shown, orientation);
        toast('');
        draw();
        onChanged();
    };

    /**
     * Turns the shown sheet over, to its back or to its face, as a card is
     * turned: the page narrows to an edge and opens again on the other side.
     */
    /**
     * A large editor over the page for code of many lines: numbered lines,
     * the line an error names (`Line 3: …`) marked, Ctrl+Enter or Apply
     * putting it in and showing what is wrong now (`problem`), Close or
     * Escape closing it. Names are offered under the caret as in the formula
     * bar (`assist.names`), and given `assist.trial`, a formula typed under
     * the code is worked out with the code as written, before it is applied,
     * from the shapes' values (W-07).
     */
    function openCodeEditor(
        title: string,
        text: string,
        apply: (text: string) => string | null | void,
        problem: () => string | null,
        assist?: {
            readonly names: (context: NameContext) => readonly string[];
            readonly describe?: (name: string) => string | undefined;
            readonly trial?: (code: string, formula: string) => { readonly text: string; readonly error: boolean };
        }
    ): HTMLElement {
        const shade = el('div', 'code-editor-shade');
        const box = el('div', 'code-editor');
        box.setAttribute('role', 'dialog');
        box.setAttribute('aria-label', title);
        const heading = el('div', 'code-editor-title', title);
        const body = el('div', 'code-editor-body');
        const gutter = el('div', 'code-editor-gutter');
        gutter.setAttribute('aria-hidden', 'true');
        const field = el('textarea', 'code-editor-field');
        field.spellcheck = false;
        field.autocomplete = 'off';
        field.value = text;
        field.setAttribute('aria-label', title);
        const status = el('p', 'code-editor-status');
        /** Why the text last applied was refused, said until the next is applied; the text is kept to be put right. */
        let refused: string | null = null;
        let applied = text;
        const paint = (): void => {
            const lines = field.value.split('\n').length;
            const wrong = refused ?? problem();
            const at = wrong ? Number(/(?:^|: )Line ([0-9]+):/u.exec(wrong)?.[1] ?? 0) : 0;
            gutter.replaceChildren(...Array.from({ length: lines }, (_, index) => el('span', index + 1 === at ? 'is-error' : '', String(index + 1))));
            gutter.scrollTop = field.scrollTop;
            status.classList.toggle('is-error', wrong !== null);
            status.textContent = wrong ?? 'Ctrl+Enter applies; Escape or Close applies and closes';
        };
        const put = (): void => {
            refused = apply(field.value) ?? null;
            if (refused === null) applied = field.value;
            paint();
            recompute(paint);
        };
        const offered = assist ? [offerSuggestions(field, assist.names, assist.describe)] : [];
        const close = (): void => {
            for (const each of offered) each.dispose();
            shade.remove();
            scroller.focus({ preventScroll: true });
        };
        // Escape and Close alike apply what was written, so a long Word is never lost; text refused stays open to be put right.
        const leave = (): void => {
            if (field.value !== applied) put();
            if (refused === null) close();
        };
        field.addEventListener('input', paint);
        field.addEventListener('scroll', () => { gutter.scrollTop = field.scrollTop; });
        field.addEventListener('keydown', (event) => {
            if (composing(event)) return;
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                put();
            } else if (event.key === 'Escape') {
                event.preventDefault();
                leave();
            } else if (event.key === 'Tab' && !event.shiftKey) {
                event.preventDefault();
                field.setRangeText('  ', field.selectionStart, field.selectionEnd, 'end');
                paint();
            }
            event.stopPropagation();
        });
        const applyButton = el('button', 'btn', 'Apply');
        applyButton.type = 'button';
        applyButton.addEventListener('click', put);
        const closeButton = el('button', 'btn', 'Close');
        closeButton.type = 'button';
        closeButton.addEventListener('click', leave);
        const actions = el('div', 'code-editor-actions');
        actions.append(status, applyButton, closeButton);
        body.append(gutter, field);
        box.append(heading, body);
        const trial = assist?.trial;
        if (trial) {
            // A formula tried with the code as written, not yet applied: Enter works it out from the shapes' values.
            const row = el('div', 'code-editor-trial');
            const label = el('label', 'code-editor-trial-label', 'Try');
            const tried = el('textarea', 'code-editor-trial-field');
            tried.rows = 1;
            tried.spellcheck = false;
            tried.autocomplete = 'off';
            tried.placeholder = 'A formula, such as price TWICE: Enter works it out with the code above';
            tried.setAttribute('aria-label', 'A formula to try with the code above');
            label.htmlFor = tried.id = `code-editor-trial-${Date.now()}`;
            const answer = el('output', 'code-editor-trial-answer');
            answer.setAttribute('aria-live', 'polite');
            tried.addEventListener('keydown', (event) => {
                if (composing(event)) return;
                if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault();
                    if (tried.value.trim() === '') return;
                    const found = trial(field.value, tried.value);
                    answer.textContent = found.text;
                    answer.title = found.text;
                    answer.classList.toggle('is-error', found.error);
                } else if (event.key === 'Escape') {
                    event.preventDefault();
                    leave();
                }
                event.stopPropagation();
            });
            offered.push(offerSuggestions(tried, assist.names, assist.describe));
            row.append(label, tried, answer);
            box.append(row);
        }
        box.append(actions);
        shade.append(box);
        shade.addEventListener('pointerdown', (event) => {
            if (event.target === shade) closeButton.click();
        });
        // Inside the page, where its keys (Escape) are the Sheet's to take.
        root.append(shade);
        // Painted again when what `problem` reads is worked out.
        shade.addEventListener('repaint', paint);
        paint();
        field.focus();
        return shade;
    }

    /**
     * The shown sheet's language's shared code in the large editor; what it
     * applies goes in as the back's field puts it in (`apply`), or else as
     * one change of the workbook.
     */
    function openSharedEditor(apply?: (text: string) => { refused: string | null; slip: string | null }): void {
        const written = guest();
        const name = written.name;
        if (!written.setLibrary) {
            toast(`${name} keeps no shared code.`);
            return;
        }
        const code = (): string => libraries.get(name) ?? '';
        // The code as stored may not read (a workbook saved before it was checked); once applied, it does.
        let stored = code().trim() === '' ? null : written.setLibrary?.(code()) ?? null;
        openCodeEditor(`Shared code (${name})`, code(), (text) => {
            const { refused, slip } = apply ? apply(text) : applySharedCode(name, text);
            if (refused === null) stored = slip;
            return refused;
        }, () => stored, {
            names: (context) => (context.quoted ? [] : [...trialNames(), ...(written.words?.() ?? [])]),
            describe: (word) => written.describe?.(word),
            trial: (text, formula) => tryWithCode(written, text, formula)
        });
    }

    /** The shown sheet's shapes by name, then the other sheets' as `Sheet.name`: what a formula tried in the shared code's editor may read. */
    function trialNames(): string[] {
        const home = sheet();
        return [
            ...home.children.filter((each) => !each.line).map((each) => each.name),
            ...sheets.filter((each) => each !== home).flatMap((each) => each.children.filter((shape) => !shape.line).map((shape) => `${each.name}.${shape.name}`))
        ];
    }

    /**
     * Works `formula` out as a shape of the shown sheet would, with `code` as
     * the shared code of `written`'s language, before it is applied; the code
     * in force is put back at once, so no shape changes (W-07).
     */
    function tryWithCode(written: GuestLanguage, code: string, formula: string): { text: string; error: boolean } {
        const inForce = libraries.get(written.name) ?? '';
        const set = written.setLibrary ? (text: string) => written.setLibrary!(text) : undefined;
        if (!set) return { text: `${written.name} keeps no shared code.`, error: true };
        try {
            const problem = set(code);
            if (problem !== null) return { text: problem, error: true };
            const read = written.read(formula);
            if (isGuestError(read)) return { text: read.error, error: true };
            const given: Record<string, GuestValue> = {};
            for (const reference of read.names) {
                const [sheetName, shapeName] = reference.includes('.') ? reference.split('.', 2) as [string, string] : [sheet().name, reference];
                const shape = sheetNamed(sheetName)?.children.find((each) => !each.line && each.name.toUpperCase() === shapeName.toUpperCase());
                if (!shape) return { text: `${reference} is no shape and no word.`, error: true };
                const value = values.get(shape.id)?.value;
                if (value === undefined) return { text: `${reference} has no value now.`, error: true };
                given[reference] = value;
            }
            const found = written.evaluate(formula, given);
            return isGuestError(found) ? { text: found.error, error: true } : { text: `= ${showValue(found)}`, error: false };
        } finally {
            set(inForce);
        }
    }

    /**
     * Sets the shared code of the language named, as one change of the
     * workbook, and says what it did: why it was refused, else a slip in code that was set. Code that
     * cannot be read, or that defines a Word with a shape's name, is refused
     * and the formulas keep the code before (W-02, W-08); a word the code
     * does not know is said at once, as is how many shapes a change leaves
     * with a formula in error, where (W-01, W-03).
     */
    function applySharedCode(name: string, code: string): { refused: string | null; slip: string | null } {
        const done = setSharedCode(name, code);
        if (done.refused !== null) toast(done.refused);
        return done;
    }
    function setSharedCode(name: string, code: string): { refused: string | null; slip: string | null } {
        const was = libraries.get(name) ?? '';
        if (was === code) return { refused: null, slip: null };
        const written = guests.get(name);
        // The shapes and sheets whose formulas are in this language: a Word may not take one's name.
        const named: { name: string; where: string; id: string }[] = [
            ...sheets.filter((each) => languageOf(each) === name).map((each) => ({ name: each.name, where: each.name, id: each.id })),
            ...sheets.flatMap((each) => each.children.filter((card) => !card.line && languageOf(cardScope(card)) === name)
                .map((card) => ({ name: card.name, where: `${each.name}.${card.name}`, id: card.id })))
        ];
        const clashedBefore = new Set(named.filter((each) => written?.reserved(each.name)).map((each) => each.id));
        const wordsBefore = new Set((written?.words?.() ?? []).map((each) => each.toUpperCase()));
        const putBack = (): void => {
            libraries.set(name, was);
            applyLibrary(name);
        };
        libraries.set(name, code);
        const problem = applyLibrary(name);
        if (problem !== null) {
            putBack();
            return { refused: `${sentence(problem)} Not applied: formulas keep the shared code as it was until this is put right.`, slip: null };
        }
        const clashing = named.filter((each) => !clashedBefore.has(each.id) && written?.reserved(each.name));
        if (clashing.length > 0) {
            putBack();
            const list = clashing.slice(0, 5).map((each) => each.where).join(', ') + (clashing.length > 5 ? ', …' : '');
            return { refused: `The shared code defines a Word named as ${clashing.length === 1 ? 'a shape is' : `${clashing.length} shapes are`} (${list}). Not applied: rename the Word or the ${clashing.length === 1 ? 'shape' : 'shapes'}.`, slip: null };
        }
        // A sheet's back left showing shows the code as it is now.
        const field = document.getElementById('sheet-back-shared-code');
        if (field instanceof HTMLTextAreaElement && guest().name === name) field.value = code;
        const slip = written?.checkLibrary?.(code) ?? null;
        const before = errorCount(values, extraValues).total;
        // One Word gone and one come is a Word renamed: the formulas that call it follow, as a shape's rename is followed (W-05).
        const wordsAfter = written?.words?.() ?? [];
        const gone = [...wordsBefore].filter((each) => !wordsAfter.some((word) => word.toUpperCase() === each));
        const come = wordsAfter.filter((each) => !wordsBefore.has(each.toUpperCase()));
        const followed = gone.length === 1 && come.length === 1
            ? renameWordCalls(sheets, rules, gone[0]!, come[0]!, (scope) => languageOf(scope) === name) : 0;
        if (followed > 0) draw();
        onChanged();
        engine.reset();
        recompute((results) => {
            const failing = errorCount(results, extraValues);
            const parts: string[] = [];
            if (followed > 0) parts.push(`${followed} ${followed === 1 ? 'shape calls' : 'shapes call'} ${come[0]} now, in place of ${gone[0]}.`);
            if (slip !== null) parts.push(sentence(slip));
            if (failing.total > before) {
                parts.push(`${failing.total} ${failing.total === 1 ? 'shape has' : 'shapes have'} a formula in error (${failing.where}${before > 0 ? `; ${before} did before` : ''}). Undo (Ctrl+Z) puts the shared code back.`);
            }
            if (parts.length > 0) toast(parts.join(' '));
        });
        return { refused: null, slip };
    }
    /** `text` ending as a sentence does. */
    function sentence(text: string): string {
        return /[.?!]$/u.test(text) ? text : `${text}.`;
    }

    /** The shared code's field on a sheet's back: the code of the sheet's language, with whether it can be read. */
    function sharedCode(): HTMLElement {
        const written = guest();
        const name = written.name;
        const code = (): string => libraries.get(name) ?? '';
        const box = el('div', 'sheet-back-shared');
        const label = el('label', 'sheet-back-label', 'Shared code');
        const field = el('textarea', 'sheet-back-code');
        field.id = 'sheet-back-shared-code';
        label.htmlFor = field.id;
        field.spellcheck = false;
        field.autocomplete = 'off';
        field.rows = 8;
        field.value = code();
        field.title = `Every ${name} formula, on any sheet written in ${name}, may use what this defines; it reads no shape`;
        field.placeholder = (written.examples ?? AJISAI_EXAMPLES).sharedCode;
        const status = el('p', 'sheet-back-note');
        const paint = (problem: string | null): void => {
            status.classList.toggle('is-error', problem !== null);
            status.textContent = problem ?? `For every ${name} sheet. Applied on leaving the field or Ctrl+Enter`;
        };
        paint(code().trim() === '' ? null : written.setLibrary?.(code()) ?? null);
        const commit = (): { refused: string | null; slip: string | null } => {
            if (field.value === code()) return { refused: null, slip: null };
            const done = applySharedCode(name, field.value);
            paint(done.refused ?? done.slip);
            return done;
        };
        field.addEventListener('change', () => { commit(); });
        field.addEventListener('keydown', (event) => {
            if (composing(event)) return;
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                commit();
            }
            event.stopPropagation();
        });
        const large = backButton('Large editor', ICONS.expand, `Open the shared code (${name}) in a large editor`, '', 'Enlarge');
        large.addEventListener('click', () => openSharedEditor((text) => {
            field.value = text;
            return commit();
        }));
        const head = el('div', 'sheet-back-shared-head');
        head.append(label);
        // Ready-made charts as the language's own code, for the owner to change (V: Meter and Graph as shared code).
        const charts = written.chartCode;
        if (charts) {
            const words = charts.names.filter((each) => !each.startsWith('_'));
            const add = backButton('Add chart code', ICONS.chart, `Add ${words.join(', ')} to the shared code (${name}), as code you can change`, '', 'Charts');
            add.addEventListener('click', () => {
                const defined = charts.definedIn(code());
                if (defined.length > 0) {
                    toast(`The shared code already defines ${defined.join(', ')}; the chart code was not added, so nothing is defined twice.`);
                    return;
                }
                const before = code().trimEnd();
                field.value = before === '' ? charts.code : `${before}\n\n${charts.code}`;
                commit();
                toast(`Added ${words.join(', ')} to the shared code; a comment above each says how to use it.`);
            });
            head.append(add);
        }
        head.append(large);
        box.append(head, field, status);
        return box;
    }

    function flip(back: boolean, of: Card | null = null): void {
        if (flipped === back) return;
        backOf = back ? of : null;
        // The clocks stop while the sheet's back shows: nothing moves unseen.
        if (back) stopAll(true);
        editor?.blur();
        selection = null;
        picked = new Set();
        const swap = (): void => {
            flipped = back;
            draw();
            if (back) {
                scroller.scrollTo({ left: 0, top: 0 });
                surface.querySelector<HTMLInputElement>('.sheet-back-name')?.focus({ preventScroll: true });
            }
            else {
                scroller.focus({ preventScroll: true });
                driveClocks();
            }
        };
        const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;
        if (still || typeof surface.animate !== 'function') {
            swap();
            return;
        }
        surface.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: 140, easing: 'ease-in' }).finished
            .then(() => {
                swap();
                // The sheet's place is placed again once the page has turned whole: measured while it turns, it stood off centre (U-12).
                surface.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: 140, easing: 'ease-out' }).finished
                    .then(placeFoot, () => undefined);
            })
            .catch(swap);
    }

    /**
     * The sheet's back, in the water's moving gradient, which shows through
     * the name field as through the formula bar's: its name, named as a
     * shape is and read in formulas as `Sheet1.price`; which way its page
     * stands; printing; deleting it; and turning it back over.
     */
    /**
     * The back of the shape turned over: the shown sheet's, or any shape's
     * on it, one and the same for both, as a sheet is a shape that holds
     * shapes. Its name, which way it stands, its language, the workbook's
     * shared code, Print and Delete.
     */
    function sheetBack(): HTMLElement {
        surface.classList.add('is-back');
        followFormulaBar(surface);
        const home = sheet();
        const shown: Card = backOf ?? home;
        const isSheet = backOf === null;
        const kind = isSheet ? 'sheet' : 'shape';
        /** Where `shown`'s language is decided: itself if it names one, else its sheet. */
        const scope = (): Scope => (isSheet ? home : cardScope(shown));
        const back = el('div', 'sheet-back');
        // Which of its siblings it is: of the sheets, or of the shapes lying on what it lies on.
        const holder = isSheet ? home : homeOf(shown);
        const siblings = isSheet ? sheets : home.children.filter((card) => !card.line && (card.parent ?? home.id) === (holder === home ? home.id : holder.id));
        const place = siblings.indexOf(shown as Sheet) + 1;
        const where = el('p', 'sheet-back-where', `${place} / ${siblings.length}`);
        where.title = isSheet ? `Sheet ${place} of ${sheets.length}` : `Shape ${place} of ${siblings.length} in ${holder.name}`;
        const name = el('input', 'sheet-back-name');
        name.value = shown.name;
        name.spellcheck = false;
        name.autocomplete = 'off';
        name.maxLength = 40;
        name.setAttribute('aria-label', isSheet ? 'Sheet name' : 'Shape name');
        name.title = isSheet
            ? 'The sheet\'s name, read in formulas as a shape\'s is (Sheet1.price): type a new one and press Enter'
            : `The shape's name, read in formulas (${home.name}.${shown.name}, or alone on ${home.name}): type a new one and press Enter`;
        const commit = (keep = false): boolean => {
            const typed = name.value.trim();
            if (typed === shown.name) return true;
            const problem = nameProblem(sheets, shown, typed, rules, (isSheet ? reservedBy(typed) : reservedBy(typed, home) ?? reservedBy(typed, scope())) ?? guest().name);
            if (problem === null && (isSheet ? renameSheet(sheets, home, typed, rules) : renameCard(sheets, shown, typed, rules))) {
                toast('');
                changed();
                return true;
            }
            toast(`${problem ?? `'${typed}' cannot be a name`}. ${shown.name} keeps its name.`);
            if (!keep) name.value = shown.name;
            return false;
        };
        name.addEventListener('keydown', (event) => {
            if (composing(event)) return;
            event.stopPropagation();
            if (event.key === 'Enter') {
                commit(true);
                name.select();
            } else if (event.key === 'Escape') {
                name.value = shown.name;
                flip(false);
            }
        });
        name.addEventListener('blur', () => commit());
        selectOnEntry(name);
        const choice = (label: string, pressed: boolean, run: () => void, icon?: string): HTMLButtonElement => {
            const button = icon ? backButton(label, icon) : el('button', 'btn sheet-back-btn', label);
            button.type = 'button';
            button.setAttribute('aria-pressed', String(pressed));
            button.addEventListener('click', run);
            return button;
        };
        // Each choice is a row of the same form: what it is about, then its buttons.
        const setting = (label: string, ...choices: HTMLElement[]): HTMLElement => {
            const row = el('div', 'sheet-back-setting');
            const buttons = el('div', 'sheet-back-choices');
            buttons.setAttribute('role', 'group');
            buttons.setAttribute('aria-label', label);
            buttons.append(...choices);
            row.append(el('span', 'sheet-back-label', label), buttons);
            return row;
        };
        const turnTo = (orientation: Orientation): void => (isSheet ? turnPage(orientation) : turnShape(shown, orientation));
        const standing = setting(isSheet ? 'Page' : 'Standing',
            choice('Landscape', orientationOf(shown) === 'landscape', () => turnTo('landscape'), ICONS.landscape),
            choice('Portrait', orientationOf(shown) === 'portrait', () => turnTo('portrait'), ICONS.portrait)
        );
        // Each sheet's own language, chosen on its back: sheets of one workbook may be written in different ones.
        const tongues: HTMLButtonElement[] = [];
        for (const name of languages.names) {
            tongues.push(choice(name, name === languageOf(scope()), () => {
                if (name === languageOf(scope()) || starting !== null) return;
                const before = errorCount(values, extraValues).total;
                const change = (): void => {
                    startLanguages([name], () => {
                        // A shape given the language of what it lies on names none of its own: it follows that.
                        if (!isSheet && name === languageOf(scopeOf(homeOf(shown), home))) delete shown.language;
                        else shown.language = name;
                        noteLanguage();
                        linked = null;
                        changed();
                        everyNext = true;
                        recompute(announceLanguage(shown, before));
                    });
                    draw();
                };
                // What the change would break is said, and asked, first: either way, to any language.
                toast(`Working ${shown.name} out in ${name}…`);
                void foresee(shown, name).then((failing) => {
                    if (failing === null) {
                        toast(`${name} could not be started; ${shown.name}'s formulas stay in ${guestOf(scope()).name}.`);
                        return;
                    }
                    toast('');
                    if (failing.total <= before) change();
                    else if (window.confirm(`Write ${shown.name}'s formulas in ${name}? ${failing.total} ${failing.total === 1 ? 'shape' : 'shapes'} would have a formula in error (${failing.where})${before > 0 ? `, against ${before} now` : ''}. ${isSheet ? 'Other sheets keep their languages' : `The rest of ${home.name} stays in ${languageOf(home)}`}. Undo changes it back.`)) change();
                });
            }));
        }
        const written = setting('Language', ...tongues);
        written.title = isSheet
            ? `The language ${shown.name}'s formulas are written in; other sheets keep theirs, and a shape may name its own`
            : `The language ${shown.name}'s formulas are written in; its sheet's (${languageOf(home)}) unless chosen here`;
        const credited = guest().credit;
        const credit = credited ? el('p', 'sheet-back-credit') : null;
        if (credit && credited) {
            const licenses = el('a', '', 'Licenses');
            licenses.href = credited.href;
            licenses.target = '_blank';
            licenses.rel = 'noopener';
            credit.append(`${credited.text} · `, licenses);
        }
        // Shared code, for a language that keeps it with the workbook:
        // definitions every formula may use, which read no shape.
        const shared = guest().setLibrary ? sharedCode() : null;
        const actions = el('div', 'sheet-back-row');
        const print = backButton('Print…', ICONS.print, `Print this ${kind}`, '', 'Print');
        print.addEventListener('click', () => {
            // A shape is printed alone, filling the paper; a sheet, its whole page.
            printing = isSheet ? null : shown;
            window.print();
        });
        actions.append(print);
        if (callbacks.files) actions.append(...workbookFileButtons(callbacks.files));
        // A bar along the back's top: Turn back over at its start, which
        // sheet this is in the middle, Delete sheet at its end, apart from
        // the rest and from each other, and nothing at the foot, where a
        // phone's keyboard may cover it.
        const over = backButton('Turn back over', ICONS.flip, 'Turn back over (Escape)', 'sheet-back-over', 'Turn over');
        // While a language starts, the back waits for it: the button says so and is pressed after.
        if (starting !== null) {
            over.disabled = true;
            over.title = `Starting ${starting}…`;
            over.querySelector('.sheet-back-word')!.textContent = `Starting ${starting}…`;
        }
        over.addEventListener('click', () => flip(false));
        const bar = el('div', 'sheet-back-bar');
        bar.append(over, where, isSheet
            ? sheets.length > 1 ? holdToDelete() : el('span', 'sheet-back-spacer')
            : holdToDelete(shown));
        const settings = el('div', 'sheet-back-settings');
        settings.append(name, standing, written, ...(shared ? [shared] : []), ...(credit ? [credit] : []), actions);
        back.append(bar, settings);
        return back;
    }

    /**
     * Save workbook… writes the whole workbook, every sheet, to a JSON file;
     * Open workbook… reads one back in its place, after asking, as the
     * workbook is opened when the app starts: nothing before it to undo.
     */
    function workbookFileButtons(files: WorkbookFiles): HTMLButtonElement[] {
        const save = backButton('Save workbook…', ICONS.save, 'Save the whole workbook, every sheet, to a file', '', 'Save');
        save.addEventListener('click', () => {
            // Named by the project, so files of different projects are told apart (U-10).
            const project = callbacks.projectName?.().trim().replace(/[\\/:*?"<>|]+/gu, '_') ?? '';
            files.save(`${project === '' ? 'workbook' : project}.json`, toWorkbookFile(saveWorkbook()))
                .then((saved) => toast(`Workbook saved as ${saved.filename}.`))
                .catch((error: unknown) => toast(`The workbook could not be saved: ${error instanceof Error ? error.message : String(error)}`));
        });
        const open = backButton('Open workbook…', ICONS.open, callbacks.openAsProject ? 'Open a workbook file as a new project, beside this one' : 'Open a workbook file in place of this one', '', 'Open');
        open.addEventListener('click', () => {
            files.open()
                .then((opened) => {
                    if (opened === null) return;
                    const read = readWorkbookFile(opened.text);
                    if ('error' in read) {
                        toast(`${opened.filename} cannot be opened. ${read.error}`);
                        return;
                    }
                    if (callbacks.openAsProject) {
                        callbacks.openAsProject(read.book, opened.filename);
                        return;
                    }
                    if (!window.confirm(`Open ${opened.filename} in place of this workbook? Every sheet is replaced, and this cannot be undone. Save workbook… keeps this one in a file first.`)) return;
                    load(read.book, () => {
                        saveSession();
                        toast(`Opened ${opened.filename}.`);
                    });
                })
                .catch((error: unknown) => toast(`The file could not be opened: ${error instanceof Error ? error.message : String(error)}`));
        });
        return [save, open];
    }

    /** How long Delete sheet must be held before it asks, in milliseconds. */
    const HOLD_TO_DELETE = 800;
    /**
     * Delete sheet, which acts only when held: it fills as it is held and,
     * once full, asks before deleting; a click alone says to hold it.
     */
    function holdToDelete(shape: Card | null = null): HTMLButtonElement {
        const kind = shape ? 'shape' : 'sheet';
        const button = backButton(`Delete ${kind}`, ICONS.trash, `Hold to delete this ${kind}`, 'sheet-back-delete', 'Delete');
        button.style.setProperty('--hold', `${HOLD_TO_DELETE}ms`);
        let timer = 0;
        let held = false;
        const release = (): void => {
            window.clearTimeout(timer);
            button.classList.remove('is-holding');
        };
        button.addEventListener('pointerdown', (event) => {
            if (event.button !== 0) return;
            held = false;
            button.classList.add('is-holding');
            timer = window.setTimeout(() => {
                held = true;
                release();
                if (shape) deleteShapeFromBack(shape);
                else deleteSheet();
            }, HOLD_TO_DELETE);
        });
        for (const type of ['pointerup', 'pointerleave', 'pointercancel'] as const) button.addEventListener(type, release);
        button.addEventListener('contextmenu', (event) => event.preventDefault());
        button.addEventListener('click', () => {
            if (!held) toast(`Hold Delete ${kind} to delete this ${kind}.`);
        });
        return button;
    }

    // A double-click on the empty page turns it over; on its back, a
    // double-click beside the controls turns it back.
    surface.addEventListener('dblclick', (event) => {
        if (flipped) {
            if (!(event.target as HTMLElement).closest('input, button')) flip(false);
            return;
        }
        if (!cellUnder(event.clientX, event.clientY) && !using) flip(true, openShape());
    });

    // ── The toolbar ──────────────────────────────────────────────────────────
    /** Puts `card` on the shown sheet, selected. */
    // ── Background images ───────────────────────────────────────────────────
    /** The longest side, in pixels, a picture is kept at: a larger one is made smaller as it comes in, to keep the workbook light. */
    const LONGEST_PICTURE = 1600;

    /**
     * `file`, a PNG, as a picture a shape can keep, with its size: kept as
     * it is, byte for byte, or, larger than LONGEST_PICTURE on its longer
     * side, made that size, still a PNG; or why it cannot be kept.
     */
    const readPicture = async (file: Blob): Promise<Omit<CardImage, 'fit'> | string> => {
        if (file.type !== 'image/png') return 'Only PNG images can be used';
        let bitmap: ImageBitmap;
        try {
            bitmap = await createImageBitmap(file);
        } catch {
            return 'That image could not be read';
        }
        const scale = Math.min(1, LONGEST_PICTURE / Math.max(bitmap.width, bitmap.height));
        if (scale === 1) {
            const { width, height } = bitmap;
            bitmap.close();
            const src = await new Promise<string>((resolve) => {
                const reader = new FileReader();
                reader.addEventListener('load', () => resolve(String(reader.result)));
                reader.readAsDataURL(file);
            });
            return { src, width, height };
        }
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (context) {
            context.imageSmoothingEnabled = true;
            context.imageSmoothingQuality = 'high';
            context.drawImage(bitmap, 0, 0, width, height);
        }
        bitmap.close();
        return { src: canvas.toDataURL('image/png'), width, height };
    };

    /** Asks for an image file and hands over the picture made from it. */
    const chooseImage = (then: (image: Omit<CardImage, 'fit'>) => void): void => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/png';
        input.addEventListener('change', () => {
            const file = input.files?.[0];
            if (!file) return;
            void readPicture(file).then((read) => {
                if (typeof read === 'string') toast(read);
                else then(read);
            });
        });
        input.click();
    };

    /** The fit the chosen shapes' images share, Stretch when they share none. */
    const imageFit = (cards: readonly Card[]): ImageFit => {
        const fits = new Set(cards.map((card) => card.image?.fit).filter((fit) => fit !== undefined));
        return fits.size === 1 ? [...fits][0]! : 'stretch';
    };

    /** Gives each chosen shape the image `make` makes for it, or takes its image away; one change. */
    const setImage = (make: (card: Card) => CardImage | undefined): void => {
        let changedAny = false;
        for (const card of chosenCards()) {
            const image = make(card);
            if (JSON.stringify(image) === JSON.stringify(card.image)) continue;
            if (image) card.image = image;
            else delete card.image;
            changedAny = true;
        }
        if (!changedAny) return;
        draw();
        onChanged();
    };

    /**
     * The tables given a formula while still the size a new shape is made,
     * by id, each with the step that gave it the formula: each is widened
     * once, when its formula first gives a table, to show its column names
     * and rows, as a pasted table grows; never again as its value changes,
     * and never one whose size was set by hand. The widening is part of
     * the step that wrote the formula, so an undo takes both back.
     */
    const fitPending = new Map<string, string>();
    const fitFormulaTables = (): void => {
        let grown = false;
        for (const [id, step] of [...fitPending]) {
            const card = anyCard(id);
            if (!card || card.cell?.kind !== 'table' || card.cell.text.trim() === '' || card.rows !== DEFAULT_CARD.rows || card.columns !== DEFAULT_CARD.columns) {
                fitPending.delete(id);
                continue;
            }
            const value = values.get(id)?.value;
            const view = value ? tableViewOf(value) : null;
            // A table with no rows yet waits for its first: fitted now it would keep one row's height (U-09).
            if (!view || view.rows.length === 0) continue;
            fitPending.delete(id);
            const { places, grouping } = card.style;
            // About two thousand rows are enough to measure by, as a table's columns are measured.
            const every = Math.max(1, Math.floor(view.rows.length / 2000));
            const sampled = view.rows.filter((_row, index) => index % every === 0 || index === view.rows.length - 1);
            const grid: TableGrid = [view.names, ...sampled.map((row) => row.map((each) => viewSquareText(each, places, grouping === true)))];
            const fit = tableFit(card, grid);
            // No column is typed into on a formula's table, so none is kept empty beside its columns.
            const across = Math.min(fit.across, Math.ceil((tableColumnWidths(grid.length, view.names.length, (r, c) => grid[r]?.[c] ?? '').reduce((sum, width) => sum + width, 0) + 16) / SQUARE));
            if (across <= card.columns && fit.down <= card.rows) continue;
            resizeCard(card, Math.max(card.rows, fit.down), Math.max(card.columns, across));
            unpainted.add(id);
            grown = true;
            if (step === current) {
                const state = snapshot();
                history.amend(state);
                current = state;
            } else onChanged();
        }
        if (!grown) return;
        draw();
        saveSession();
    };
    /** How many rows a table of `rows` (as pasted or dropped, names first when `named`) holds, as the messages say it (V-14). */
    const rowsSaid = (rows: number, named: boolean): string => {
        const body = Math.max(0, named ? rows - 1 : rows);
        const count = `${body.toLocaleString('en-US')} ${body === 1 ? 'row' : 'rows'}`;
        return named ? `${count} + header` : count;
    };
    /** The box `grid` wants, in squares, no wider or taller than from `card`'s top-left to the page's edge (V-12, V-13). */
    const tableFit = (card: Card, grid: TableGrid): { across: number; down: number } => {
        const width = widestRow(grid);
        const widths = tableColumnWidths(grid.length, width, (r, c) => grid[r]?.[c] ?? '');
        const wanted = tableBox(widths, grid.length, SQUARE);
        const room = roomOf(card);
        return {
            across: Math.min(wanted.across, Math.floor((room.x + room.width - card.x) / SQUARE)),
            down: Math.min(wanted.down, Math.floor((room.y + room.height - card.y) / SQUARE))
        };
    };
    /**
     * Makes a new table holding `rows` (a CSV file's), its top-left at
     * `point`, as wide as its columns' text and twenty rows high at most,
     * as far as the page allows.
     */
    const placeTable = (rows: string[][], point: { x: number; y: number }, filename: string): void => {
        const card = newCardAt([], makeId(), point, 4, bookCards(sheets), sheetNames(sheets), Math.random, (name) => rules.reserved(name, sheet()), gridAt());
        if (!card) return;
        const { across, down } = tableFit(card, rows);
        if (across < 1 || down < 1) {
            toast('There is no room for the table there: it would run past the page\'s edge.');
            return;
        }
        resizeCard(card, down, across);
        card.cell = { kind: 'table', text: '', table: rows };
        placeNew(card);
        toast(`${filename} is the table ${card.name}: ${rowsSaid(rows.length, true)}, ${widestRow(rows)} ${widestRow(rows) === 1 ? 'column' : 'columns'}.`);
    };

    /**
     * Makes a new rectangle holding `image`, its top-left at `point` on the
     * canvas (or where a new shape would go), sized in the picture's
     * proportions, unless it would run past the page.
     */
    const placeImage = (image: Omit<CardImage, 'fit'>, point: { x: number; y: number } | null): void => {
        const card = newCardAt([], makeId(), point ?? { x: SQUARE * 2, y: SQUARE * 2 }, 4, bookCards(sheets), sheetNames(sheets), Math.random, (name) => rules.reserved(name, sheet()), gridAt());
        if (!card) return;
        Object.assign(card, imageCardSize(image.width, image.height));
        card.image = { ...image, fit: 'stretch' };
        if (!rectHolds(area(), cardRect(card))) {
            toast('There is no room for the image there: it would run past the page\'s edge.');
            return;
        }
        placeNew(card);
    };

    // An image file dropped on the page, or pasted, becomes a shape holding it.
    scroller.addEventListener('dragover', (event) => {
        if (flipped || using || ![...(event.dataTransfer?.items ?? [])].some((item) => item.kind === 'file')) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });
    scroller.addEventListener('drop', (event) => {
        const files = [...(event.dataTransfer?.files ?? [])];
        if (flipped || using || files.length === 0) return;
        event.preventDefault();
        const file = files.find((each) => each.type === 'image/png');
        const box = surface.getBoundingClientRect();
        const point = { x: (event.clientX - box.left) / zoom, y: (event.clientY - box.top) / zoom };
        const csv = files.find((each) => /\.(csv|tsv)$/iu.test(each.name) || each.type === 'text/csv');
        if (!file && csv) {
            void csv.text().then((text) => placeTable(parseDelimited(text), point, csv.name));
            return;
        }
        if (!file) {
            toast('Only PNG images and CSV files can be used');
            return;
        }
        void readPicture(file).then((read) => {
            if (typeof read === 'string') toast(read);
            else placeImage(read, point);
        });
    });
    // Ctrl+C, Ctrl+X and Ctrl+V (Cmd on a Mac) copy, cut and paste the
    // chosen shapes, anywhere on the Sheet but in a field, which keeps its
    // own for the text being typed.
    const onSheet = (event: Event): boolean => {
        if (flipped || !root.isConnected || root.offsetParent === null) return false;
        const target = event.target instanceof Element ? event.target : null;
        return !target?.closest('input, textarea, [contenteditable="true"]');
    };
    const copyOrCut = (event: ClipboardEvent, cut: boolean): void => {
        if (!onSheet(event) || drawMode || editor || using) return;
        // Text chosen on the page (a message, a value) copies as text.
        if (!(window.getSelection()?.isCollapsed ?? true)) return;
        if (!(cut ? cutCards() : copyCards())) return;
        event.preventDefault();
        event.clipboardData?.setData('text/plain', clipboardText);
    };
    document.addEventListener('copy', (event) => copyOrCut(event, false));
    document.addEventListener('cut', (event) => copyOrCut(event, true));
    document.addEventListener('paste', (event) => {
        if (!onSheet(event)) return;
        const file = [...(event.clipboardData?.files ?? [])].find((each) => each.type === 'image/png');
        if (!file) {
            // The shapes copied here, while the system clipboard still holds what was copied with them.
            const text = event.clipboardData?.getData('text/plain') ?? '';
            // What Copy put there is the canvas's own; anything else came from elsewhere.
            const ours = text === '' || text === clipboardText;
            // Text pasted on a selected table fills it from its chosen square, as a spreadsheet's paste does.
            const table = picked.size === 0 && selection ? selectedCard() : undefined;
            if (table?.cell?.kind === 'table' && table.cell.text.trim() === '' && !drawMode && !editor && !ours) {
                event.preventDefault();
                pasteSquares(table, text);
                return;
            }
            if (clipboard.length === 0 || drawMode || editor || !ours || using) return;
            event.preventDefault();
            pasteCards();
            return;
        }
        event.preventDefault();
        // Where the page shows, a little in from its top-left.
        const box = surface.getBoundingClientRect();
        const seen = scroller.getBoundingClientRect();
        const point = { x: Math.max(0, seen.left - box.left) / zoom + SQUARE * 2, y: Math.max(0, seen.top - box.top) / zoom + SQUARE * 2 };
        void readPicture(file).then((read) => {
            if (typeof read === 'string') toast(read);
            else placeImage(read, point);
        });
    });

    function placeNew(card: Card): void {
        toast('');
        sheet().children.push(card);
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
    /** The shape whose back's Print was pressed, printed alone; null for the shown sheet's page. */
    let printing: Card | null = null;
    const pageStyle = document.createElement('style');
    document.head.append(pageStyle);
    /**
     * `canvas`, a drawing, for the printed copy: drawn again at three times
     * its size when what it shows is known, else copied as it is. A canvas,
     * not an image, so its pixels are there at once, before the print is laid out.
     */
    const printedPicture = (canvas: HTMLCanvasElement): HTMLCanvasElement => {
        const fine = el('canvas', 'card-drawing');
        const known = drawnPictures.get(canvas);
        // Three times over, but never more than 16 million pixels for one drawing.
        const scale = known ? Math.max(1, Math.min(3, Math.sqrt(16_000_000 / Math.max(1, known.width * known.height)))) : 1;
        fine.width = known ? Math.max(1, Math.round(known.width * scale)) : canvas.width;
        fine.height = known ? Math.max(1, Math.round(known.height * scale)) : canvas.height;
        const context = fine.getContext('2d');
        if (!context) return fine;
        if (known) {
            context.setTransform(scale, 0, 0, scale, 0, 0);
            paintDrawing(context, known.drawing, known.width, known.height);
        } else context.drawImage(canvas, 0, 0);
        return fine;
    };
    const preparePrint = (): void => {
        printed?.remove();
        if (sheets.length === 0) return;
        editor?.blur();
        // A shape printed alone is its own box, filling the paper standing as it does; else the sheet's page.
        const alone = printing && sheet().children.includes(printing) ? printing : null;
        printing = null;
        const box = alone ? cardRect(alone) : page();
        const { width, height } = box;
        pageStyle.textContent = `@page { size: ${orientationOf(alone ?? sheet())}; margin: 0; }`;
        // The sheet is printed by its face, its shapes, even while its back
        // shows (where Print is): the face is drawn for the copy, and the
        // back drawn again once it is taken.
        const back = flipped;
        if (back) {
            flipped = false;
            draw();
        }
        const copy = surface.cloneNode(true) as HTMLElement;
        // Printed at its own size, however enlarged on screen.
        copy.style.zoom = '';
        // A copied canvas is blank: each drawing is drawn into the copy again, at three times its size so the paper shows it sharp (V-02).
        const pictures = [...surface.querySelectorAll<HTMLCanvasElement>('canvas.card-drawing')];
        copy.querySelectorAll<HTMLCanvasElement>('canvas.card-drawing').forEach((blank, index) => {
            const original = pictures[index];
            if (!original) return;
            blank.replaceWith(printedPicture(original));
        });
        copy.querySelectorAll('.card-handle, .canvas-band, .canvas-stroke, .card-language').forEach((each) => each.remove());
        copy.querySelectorAll('.is-active').forEach((each) => each.classList.remove('is-active'));
        // A shape's connections are shown on screen only.
        copy.classList.remove('has-links');
        copy.querySelector('.canvas-links')?.remove();
        if (back) {
            flipped = true;
            draw();
        }
        const svg = document.createElementNS(SVG, 'svg');
        svg.setAttribute('viewBox', `${box.x} ${box.y} ${width} ${height}`);
        if (alone) {
            // Only the shape is printed, with the shapes inside it: every other shape is left off the copy.
            const kept = new Set(withLines(withDescendants([alone], sheet().children)).map((card) => card.id));
            copy.querySelectorAll<HTMLElement>('.card[data-card]').forEach((each) => {
                if (!kept.has(each.dataset.card ?? '')) each.style.visibility = 'hidden';
            });
        }
        svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
        const holder = document.createElementNS(SVG, 'foreignObject');
        // The copy is the whole page; the view picks out of it what is printed.
        const whole = page();
        for (const [name, value] of [['x', '0'], ['y', '0'], ['width', String(whole.width)], ['height', String(whole.height)]] as const) holder.setAttribute(name, value);
        holder.append(copy);
        svg.append(holder);
        // Names and the grid are printed while shown.
        printed = el('div', showNames ? 'print-page shows-names' : 'print-page');
        printed.append(svg);
        document.body.append(printed);
    };
    window.addEventListener('beforeprint', preparePrint);
    window.addEventListener('afterprint', () => {
        printed?.remove();
        printed = null;
    });

    // A state a clock or keys move is saved at its start, unless set to be saved as it is.
    function saveWorkbook(): SavedBook {
        const book = saveBook(sheets, active, Object.fromEntries(libraries), (card) => card.keepValue === true || !isLive(card));
        return showNames || using || showGrid ? { ...book, book: { ...book.book, ...(showNames ? { showNames: true } : {}), ...(showGrid ? { showGrid: true } : {}), ...(using ? { using: true } : {}) } } : book;
    }

    /** Puts `saved` in place of the workbook, with nothing to undo; `then` once its languages have started and it shows. */
    function load(saved: unknown, then?: () => void, key?: string): void {
        stopAll(false);
        if (historyKey !== undefined) keptHistories.set(historyKey, history.keep());
        historyKey = key;
        libraries = new Map(Object.entries(savedLibraries(saved, firstLanguage)));
        for (const name of guests.keys()) applyLibrary(name);
        // The setting is the workbook's, kept on its outermost shape (or, saved before that, beside its sheets).
        const outer = saved !== null && typeof saved === 'object' ? saved as { showNames?: unknown; book?: { showNames?: unknown } } : {};
        showNames = (outer.book?.showNames ?? outer.showNames) === true;
        root.classList.toggle('shows-names', showNames);
        const grid = (outer.book as { showGrid?: unknown } | undefined)?.showGrid;
        showGrid = grid === true;
        noteUsing((outer.book as { using?: unknown } | undefined)?.using === true);
        const book = readSavedBook(saved, makeId);
        startLanguages(book.sheets.map(languageOf), () => {
            ({ sheets, active } = readSavedBook(saved, makeId, rules));
            ruleTruth = null;
            startLevels = null;
            linked = null;
            flipped = false;
            backOf = null;
            current = snapshot();
            // The project's own history, kept while another was shown, is taken up again, standing at the workbook as it now reads.
            const kept = key === undefined ? undefined : keptHistories.get(key);
            if (kept) {
                history.take(kept);
                history.amend(current);
            } else history.reset(current);
            selection = null;
            draw();
            recomputeAll();
            then?.();
        });
    }

    /**
     * The right-click menus' items, for the panel's back. A shape
     * made there is made in the middle of the page in sight, or of the
     * shape opened; shapes and lines chosen together are narrowed to the
     * shapes as an item is used, as the shape menu narrows them.
     */
    const tools = (): CanvasTools => {
        if (flipped) {
            return { state: 'back', canvas: [{ label: 'Turn back over', icon: menuIcon(ICONS.flip), run: () => flip(false) }], chosen: null };
        }
        if (using) return { state: 'ops', canvas: useMenuEntries(), chosen: null };
        const view = scroller.getBoundingClientRect();
        const box = surface.getBoundingClientRect();
        const into = openShape();
        const room = into ? innerTrim(cardRect(into)) : area();
        const middle = (from: number, length: number, at: number): number => Math.max(from, Math.min(from + length - 4 * SQUARE, at));
        const point = {
            x: middle(room.x, room.width - 8 * SQUARE, (view.left + view.width / 2 - box.left) / zoom - 6 * SQUARE),
            y: middle(room.y, room.height, (view.top + view.height / 2 - box.top) / zoom - 2 * SQUARE)
        };
        // A shape made there before is not covered: the next goes under it, while the room lasts.
        const others = sheet().children.filter((card) => !card.line).map(cardRect);
        const meets = (): boolean => others.some((rect) => point.x < rect.x + rect.width && rect.x < point.x + 12 * SQUARE && point.y < rect.y + rect.height && rect.y < point.y + 12 * SQUARE);
        for (let step = 0; step < 60 && meets() && point.y + 14 * SQUARE <= room.y + room.height; step += 1) point.y += 2 * SQUARE;
        const canvasEntries = canvasMenuEntries(point);
        const cards = chosenCards();
        if (cards.length === 0) return { state: 'dev', canvas: canvasEntries, chosen: null };
        if (cards.every((card) => card.line)) return { state: 'dev', canvas: canvasEntries, chosen: lineMenuEntries() };
        const narrowed = (entry: MenuEntry): MenuEntry => {
            if (entry === 'separator') return entry;
            const { run, side } = entry;
            return {
                ...entry,
                ...(run ? { run: () => { narrowToShapes(); run(); } } : {}),
                ...(side ? { side: typeof side === 'function' ? (close: () => void) => { narrowToShapes(); return side(close); } : side.map(narrowed) } : {})
            };
        };
        return { state: 'dev', canvas: canvasEntries, chosen: shapeMenuEntries().map(narrowed) };
    };

    return {
        tools,
        language: () => guest().name,
        openSharedCode: () => openSharedEditor(),
        library: (name) => libraries.get(name) ?? '',
        // The Ajisai editor keeps its Words here: refused only when they cannot be kept; a slip is said on the Sheet.
        setLibrary: (language, code) => applySharedCode(language, code).refused,
        save: saveWorkbook,
        restore: (saved, then, key) => load(saved, then, key),
        placeChanged: () => paintTurns(),
        toast: (text) => toast(text),
        using: () => using,
        setUsing
    };
};
