// The Sheet's cards (src/rikyu-builder/SPECIFICATION.md): each card is one named
// cell, a rectangle of grid paper the author shapes by its handles, holding
// a value or a formula written in the workbook's guest language. Cards
// stand on the canvas as shapes do in a drawing program, on a grid of the
// squares they are measured in, and never over one another. A formula reads
// another card by its name.
//
// This module is the model and nothing else: no DOM, so every rule here is
// tested on its own. What a card's formula works out to is
// `sheet-engine.ts`'s; what only the language knows (how a name is written
// in a formula, whether a name is taken) it is asked through `NameRules`.

import type { GuestValue, Notation } from './guest-language';
import type { EngineShape } from './sheet-engine';
import { effectExtra, readEffects, saveEffects, type Effect, type SavedEffect } from './effects';
import type { CardLine, Ring } from './drawing';
import { defaultNotch } from './range-input';
import { tableView, type TableGrid } from './table-values';

/**
 * What a cell is: a formula (`120`, `'tea'`, `price qty MUL`), worked out by
 * the guest language, or text (`Unit price`), shown as typed. Which it is
 * is decided once, when it is typed (`isPlainText` in `sheet-engine.ts`),
 * so a name defined later never turns a label into an error. A cell may
 * also be an input, set by a click rather than typed: a checkbox, whose
 * value is TRUE or FALSE, or a dropdown, whose value is the element of a
 * List (its options, a formula) last chosen.
 */
export type CellKind = 'formula' | 'text' | 'string' | 'checkbox' | 'dropdown' | 'board' | 'state' | 'button' | 'clock' | 'keys' | 'slider' | 'knob' | 'pad' | 'table' | 'serial';

/**
 * What a shape is to the person using it: a value typed in; an input set
 * by a click (a checkbox, a dropdown, or a board, whose picture is a
 * formula drawn as a grid of squares, plain or checkered, and whose value
 * is the square last clicked); or a state, a value that is kept and moves
 * on to its next value each time an input its Next formula reads is used.
 */
export type InputKind = 'value' | 'text' | 'checkbox' | 'dropdown' | 'button' | 'slider' | 'knob' | 'pad' | 'board' | 'checkered' | 'drawing' | 'table' | 'state' | 'clock' | 'keys' | 'serial';
export const INPUT_KINDS: readonly InputKind[] = ['value', 'text', 'checkbox', 'dropdown', 'button', 'slider', 'knob', 'pad', 'board', 'checkered', 'drawing', 'table', 'state', 'clock', 'keys', 'serial'];
export const INPUT_KIND_NAMES: Readonly<Record<InputKind, string>> = {
    value: 'Value', text: 'Text', checkbox: 'Checkbox', dropdown: 'Dropdown', button: 'Button', slider: 'Slider', knob: 'Knob', pad: 'XY pad', board: 'Board', checkered: 'Checkered board', drawing: 'Drawing', table: 'Table',
    state: 'State', clock: 'Clock', keys: 'Keys', serial: 'Serial port'
};

/** Whether `kind` is a slider or a knob: a number within a range, set by a drag. */
export const isRangeKind = (kind: CellKind | undefined): kind is 'slider' | 'knob' => kind === 'slider' || kind === 'knob';

/** The name a state's Next value reads to learn which input moved it. */
export const TRIGGER = 'TRIGGER';

/**
 * What the model asks of the languages formulas are written in. Each sheet
 * has its own language, so each question names the sheet whose formula (or
 * shape's name) it is about; a name asked of no sheet is a sheet's, which
 * formulas on every sheet write, so it is asked of every language in use.
 */
/**
 * Where a formula's language is decided: the shape that names it, a sheet
 * or any shape with a language of its own (`scopeOf`).
 */
export type Scope = Pick<Card, 'language'>;

/**
 * The shape whose language `card`'s formulas are in: the nearest of `card`
 * and the shapes it is inside that names one, else its sheet.
 */
export const scopeOf = (card: Card, sheet: Sheet): Scope => {
    let at: Card | undefined = card;
    const seen = new Set<string>();
    while (at && !seen.has(at.id)) {
        if (at.language !== undefined) return at;
        seen.add(at.id);
        const above: string | undefined = at.parent;
        at = above === undefined ? undefined : sheet.children.find((each) => each.id === above);
    }
    return sheet;
};

// ── Shapes inside shapes ────────────────────────────────────────────────────

/** The shape `card` is inside, among `cards` (its sheet's), if any. */
export const parentOf = (card: Card, cards: readonly Card[]): Card | undefined =>
    card.parent === undefined ? undefined : cards.find((each) => each.id === card.parent);

/** The shapes `card` is inside, nearest first. */
export const ancestorsOf = (card: Card, cards: readonly Card[]): Card[] => {
    const found: Card[] = [];
    let at = parentOf(card, cards);
    while (at && !found.includes(at) && at !== card) {
        found.push(at);
        at = parentOf(at, cards);
    }
    return found;
};

/** Every shape inside `card`, however deep, in `cards`' order. */
export const descendantsOf = (card: Card, cards: readonly Card[]): Card[] =>
    cards.filter((each) => each !== card && ancestorsOf(each, cards).includes(card));

/** `chosen` with every shape inside any of them, in `cards`' order. */
export const withDescendants = (chosen: readonly Card[], cards: readonly Card[]): Card[] => {
    const ids = new Set(chosen.map((card) => card.id));
    return cards.filter((card) => ids.has(card.id) || ancestorsOf(card, cards).some((above) => ids.has(above.id)));
};

/**
 * `cards` put in the order they are drawn, back to front: each shape right
 * after the shape it is inside and that shape's earlier children, so a shape
 * inside another is always in front of it and moves with it in the stack;
 * otherwise as they were. A `parent` naming no shape of `cards` (or one
 * inside the shape itself) is dropped.
 */
export const treeOrder = (cards: Card[]): Card[] => {
    const byId = new Map(cards.map((card) => [card.id, card]));
    for (const card of cards) {
        if (card.parent !== undefined && (!byId.has(card.parent) || card.line || card.parent === card.id)) delete card.parent;
    }
    // A loop of shapes each inside the next is broken where it is found.
    for (const card of cards) {
        const seen = new Set<string>([card.id]);
        let at = card.parent === undefined ? undefined : byId.get(card.parent);
        while (at) {
            if (seen.has(at.id)) {
                delete card.parent;
                break;
            }
            seen.add(at.id);
            at = at.parent === undefined ? undefined : byId.get(at.parent);
        }
    }
    const kids = new Map<string, Card[]>();
    for (const card of cards) {
        if (card.parent === undefined) continue;
        if (!kids.has(card.parent)) kids.set(card.parent, []);
        kids.get(card.parent)!.push(card);
    }
    if (kids.size === 0) return cards;
    const ordered: Card[] = [];
    const visit = (card: Card): void => {
        ordered.push(card);
        for (const kid of kids.get(card.id) ?? []) visit(kid);
    };
    for (const card of cards) if (card.parent === undefined) visit(card);
    return ordered;
};

/** The box `card` is seen within: its page, cut by every shape it is inside; null when it lies inside none. */
export const enclosingRect = (card: Card, cards: readonly Card[]): Rect | null => {
    const above = ancestorsOf(card, cards);
    if (above.length === 0) return null;
    return above.map(cardRect).reduce((into, rect) => {
        const x = Math.max(into.x, rect.x);
        const y = Math.max(into.y, rect.y);
        return { x, y, width: Math.max(0, Math.min(into.x + into.width, rect.x + rect.width) - x), height: Math.max(0, Math.min(into.y + into.height, rect.y + rect.height) - y) };
    });
};

export interface NameRules {
    /** The names `text` refers to, as written (`price`, `Sheet1.price`), or null when it cannot be read. */
    references(text: string, sheet?: Scope): readonly string[] | null;
    /** `text` with each reference `replacements` names (upper-cased, as `references` gives it) written as it says. */
    rename(text: string, replacements: ReadonlyMap<string, string>, sheet?: Scope): string;
    /** Whether `name` already means something in the language of `sheet`, or, with none, in any language in use. */
    reserved(name: string, sheet?: Scope): boolean;
    /** Whether `text`, entered in a shape, is text rather than a formula, given the shapes' names (upper-cased). */
    isPlainText(text: string, shapeNames: ReadonlySet<string>, sheet?: Scope): boolean;
}

export interface CardCell {
    readonly kind: CellKind;
    /** The formula or the text; a dropdown's, the formula of its options; a checkbox's or a button's, its label. */
    readonly text: string;
    /** A checkbox's: whether it is ticked. */
    readonly checked?: boolean;
    /** A dropdown's: the option last chosen, as a plain value (no guest's own form), or none yet. */
    readonly choice?: GuestValue | null;
    /** A board's: the square last clicked, `[row column]` counted from 1, or none yet. */
    readonly pick?: GuestValue | null;
    /** A board's: whether every other square is shaded, as a chessboard's. */
    readonly checkered?: boolean;
    /** A board's: whether its picture is a drawing (rects, ovals, paths and texts) rather than squares, its value the point last clicked. */
    readonly drawing?: boolean;
    /** A table's: its squares as typed, row by row, the first row naming the columns (its text, when not empty, is a formula whose value it shows instead). */
    readonly table?: TableGrid;
    /** A state's: the value it has moved on to, as a plain value; none while it is its start formula's value. */
    readonly held?: GuestValue;
    /** A button's: how many times it has been pressed. */
    readonly presses?: number;
    /** A slider's or a knob's: how many steps above the least value of its range it stands (its text is the range's formula). */
    readonly notch?: number;
    /** An XY pad's: how many steps above the least value of its range it stands up (its notch is across). */
    readonly notchY?: number;
    /** An XY pad's: whether it is pressed now; never saved. */
    readonly touching?: boolean;
    /** A state's: where its random numbers go on from, as it moved on to `held`; its start seed until it first moves. */
    readonly seed?: number;
    /** A clock's: how many times it has ticked since it started; 0 when made or read back. */
    readonly ticks?: number;
    /** A keys shape's: the keys held down now, by `KeyboardEvent.code`, in the order pressed. */
    readonly keysHeld?: readonly string[];
    /** A keys shape's: the keys pressed in the use that moves the states reading it now (one at most); none between. */
    readonly keysPressed?: readonly string[];
    /** A serial port shape's: whether a port is open for it now; never saved. */
    readonly serialOpen?: boolean;
    /** A serial port shape's: the last line the port sent, without its line end; none before the first. Never saved. */
    readonly serialLine?: string;
    /** A serial port shape's: how many lines the port has sent since it was opened. Never saved. */
    readonly serialCount?: number;
    /** A serial port shape's: the USB ids of the port it was last open on, to open it again unasked once the browser allows it. */
    readonly serialPort?: SerialPortIds;
}

/** The USB vendor and product ids a serial port tells, as far as it tells them. */
export interface SerialPortIds {
    readonly vendor?: number;
    readonly product?: number;
}

/** The seed a state's random numbers start from when it is given none. */
export const DEFAULT_SEED = 1;
/** The keys a keys shape takes when its formula names none. */
export const DEFAULT_KEYS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space'];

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
    /** How its value is set within its outline. */
    align: CardAlign;
    /** Its fill, its outline's line, and its text's colour, size and font. */
    style: CardStyle;
    /** What the card holds; none while it is empty. */
    cell: CardCell | null;
    /** Its conditional style: the first rule whose formula gives TRUE restyles it. */
    rules?: readonly StyleRule[];
    /** Its validation: what its value must meet. */
    check?: ValueCheck;
    /** A formula that must give TRUE for the shape to be shown; always shown without one. */
    showWhen?: string;
    /** A state's Next formula: its next value, worked out each time an input the formula reads is used. */
    next?: string;
    /** A state's: the seed its random numbers start from (Start over goes back to it); DEFAULT_SEED without one. */
    seed?: number;
    /** A state's: whether its every move is undone, a clock's tick and a key's too; by default only a person's use of an input is. */
    undoAll?: boolean;
    /** A state's: whether the value it has moved on to is saved even when a clock or keys move it; by default only its start is. */
    keepValue?: boolean;
    /** A state's: the inputs its Next value reads only for their values, by id, whose use does not move it on. */
    still?: readonly string[];
    /** A state's: whether it moves on after the other states of a use have settled, from their settled values, rather than in its wave. */
    settles?: boolean;
    /** A picture behind its value, over its fill, cut to its outline. */
    image?: CardImage;
    /** Its effects: parts of other shapes (or its own) that its formulas drive. */
    effects?: readonly Effect[];
    /**
     * An outline of its own form, which `corners` then does not give: rings
     * of points as fractions of its box, filled even-odd (see `drawing.ts`),
     * as a shape turned, joined from others, or drawn round and closed is.
     */
    path?: readonly Ring[];
    /** Set when the shape is a line: its points and arrowheads, and the shapes it runs between. */
    line?: CardLine;
    /** The groups it is in, outermost first: a click takes the outermost whole. */
    groups?: readonly string[];
    /** How round its corners are, the radius in squares (ROUNDINGS: 1, 2 or 4), one radius for every outline; absent, sharp. */
    rounded?: number;
    /**
     * The shapes inside it, back to front, placed from its top-left. A sheet
     * is a shape with children (the workbook's outermost shape's child), and
     * nothing else tells it from any other shape. On a sheet the list holds
     * every shape inside the sheet, however deep, each placed on the page,
     * and a shape inside another names it by `parent`; saved, each shape's
     * children are nested in it, placed from its top-left.
     */
    children?: Card[];
    /** The shape it is inside, by id, on its sheet; none for a shape that lies on the page itself. */
    parent?: string;
    /** The language its formulas, and its children's, are written in, by its name; without one, its parent's. */
    language?: string;
}

/**
 * How a background image fills its shape: stretched to the shape's box, as
 * a drawing program's background follows its shape out of proportion when
 * the shape is reshaped; fitted whole inside it; or filling it, cut.
 */
export type ImageFit = 'stretch' | 'fit' | 'fill';
export const IMAGE_FITS: readonly ImageFit[] = ['stretch', 'fit', 'fill'];
export const IMAGE_FIT_NAMES: Readonly<Record<ImageFit, string>> = { stretch: 'Stretch', fit: 'Fit', fill: 'Fill' };

export interface CardImage {
    /** The picture, a PNG, as a data URL, kept with the workbook. */
    readonly src: string;
    readonly fit: ImageFit;
    /** Its own width and height in pixels, as kept. */
    readonly width: number;
    readonly height: number;
}

/** A saved background image read back as untrusted: a picture's data URL with its fit, or none. */
export const readImage = (value: unknown): CardImage | undefined => {
    if (value === null || typeof value !== 'object') return undefined;
    const saved = value as Record<string, unknown>;
    if (typeof saved.src !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/u.test(saved.src)) return undefined;
    const size = (n: unknown): number => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.round(n) : 1);
    const fit = IMAGE_FITS.includes(saved.fit as ImageFit) ? (saved.fit as ImageFit) : 'stretch';
    return { src: saved.src, fit, width: size(saved.width), height: size(saved.height) };
};

/**
 * The size, in squares, of a new shape for a picture `width` by `height`
 * pixels: as wide as the picture up to `longest` pixels on its longer
 * side, in its proportions as nearly as the grid allows.
 */
export const imageCardSize = (width: number, height: number, longest = 192): { rows: number; columns: number } => {
    const scale = Math.min(1, longest / Math.max(width, height, 1));
    return {
        columns: Math.max(1, Math.round((width * scale) / SQUARE)),
        rows: Math.max(1, Math.round((height * scale) / SQUARE))
    };
};

/** What a board's picture formula is worked out for, among a shape's extra formulas. */
export const PICTURE_EXTRA = 'picture';
/** What a state's Next formula is worked out for. */
export const NEXT_EXTRA = 'next';
/** What a clock's formula, its ticks a second, is worked out for. */
export const RATE_EXTRA = 'rate';
/** What a keys shape's formula, the keys it takes, is worked out for. */
export const ACCEPT_EXTRA = 'accept';
/** What a serial port shape's formula, how fast it talks, is worked out for. */
export const BAUD_EXTRA = 'baud';
/** The name a slider's or a knob's range is worked out under, beside its value. */
export const RANGE_EXTRA = 'range';

/** What the engine is told of a shape's Show when formula. */
export const SHOW_EXTRA = 'show';

/**
 * Whether `card` is shown now, given the results of its extra formulas:
 * with no Show when formula, or one that gives TRUE, or one in error (so
 * the error can be seen and mended); hidden when it gives FALSE, NIL or
 * anything else, as only TRUE passes a filter.
 */
export const isShown = (
    card: Card,
    results: ReadonlyMap<string, { readonly value?: GuestValue; readonly error?: string }> | undefined
): boolean => {
    if (!card.showWhen || card.showWhen.trim() === '') return true;
    const result = results?.get(SHOW_EXTRA);
    if (!result || result.error !== undefined) return true;
    return result.value?.t === 'bool' && result.value.v;
};

/**
 * What a shape's value must meet, as a spreadsheet's data validation:
 * `when`, a formula that may read the shape by its own name, must not give
 * FALSE. A value that breaks it is marked, `message` saying why; with
 * `refuse`, a value put in the shape that breaks it is not kept.
 */
export interface ValueCheck {
    readonly when: string;
    readonly message: string;
    readonly refuse: boolean;
}

/** What the engine is told of a shape's validation. */
export const CHECK_EXTRA = 'check';

/**
 * What `card`'s validation says of its value now, given the results of its
 * extra formulas: nothing while it holds (TRUE), cannot tell (NIL, as an
 * empty shape) or has no formula; else whether the value breaks it (FALSE)
 * or the formula itself is wrong (an error, or neither TRUE nor FALSE),
 * and the message to show.
 */
export const checkVerdict = (
    card: Card,
    results: ReadonlyMap<string, { readonly value?: GuestValue; readonly error?: string }> | undefined
): { readonly broken: boolean; readonly message: string } | null => {
    const check = card.check;
    if (!check || check.when.trim() === '') return null;
    const result = results?.get(CHECK_EXTRA);
    if (!result) return null;
    if (result.error !== undefined) return { broken: false, message: `The validation formula has an error: ${result.error}` };
    const value = result.value!;
    if (value.t === 'nil' || (value.t === 'bool' && value.v)) return null;
    if (value.t !== 'bool') return { broken: false, message: 'The validation formula must give TRUE or FALSE' };
    return { broken: true, message: check.message.trim() !== '' ? check.message.trim() : `The value does not meet ${check.when.trim()}` };
};

/** A saved validation read back as untrusted. */
const readCheck = (value: unknown): ValueCheck | undefined => {
    if (value === null || typeof value !== 'object') return undefined;
    const { when, message, refuse } = value as Record<string, unknown>;
    return typeof when === 'string' ? { when, message: typeof message === 'string' ? message : '', refuse: refuse === true } : undefined;
};

/**
 * A rule of a shape's conditional style: while `when`, a formula of the
 * workbook's language that may read the shape itself by its own name,
 * gives TRUE, the shape is filled and its text coloured so. FALSE, NIL
 * (unknown) or an error leaves the shape as it is.
 */
export interface StyleRule {
    readonly when: string;
    readonly fill: CardColor;
    readonly textColor: CardColor;
    /** A sound played once each time the formula turns TRUE, or none. */
    readonly sound?: RuleSound;
}

/**
 * The sounds a rule may play, one for each hue's meaning in the design
 * language: notice (blue), done (green), alarm (red), attention (orange).
 */
export const RULE_SOUNDS = ['notice', 'done', 'alarm', 'attention'] as const;
export type RuleSound = (typeof RULE_SOUNDS)[number];
export const RULE_SOUND_NAMES: Readonly<Record<RuleSound, string>> = { notice: 'Notice', done: 'Done', alarm: 'Alarm', attention: 'Attention' };
export const RULE_SOUND_HUES: Readonly<Record<RuleSound, string>> = { notice: 'blue', done: 'green', alarm: 'red', attention: 'orange' };
export const isRuleSound = (value: unknown): value is RuleSound => (RULE_SOUNDS as readonly unknown[]).includes(value);

/** Where a rule's truth is kept from one working out to the next: its shape and its place. */
export type RuleTruth = ReadonlyMap<string, boolean>;

/**
 * Which sounds to play now: those of the rules whose formula gives TRUE
 * now and did not before (`before`, from the last working out), each sound
 * once however many rules rang it, and every rule's truth now. A rule new
 * since `before` counts as having been FALSE; with no `before` (the
 * workbook just read) nothing rings.
 */
export const risingSounds = (
    cards: readonly Card[],
    extras: ReadonlyMap<string, ReadonlyMap<string, { readonly value?: GuestValue; readonly error?: string }>>,
    before: RuleTruth | null
): { sounds: RuleSound[]; truth: Map<string, boolean> } => {
    const truth = new Map<string, boolean>();
    const sounds = new Set<RuleSound>();
    for (const card of cards) {
        (card.rules ?? []).forEach((rule, index) => {
            if (!rule.sound) return;
            const value = extras.get(card.id)?.get(ruleExtra(index))?.value;
            const now = value?.t === 'bool' && value.v;
            const key = `${card.id}:${index}`;
            truth.set(key, now);
            if (now && before && before.get(key) !== true) sounds.add(rule.sound);
        });
    }
    return { sounds: RULE_SOUNDS.filter((sound) => sounds.has(sound)), truth };
};

/**
 * The looks a rule may give, in the design language's four hues and grey:
 * pale (density 1 fill, deep text) and deep (deep fill, white text).
 */
export const RULE_LOOKS: readonly Pick<StyleRule, 'fill' | 'textColor'>[] = [
    ...(['grey', 'blue', 'green', 'red', 'orange'] as const).map((hue) => ({ fill: `${hue}-1`, textColor: `${hue}-4` })),
    ...(['grey', 'blue', 'green', 'red', 'orange'] as const).map((hue) => ({ fill: `${hue}-4`, textColor: 'white' }))
];

/** A new rule: its formula still to be written, the look of a warning (pale red). */
export const NEW_RULE: StyleRule = { when: '', fill: 'red-1', textColor: 'red-4' };

/** What the engine is told of a rule, by its place: `rule0`, `rule1`, … */
export const ruleExtra = (index: number): string => `rule${index}`;

/**
 * The rule that styles `card` now, given the results of its extra
 * formulas: the first whose formula gave TRUE, or none.
 */
export const activeRule = (
    card: Card,
    results: ReadonlyMap<string, { readonly value?: GuestValue; readonly error?: string }> | undefined
): StyleRule | null => {
    const rules = card.rules ?? [];
    for (let index = 0; index < rules.length; index += 1) {
        const value = results?.get(ruleExtra(index))?.value;
        if (value?.t === 'bool' && value.v) return rules[index]!;
    }
    return null;
};

/** Saved rules read back as untrusted: each well-formed rule kept. */
const readRules = (value: unknown): StyleRule[] =>
    Array.isArray(value)
        ? value.flatMap((item: unknown) => {
            if (item === null || typeof item !== 'object') return [];
            const { when, fill, textColor, sound } = item as Record<string, unknown>;
            if (typeof when !== 'string' || !isCardColor(fill) || !isCardColor(textColor)) return [];
            return [isRuleSound(sound) ? { when, fill, textColor, sound } : { when, fill, textColor }];
        })
        : [];

/** One square's side, in pixels: the grid's pitch, fine as grid paper's. */
export const SQUARE = 8;
/** The pitch sheets were saved at before the grid was 8 pixels; a saved book without `grid` is at it. */
export const OLD_SQUARE = 28;
export const MAX_COLUMNS = 26 * 27;
export const MAX_ROWS = 9999;
/** A new card's shape: 32 by 96 pixels, as a spreadsheet's cell is wider than it is high. */
/**
 * A new rectangle is in the silver ratio, 1 : √2, as nearly as the grid
 * allows: 64 pixels high and 88 wide, two steps of the series 8·√2ⁿ that
 * `silverSide` gives (8 and 11 squares).
 */
export const DEFAULT_CARD = { rows: 8, columns: 11, corners: 4 } as const;
/** A new shape of any other outline is 96 pixels each way. */
const ROUND_SIDE = 12;
/**
 * The silver series on the grid: the side, in squares, of 8·√2ⁿ pixels,
 * rounded to a whole square (1, 1, 2, 3, 4, 6, 8, 11, 16, 23, 32, 45…);
 * the steps a shape is stretched by with Shift held.
 */
export const silverSide = (n: number): number => Math.max(1, Math.round(Math.SQRT2 ** n));
/**
 * The size in the silver ratio nearest `columns` by `rows` squares: a
 * square of `silverSide(n)`, where the two sides are within 2^¼ (between
 * 1 and √2) of each other, else a rectangle whose shorter side is
 * `silverSide(m - 1)` and longer `silverSide(m)`, lying the way the asked
 * size lies; `step` steps up the series as many times, for a size too small.
 */
export const silverSize = (columns: number, rows: number, step = 0): { rows: number; columns: number } => {
    const long = Math.max(columns, rows, 1);
    const short = Math.max(Math.min(columns, rows), 1);
    const m = Math.max(1, Math.round(2 * Math.log2(long))) + step;
    if (long / short < 2 ** 0.25) return { rows: silverSide(m), columns: silverSide(m) };
    const [shorter, longer] = [silverSide(Math.max(1, m) - 1), silverSide(Math.max(2, m))];
    return columns >= rows ? { rows: shorter, columns: longer } : { rows: longer, columns: shorter };
};

/**
 * The outlines a card may take, each named by its count of corners alone, 1
 * to 12, as spherical geometry counts them: one corner is the ellipse (a
 * hemisphere's rim, a great circle with one corner on it), two the lens (a
 * lune between two great circles meeting at two corners), three and more
 * the regular polygons.
 */
export const CORNER_CHOICES: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
/**
 * The outlines New shape makes: the ellipse, the triangle and the
 * rectangle, from which every other form is reached in the shape menu
 * (Outline, Corners) or by joining.
 */
export const NEW_SHAPE_CORNERS: readonly number[] = [1, 3, 4];
/** The count of corners that makes the ellipse. */
export const ELLIPSE = 1;
/** The count of corners that makes the lens. */
export const LENS = 2;

export const isCorners = (value: unknown): value is number =>
    typeof value === 'number' && CORNER_CHOICES.includes(value);

/**
 * The corners of a card's polygon outline within its box, each as fractions
 * of the box's width and height: a regular polygon whose corners lie on a
 * circle, one at the top (a flat top when the count is even), stretched so
 * it touches all four sides of the box. Four corners make the box itself.
 */
export const outlineCorners = (corners: number): [number, number][] => {
    if (corners === LENS) return lensCorners();
    const start = -Math.PI / 2 + (corners % 2 === 0 ? Math.PI / corners : 0);
    const points = Array.from({ length: corners }, (_, i) => {
        const angle = start + (2 * Math.PI * i) / corners;
        return [Math.cos(angle), Math.sin(angle)] as const;
    });
    const xs = points.map(([x]) => x);
    const ys = points.map(([, y]) => y);
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const round = (at: number): number => Math.round(at * 10000) / 10000;
    return points.map(([x, y]) => [round((x - left) / (right - left)), round((y - top) / (bottom - top))]);
};

/**
 * The lens as points of its outline within its box: a vesica, two arcs of
 * 120 degrees meeting at a corner at the top and one at the bottom, stretched
 * to touch all four sides of the box.
 */
const lensCorners = (): [number, number][] => {
    const steps = 24;
    const arc = (cx: number, from: number, to: number): (readonly [number, number])[] =>
        Array.from({ length: steps }, (_, i) => {
            const angle = from + ((to - from) * i) / steps;
            return [cx + Math.cos(angle), Math.sin(angle)] as const;
        });
    const third = Math.PI / 3;
    const points = [...arc(-0.5, -third, third), ...arc(0.5, 2 * third, 4 * third)];
    const half = Math.sqrt(3) / 2;
    const round = (at: number): number => Math.round(at * 10000) / 10000;
    return points.map(([x, y]) => [round(x + 0.5), round((y + half) / (2 * half))]);
};

/** A card's outline as a CSS `clip-path` over its box, or `null` for a rectangle; one corner is an ellipse filling the box. */
export const cardOutline = (corners: number): string | null => {
    if (corners === 4) return null;
    if (corners === ELLIPSE) return 'ellipse(50% 50% at 50% 50%)';
    const percent = (at: number): string => `${Math.round(at * 10000) / 100}%`;
    return `polygon(${outlineCorners(corners).map(([x, y]) => `${percent(x)} ${percent(y)}`).join(', ')})`;
};

/**
 * `points` (an outline's corners as fractions of a `width` by `height`
 * box) with every corner rounded by one radius in pixels, the same on
 * every outline however it is stretched: each corner is cut where a circle
 * of that radius touches both its sides, and the arc between drawn in
 * short steps; on a short side the radius shrinks so two arcs never
 * overlap. Fractions again, of the same box.
 */
export const roundedCorners = (points: readonly (readonly [number, number])[], width: number, height: number, radius = SQUARE): [number, number][] => {
    const px = points.map(([x, y]) => [x * width, y * height] as const);
    const out: [number, number][] = [];
    const n = px.length;
    for (let i = 0; i < n; i += 1) {
        const p = px[i]!;
        const a = px[(i + n - 1) % n]!;
        const b = px[(i + 1) % n]!;
        const [ux, uy, ul] = [a[0] - p[0], a[1] - p[1], Math.hypot(a[0] - p[0], a[1] - p[1])];
        const [vx, vy, vl] = [b[0] - p[0], b[1] - p[1], Math.hypot(b[0] - p[0], b[1] - p[1])];
        const angle = ul > 0 && vl > 0 ? Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (ul * vl)))) : Math.PI;
        // A corner all but straight (one of a drawn curve's many) is left as it is.
        if (angle > Math.PI - 0.2) {
            out.push([p[0], p[1]]);
            continue;
        }
        const half = Math.tan(angle / 2);
        // How far along each side the arc begins: the radius's, or half the shorter side.
        const along = Math.min(radius / half, ul / 2, vl / 2);
        const r = along * half;
        const t1 = [p[0] + (ux / ul) * along, p[1] + (uy / ul) * along] as const;
        const t2 = [p[0] + (vx / vl) * along, p[1] + (vy / vl) * along] as const;
        const [bx, by] = [ux / ul + vx / vl, uy / ul + vy / vl];
        const bl = Math.hypot(bx, by);
        const reach = r / Math.sin(angle / 2);
        const c = [p[0] + (bx / bl) * reach, p[1] + (by / bl) * reach] as const;
        const from = Math.atan2(t1[1] - c[1], t1[0] - c[0]);
        let sweep = Math.atan2(t2[1] - c[1], t2[0] - c[0]) - from;
        while (sweep > Math.PI) sweep -= 2 * Math.PI;
        while (sweep < -Math.PI) sweep += 2 * Math.PI;
        const steps = 8;
        for (let k = 0; k <= steps; k += 1) {
            const at = from + (sweep * k) / steps;
            out.push([c[0] + r * Math.cos(at), c[1] + r * Math.sin(at)]);
        }
    }
    const round = (at: number): number => Math.round(at * 10000) / 10000;
    return out.map(([x, y]) => [round(width > 0 ? x / width : 0), round(height > 0 ? y / height : 0)]);
};

/**
 * How round a shape's corners may be, the radius in squares: sharp, small
 * (one square, 8 pixels), medium (two) and large (four), the four steps the
 * design language counts in.
 */
export const ROUNDINGS: readonly number[] = [0, 1, 2, 4];
/** Each step of `ROUNDINGS` by name, as the shape menu lists them. */
export const ROUNDING_NAMES: readonly string[] = ['Sharp', 'Small', 'Medium', 'Large'];
/** Whether `value` is a radius a shape's corners may be rounded by, sharp aside. */
export const isRounding = (value: unknown): value is number => typeof value === 'number' && value > 0 && ROUNDINGS.includes(value);
/** `card`'s corners' radius in pixels, 0 when they are sharp. */
const roundingOf = (card: Pick<Card, 'rounded'>): number => (card.rounded ?? 0) * SQUARE;

/** Whether `card`'s corners can be rounded: any outline with corners, its own form (joined, turned, drawn) too, but not an ellipse. */
export const canRound = (card: Pick<Card, 'corners' | 'path'>): boolean => (card.path ? card.path.length > 0 : card.corners !== ELLIPSE);

/** `card`'s own form's rings (fractions of its box), each rounded when it says so: holes too, a hollow corner filleted. */
export const shapeRings = (card: Pick<Card, 'corners' | 'path' | 'rounded' | 'rows' | 'columns'>): readonly Ring[] =>
    card.path && card.rounded ? card.path.map((ring) => roundedCorners(ring, card.columns * SQUARE, card.rows * SQUARE, roundingOf(card))) : card.path ?? [];

/** `card`'s outline's corners as fractions of its box, rounded when it says so. */
export const shapeCorners = (card: Pick<Card, 'corners' | 'path' | 'rounded' | 'rows' | 'columns'>): [number, number][] =>
    card.rounded && canRound(card)
        ? roundedCorners(outlineCorners(card.corners), card.columns * SQUARE, card.rows * SQUARE, roundingOf(card))
        : outlineCorners(card.corners);

/** `card`'s outline as a CSS clip-path (null for a plain rectangle), rounded when it says so. */
export const shapeOutline = (card: Pick<Card, 'corners' | 'path' | 'rounded' | 'rows' | 'columns'>): string | null => {
    if (!(card.rounded && canRound(card))) return cardOutline(card.corners);
    const percent = (at: number): string => `${Math.round(at * 10000) / 100}%`;
    return `polygon(${shapeCorners(card).map(([x, y]) => `${percent(x)} ${percent(y)}`).join(', ')})`;
};

/** How a card's value is set within its outline, across and down. */
export type AlignAcross = 'left' | 'center' | 'right';
export type AlignDown = 'top' | 'middle' | 'bottom';
export interface CardAlign {
    readonly across: AlignAcross;
    readonly down: AlignDown;
}
export const DEFAULT_ALIGN: CardAlign = { across: 'center', down: 'middle' };
const ACROSS: readonly AlignAcross[] = ['left', 'center', 'right'];
const DOWN: readonly AlignDown[] = ['top', 'middle', 'bottom'];

/** A rectangle within a card's box, as fractions of its width and height. */
export interface BoxPart {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

/** How wide a symmetric outline is across the height `y` (fractions of its box). */
const widthAcross = (points: readonly (readonly [number, number])[], y: number): number => {
    const across: number[] = [];
    points.forEach(([x0, y0], i) => {
        const [x1, y1] = points[(i + 1) % points.length]!;
        if ((y0 <= y && y <= y1) || (y1 <= y && y <= y0)) across.push(y0 === y1 ? x0 : x0 + ((y - y0) / (y1 - y0)) * (x1 - x0));
        if (y0 === y1 && y0 === y) across.push(x1);
    });
    return across.length >= 2 ? Math.max(...across) - Math.min(...across) : 0;
};

/** The centre of area of a polygon (the shoelace formula). */
const centreOfArea = (points: readonly (readonly [number, number])[]): [number, number] => {
    let area = 0;
    let cx = 0;
    let cy = 0;
    points.forEach(([x0, y0], i) => {
        const [x1, y1] = points[(i + 1) % points.length]!;
        const cross = x0 * y1 - x1 * y0;
        area += cross;
        cx += (x0 + x1) * cross;
        cy += (y0 + y1) * cross;
    });
    return [cx / (3 * area), cy / (3 * area)];
};

const textRoom = new Map<number, { room: BoxPart; middle: number }>();

/**
 * The room a card's value has inside its outline: the largest rectangle the
 * outline holds, centred across it (every outline is symmetric about its
 * upright middle), and the height of the outline's centre of area, where
 * the eye finds a shape's middle: a triangle's two thirds of the way down,
 * not halfway. Stretching a shape stretches both with it, so they are
 * fractions of the box whatever its width and height.
 */
export const outlineTextRoom = (corners: number): { room: BoxPart; middle: number } => {
    const known = textRoom.get(corners);
    if (known) return known;
    let found: { room: BoxPart; middle: number };
    if (corners === 4) {
        found = { room: { left: 0, top: 0, width: 1, height: 1 }, middle: 0.5 };
    } else if (corners === ELLIPSE) {
        // An ellipse holds a rectangle whose corners lie on it at 45 degrees.
        const inset = (1 - Math.SQRT1_2) / 2;
        found = { room: { left: inset, top: inset, width: Math.SQRT1_2, height: Math.SQRT1_2 }, middle: 0.5 };
    } else {
        const points = outlineCorners(corners);
        const steps = 100;
        const widths = Array.from({ length: steps + 1 }, (_, i) => widthAcross(points, i / steps));
        let best = { top: 0, bottom: 1, width: 0, area: -1 };
        for (let a = 0; a < steps; a += 1) {
            for (let b = a + 1; b <= steps; b += 1) {
                // A convex outline is narrowest, between two heights, at one of them.
                const width = Math.min(widths[a]!, widths[b]!);
                const area = width * (b - a);
                if (area > best.area) best = { top: a / steps, bottom: b / steps, width, area };
            }
        }
        const round = (at: number): number => Math.round(at * 10000) / 10000;
        found = {
            room: { left: round((1 - best.width) / 2), top: round(best.top), width: round(best.width), height: round(best.bottom - best.top) },
            middle: round(centreOfArea(points)[1])
        };
    }
    textRoom.set(corners, found);
    return found;
};

/**
 * Where a card's value is set inside its outline: within the room the
 * outline holds, against its top or its bottom, or, for the middle, on the
 * outline's centre of area (as far as the room lets it be centred there);
 * against its left, its right, or across its middle.
 */
export const textPlace = (corners: number, align: CardAlign): BoxPart => {
    const { room, middle } = outlineTextRoom(corners);
    if (align.down !== 'middle') return room;
    const reach = Math.min(middle - room.top, room.top + room.height - middle);
    return { left: room.left, top: middle - reach, width: room.width, height: 2 * reach };
};

export const isAlign = (value: unknown): value is CardAlign => {
    if (value === null || typeof value !== 'object') return false;
    const { across, down } = value as Record<string, unknown>;
    return ACROSS.includes(across as AlignAcross) && DOWN.includes(down as AlignDown);
};

// ── Style: fill, line and text, as a drawing program styles a shape ─────────

/**
 * The hues a colour is chosen from, each in four densities (1 pale and 2
 * light for fills, 3 the hue itself, 4 deep for text and lines): grey, then
 * the four hues of the design language, blue (what can be worked), green
 * (safe, done), red (danger, wrong) and orange (attention).
 */
export const HUES = ['grey', 'blue', 'green', 'red', 'orange'] as const;
export type Hue = (typeof HUES)[number];
export const DENSITIES = [1, 2, 3, 4] as const;

/**
 * A colour: one of the palette's (`blue-2`), white, black, none (no paint:
 * the canvas shows through a fill, and no line is drawn), or, as a way out of
 * the palette, any `#rrggbb`.
 */
export type CardColor = string;

/** The palette's colours in OKLCH, by name. */
export const PALETTE: Readonly<Record<string, string>> = {
    white: 'oklch(1 0 0)',
    black: 'oklch(0 0 0)',
    'grey-1': 'oklch(0.95 0 0)', 'grey-2': 'oklch(0.87 0 0)', 'grey-3': 'oklch(0.52 0 0)', 'grey-4': 'oklch(0.44 0 0)',
    'blue-1': 'oklch(0.95 0.028 262.2)', 'blue-2': 'oklch(0.87 0.072 262.2)', 'blue-3': 'oklch(0.542 0.254 262.2)', 'blue-4': 'oklch(0.44 0.13 262.2)',
    'green-1': 'oklch(0.95 0.022 162.8)', 'green-2': 'oklch(0.87 0.056 162.8)', 'green-3': 'oklch(0.667 0.144 162.8)', 'green-4': 'oklch(0.44 0.095 162.8)',
    'red-1': 'oklch(0.95 0.034 36.6)', 'red-2': 'oklch(0.87 0.088 36.6)', 'red-3': 'oklch(0.666 0.225 36.6)', 'red-4': 'oklch(0.44 0.13 36.6)',
    'orange-1': 'oklch(0.95 0.04 76.6)', 'orange-2': 'oklch(0.87 0.103 76.6)', 'orange-3': 'oklch(0.791 0.166 76.6)', 'orange-4': 'oklch(0.44 0.092 76.6)'
};

export const isCardColor = (value: unknown): value is CardColor =>
    typeof value === 'string' && (value === 'none' || value in PALETTE || /^#[0-9a-f]{6}$/.test(value));

/** A colour as CSS paints it; `none` is transparent. */
export const cssColor = (color: CardColor): string =>
    color === 'none' ? 'transparent' : PALETTE[color] ?? color;

/** The line's widths, in pixels: none, then four. */
export const LINE_WIDTHS: readonly number[] = [0, 1, 2, 3, 4];
export const LINE_STYLES = ['solid', 'dashed', 'dotted', 'dash-dot'] as const;
export type LineStyle = (typeof LINE_STYLES)[number];

/** The four text sizes, small, large, emphasis and extra large, in the ratio 1 : √2 : 2 : 4√2. */
export const TEXT_SIZES = [1, 2, 3, 4] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export const TEXT_SIZE_PX: Readonly<Record<TextSize, number>> = { 1: 12, 2: 17, 3: 24, 4: 68 };
/** A line of each text size, on the grid: the fewest whole squares at least 1.2 of its size. */
export const TEXT_LINE_PX: Readonly<Record<TextSize, number>> = { 1: 16, 2: 24, 3: 32, 4: 88 };
export const TEXT_SIZE_NAMES: Readonly<Record<TextSize, string>> = { 1: 'Small', 2: 'Large', 3: 'Emphasis', 4: 'Extra large' };

/** The four fonts: monospaced (figures line up), sans-serif, serif and rounded. */
export const FONTS = ['mono', 'sans', 'serif', 'rounded'] as const;
export type CardFont = (typeof FONTS)[number];
export const FONT_NAMES: Readonly<Record<CardFont, string>> = { mono: 'Mono', sans: 'Sans', serif: 'Serif', rounded: 'Rounded' };

/**
 * How many digits after the point a shape writes a number with, as a
 * spreadsheet's decimal places do (null: Rikyu Builder's own rule). Only
 * the writing changes: a formula that reads the shape reads its exact value.
 */
export const DECIMAL_PLACES = [0, 1, 2, 3, 4, 5, 6] as const;

export interface CardStyle {
    readonly fill: CardColor;
    readonly line: CardColor;
    readonly lineWidth: number;
    readonly lineStyle: LineStyle;
    readonly textColor: CardColor;
    readonly textSize: TextSize;
    readonly font: CardFont;
    readonly places: number | null;
    /** Whether the shape writes a comma between every three digits before the point; only the writing changes. */
    readonly grouping: boolean;
}

/** A new shape's style: white paper, a hairline grey edge, small dark monospaced text. */
export const DEFAULT_STYLE: CardStyle = {
    fill: 'white',
    line: 'grey-3',
    lineWidth: 1,
    lineStyle: 'solid',
    textColor: 'black',
    textSize: 1,
    font: 'mono',
    places: null,
    grouping: false
};

/** A saved style read back as untrusted: each well-formed part kept, the rest the default's. */
export const readStyle = (value: unknown): CardStyle => {
    if (value === null || typeof value !== 'object') return DEFAULT_STYLE;
    const saved = value as Record<string, unknown>;
    const pick = <T>(key: keyof CardStyle, ok: (v: unknown) => boolean): T =>
        (ok(saved[key]) ? saved[key] : DEFAULT_STYLE[key]) as T;
    return {
        fill: pick('fill', isCardColor),
        line: pick('line', isCardColor),
        lineWidth: pick('lineWidth', (v) => LINE_WIDTHS.includes(v as number)),
        lineStyle: pick('lineStyle', (v) => (LINE_STYLES as readonly unknown[]).includes(v)),
        textColor: pick('textColor', (v) => isCardColor(v) && v !== 'none'),
        textSize: pick('textSize', (v) => (TEXT_SIZES as readonly unknown[]).includes(v)),
        font: pick('font', (v) => (FONTS as readonly unknown[]).includes(v)),
        places: pick('places', (v) => v === null || (DECIMAL_PLACES as readonly unknown[]).includes(v)),
        grouping: pick('grouping', (v) => typeof v === 'boolean')
    };
};

/**
 * Gives every one of `cards` the style part `key` as `value`, as a drawing
 * program styles every chosen shape at once. Answers whether any changed.
 */
export const styleCards = <K extends keyof CardStyle>(cards: readonly Card[], key: K, value: CardStyle[K]): boolean => {
    let changed = false;
    for (const card of cards) {
        if (card.style[key] === value) continue;
        card.style = { ...card.style, [key]: value };
        changed = true;
    }
    return changed;
};

/** The dashes of a line of `width` pixels drawn as `style`, as SVG's `stroke-dasharray` writes them; none for a solid line. */
export const lineDashes = (style: LineStyle, width: number): string | null => {
    const w = Math.max(1, width);
    switch (style) {
        case 'solid': return null;
        case 'dashed': return `${4 * w} ${3 * w}`;
        case 'dotted': return `${w} ${2 * w}`;
        case 'dash-dot': return `${5 * w} ${2 * w} ${w} ${2 * w}`;
    }
};

// ── The cell ────────────────────────────────────────────────────────────────

/** Puts `text` in `card` as `kind`; blank text empties it. */
export const setCardText = (card: Card, text: string, kind: CellKind = 'formula'): void => {
    card.cell = text.trim() === '' ? null : { kind, text };
};

/** What `card` is to the person using it. */
export const inputKind = (card: Card): InputKind => {
    const kind = card.cell?.kind;
    if (kind === 'board') return card.cell?.drawing ? 'drawing' : card.cell?.checkered ? 'checkered' : 'board';
    // A Text shape holds characters alone, whatever is typed (a postcode, an account).
    if (kind === 'string') return 'text';
    return kind === 'checkbox' || kind === 'dropdown' || kind === 'state' || kind === 'button' || kind === 'clock' || kind === 'keys' || kind === 'pad' || kind === 'table' || kind === 'serial' || isRangeKind(kind) ? kind : 'value';
};

/**
 * The names text typed on `home` reads a shape by, in capitals: each of its
 * own shapes' names, and `SHEET.SHAPE` for every shape of every sheet, so
 * `Sheet1.span` typed alone is a reference while that shape stands, and text
 * while none does (S-11).
 */
export const readableNames = (sheets: readonly Sheet[], home: Sheet): Set<string> => {
    const names = new Set(home.children.map((card) => card.name.toUpperCase()));
    for (const sheet of sheets) for (const card of sheet.children) names.add(`${sheet.name}.${card.name}`.toUpperCase());
    return names;
};

/**
 * What Delete (or Backspace) does with one shape selected alone (S-02): on a
 * table with a square chosen, the square alone, emptied if the table is
 * typed into, left as it is if a formula gives the table; else the shape's
 * contents if it is a value or text shape holding something; else the shape.
 */
export const deleteTarget = (card: Card, squareChosen: boolean): 'square' | 'computed-square' | 'contents' | 'shape' => {
    if (card.cell?.kind === 'table' && squareChosen) return card.cell.text.trim() === '' ? 'square' : 'computed-square';
    const kind = card.line ? null : inputKind(card);
    if ((kind === 'value' || kind === 'text') && card.cell && card.cell.text.trim() !== '') return 'contents';
    return 'shape';
};

/** Whether `card` holds a formula it is worked out from, or draws with: a formula, a board's picture, a state's start, a table's formula. */
export const hasFormula = (card: Card): boolean =>
    card.cell?.kind === 'formula' || card.cell?.kind === 'board' || card.cell?.kind === 'state' || (card.cell?.kind === 'table' && card.cell.text.trim() !== '');

/**
 * `value` as a value a shape keeps with it: its data and how its language
 * writes it exactly, without any guest's own lossless form, which belongs
 * to one language and one run (a book's language may change).
 */
export const plainValue = (value: GuestValue): GuestValue => {
    switch (value.t) {
        case 'list':
            return { t: 'list', items: value.items.map(plainValue) };
        case 'record':
            return { t: 'record', entries: value.entries.map(([key, item]) => [plainValue(key), plainValue(item)] as const) };
        default: {
            const { own: _own, ...rest } = value;
            return rest as GuestValue;
        }
    }
};

export { sameValue } from './same-value';

/** `value` written as a formula of the language of `notation`: a String quoted, anything else as written exactly. */
export const formulaOf = (value: GuestValue, notation: Notation, show: (value: GuestValue) => string): string =>
    value.t === 'str' ? notation.quote(value.v) : (value.exact ?? show(value));

/**
 * Makes each of `cards` a `kind` of input, from the value `values` gives it
 * now: a value made a checkbox is ticked if it is TRUE; made a dropdown, it
 * is the dropdown's choice, with no options yet; a checkbox or a dropdown
 * made a value again holds its value as a formula (`write`). Whether any changed.
 */
export const setInputKind = (
    cards: readonly Card[],
    kind: InputKind,
    valueOf: (card: Card) => GuestValue | undefined,
    write: (value: GuestValue) => string
): boolean => {
    let changed = false;
    for (const card of cards) {
        if (inputKind(card) === kind) continue;
        changed = true;
        if (card.cell?.kind === 'board' && (kind === 'board' || kind === 'checkered' || kind === 'drawing')) {
            // A board made a drawing, or a drawing a board, keeps its picture; what was clicked is no longer a place on it.
            const { drawing: _drawing, ...rest } = card.cell;
            card.cell = { ...rest, checkered: kind === 'checkered', ...(kind === 'drawing' ? { drawing: true } : {}), ...(Boolean(card.cell.drawing) !== (kind === 'drawing') ? { pick: null } : {}) };
            continue;
        }
        // A slider made a knob, or a knob a slider, keeps its range and where it stands.
        if (isRangeKind(card.cell?.kind) && (kind === 'slider' || kind === 'knob')) {
            card.cell = { ...card.cell!, kind };
            continue;
        }
        if (kind !== 'state') {
            delete card.next;
            delete card.seed;
            delete card.undoAll;
            delete card.keepValue;
            delete card.still;
            delete card.settles;
        }
        // A formula is kept as the formula of what the shape becomes: a
        // board's picture, a state's start, or a value's own.
        const formula = hasFormula(card) ? card.cell!.text : null;
        const value = valueOf(card);
        const known = value !== undefined && value.t !== 'nil' ? plainValue(value) : null;
        const typed = card.cell?.kind === 'text' || card.cell?.kind === 'string';
        if (kind === 'text') {
            // What was typed stays as the characters it is: a formula's own text (`100-0001`, not 99), text as it is, an input's value as written.
            const characters = card.cell?.kind === 'formula' || typed ? card.cell!.text : known ? (known.t === 'str' ? known.v : write(known)) : '';
            card.cell = { kind: 'string', text: characters };
            continue;
        }
        const text = formula ?? (typed ? write({ t: 'str', v: card.cell!.text.trim() }) : known ? write(known) : '');
        if (kind === 'checkbox') card.cell = { kind, text: '', checked: known?.t === 'bool' && known.v };
        // A button's label is only what is typed: with none, it shows its name, which the formula bar shows faintly as a hint.
        else if (kind === 'button') {
            card.cell = { kind, text: typed ? card.cell!.text.trim() : '', presses: 0 };
            // The shape itself is the key: one still in the plain white and black takes the blue of what can be operated.
            if (card.style.fill === DEFAULT_STYLE.fill && card.style.textColor === DEFAULT_STYLE.textColor) card.style = { ...card.style, fill: 'blue-4', textColor: 'white' };
        }
        else if (kind === 'dropdown') card.cell = { kind, text: '', choice: known };
        // A slider's or a knob's range is 0 to 100 until one is written: a whole number within it stays where it is.
        else if (kind === 'slider' || kind === 'knob') card.cell = { kind, text: '', notch: defaultNotch(known) };
        else if (kind === 'pad') card.cell = { kind, text: '', notch: 0, notchY: 0 };
        else if (kind === 'board' || kind === 'checkered') card.cell = { kind: 'board', text, pick: null, checkered: kind === 'checkered' };
        else if (kind === 'drawing') card.cell = { kind: 'board', text, pick: null, checkered: false, drawing: true };
        // A value shown as a table keeps its formula; any other starts as an empty table to type into.
        else if (kind === 'table') card.cell = formula !== null && known && tableView(known) ? { kind, text: formula, table: [] } : { kind, text: '', table: [['', ''], ['', '']] };
        else if (kind === 'state') card.cell = { kind, text };
        // A clock's formula is how many times a second it ticks; a keys shape's, the keys it takes.
        else if (kind === 'clock') card.cell = { kind, text: formula ?? '', ticks: 0 };
        else if (kind === 'keys') card.cell = { kind, text: '', keysHeld: [], keysPressed: [] };
        // A serial port's formula is how fast it talks, in bits a second; it is closed until connected.
        else if (kind === 'serial') card.cell = { kind, text: '' };
        else card.cell = text.trim() !== '' ? { kind: 'formula', text } : null;
    }
    return changed;
};

/** A card's new shape, in squares: at least one, at most the grid's bounds. */
export const resizeCard = (card: Card, rows: number, columns: number): void => {
    card.rows = Math.min(Math.max(1, Math.floor(rows)), MAX_ROWS);
    card.columns = Math.min(Math.max(1, Math.floor(columns)), MAX_COLUMNS);
};

// ── Names ───────────────────────────────────────────────────────────────────

/** The longest name a shape or a sheet may have. */
export const MAX_NAME = 40;

/**
 * Whether `name` is shaped as a shape's or a sheet's name: a letter or `_`,
 * then letters, digits and `_`, at most 40 characters, so that it is a
 * variable's name in every guest language as it stands. Whether the
 * language already uses it is `NameRules.reserved`.
 */
export const isCardName = (name: string): boolean => name.length <= MAX_NAME && /^[A-Za-z_][A-Za-z0-9_]*$/u.test(name);

/** A name made from `name`: each character a name cannot hold becomes `_`, and one that starts with a digit gets `_` in front. */
export const nameFrom = (name: string): string => {
    const mended = name.trim().replace(/[^A-Za-z0-9_]/gu, '_');
    return (/^[0-9]/u.test(mended) ? `_${mended}` : mended).slice(0, MAX_NAME);
};

/**
 * A new shape's name: drawn at random (`randomName`), as a new sheet's is,
 * apart from every card of `cards` (every shape of the workbook, where the
 * caller gives them all) and `reserved` (the sheets' names), ignoring case,
 * and from what `refused` refuses (the language's own words).
 */
export const freshShapeName = (
    cards: readonly Card[],
    reserved: readonly string[] = [],
    random: () => number = Math.random,
    refused: (name: string) => boolean = () => false
): string => {
    const taken = new Set([...cards.map((card) => card.name), ...reserved].map((name) => name.toUpperCase()));
    return randomName(random, (name) => !taken.has(name.toUpperCase()) && !refused(name));
};

/** The first `shape1`, `shape2`, ... that no card, nor any of `reserved` (the sheets' names), is named (names ignore case). */
export const freshCardName = (cards: readonly Card[], stem = 'shape', reserved: readonly string[] = []): string => {
    const taken = new Set([...cards.map((card) => card.name), ...reserved].map((name) => name.toUpperCase()));
    for (let n = 1; ; n += 1) {
        const name = `${stem}${n}`;
        if (!taken.has(name.toUpperCase())) return name;
    }
};

/**
 * Why `name` cannot name `own` (a shape, a sheet, or a new sheet for
 * `null`) in the workbook of `sheets`, in words that say which rule it
 * breaks, or null when it can. `language` is the guest's name.
 */
export const nameProblem = (
    sheets: readonly Sheet[],
    own: Card | Sheet | null,
    name: string,
    rules: Pick<NameRules, 'reserved'>,
    language: string
): string | null => {
    if (name === '') return 'A name cannot be empty';
    if (name.length > MAX_NAME) return `'${name}' is too long: a name has at most ${MAX_NAME} characters`;
    const odd = [...name].find((char) => !/[A-Za-z0-9_]/u.test(char));
    if (odd !== undefined) return `'${name}' cannot be a name: '${odd}' is not a letter A–Z, a digit or _`;
    if (/^[0-9]/u.test(name)) return `'${name}' cannot be a name: a name cannot start with a digit`;
    const upper = name.toUpperCase();
    const isSheet = own !== null && sheets.includes(own as Sheet);
    // A shape's name is its own sheet's: another sheet may have a shape of the same name.
    const home = own === null || isSheet ? null : sheets.find((sheet) => sheet.children.includes(own as Card)) ?? null;
    // A shape's name is read on its sheet, and in its own formulas: neither language may use it.
    const ownScope = home && own && (own as Card).language !== undefined ? own as Card : null;
    if (rules.reserved(name, home ?? undefined) || (ownScope !== null && rules.reserved(name, ownScope))) return `'${name}' cannot be a name: ${language} already uses it`;
    for (const sheet of sheets) {
        if (sheet !== own && sheet.name.toUpperCase() === upper) {
            return `'${name}' cannot be a name: the sheet ${sheet.name} has it${sheet.name === name ? '' : ' (names ignore case)'}`;
        }
        // A sheet's name is no shape's anywhere, so `Sheet1.price` always reads through a sheet.
        if (!isSheet && sheet !== home) continue;
        const other = sheet.children.find((card) => card !== own && card.name.toUpperCase() === upper);
        if (other) {
            return isSheet
                ? `'${name}' cannot be a sheet's name: a shape on ${sheet.name} has it${other.name === name ? '' : ` as ${other.name} (names ignore case)`}`
                : `'${name}' cannot be a name: another shape on ${sheet.name} has it${other.name === name ? '' : ` as ${other.name} (names ignore case)`}`;
        }
    }
    return null;
};

/**
 * Renames `card`, a shape of one of `sheets`, refusing a name not shaped as
 * a name, one the language uses, a sheet's, and one another shape of its
 * sheet has, and rewrites each reference to it: `name` in its own sheet's
 * formulas, and `Sheet.name` through its sheet in any.
 */
export const renameCard = (sheets: readonly Sheet[], card: Card, name: string, rules: NameRules): boolean => {
    const home = sheets.find((sheet) => sheet.children.includes(card));
    if (!home || !isCardName(name) || rules.reserved(name, home) || (card.language !== undefined && rules.reserved(name, card))) return false;
    if (home.children.some((other) => other !== card && other.name.toUpperCase() === name.toUpperCase())) return false;
    if (sheets.some((sheet) => sheet.name.toUpperCase() === name.toUpperCase())) return false;
    const from = card.name;
    card.name = name;
    rewriteFormulas(sheets, rules, shapeRename(sheets, home, from, name));
    return true;
};

/**
 * How a reference written in a formula on `sheet` is to be written, or null
 * to leave it: the rewrite of one rename.
 */
type Rewrite = (written: string, sheet: Sheet) => string | null;

/** A reference split at its first point: the sheet's name and the shape's, or the name alone. */
const splitReference = (written: string): { head: string; tail: string | null } => {
    const dot = written.indexOf('.');
    return dot > 0 ? { head: written.slice(0, dot), tail: written.slice(dot + 1) } : { head: written, tail: null };
};

/** The rewrite of renaming the shape `from` on `home` to `to`. */
const shapeRename = (sheets: readonly Sheet[], home: Sheet, from: string, to: string): Rewrite => {
    const sheetName = home.name.toUpperCase();
    const isSheet = (name: string): boolean => sheets.some((sheet) => sheet.name.toUpperCase() === name.toUpperCase());
    return (written, sheet) => {
        const { head, tail } = splitReference(written);
        if (tail !== null) {
            // Through a sheet, it is the shape of that sheet; otherwise a field of a value, whose name is read on its own.
            return isSheet(head) && head.toUpperCase() === sheetName && tail.toUpperCase() === from.toUpperCase() ? `${head}.${to}` : null;
        }
        return sheet === home && head.toUpperCase() === from.toUpperCase() ? to : null;
    };
};

/** The rewrite of renaming the sheet `from` to `to`: every reference through it. */
const sheetRename = (from: string, to: string): Rewrite => (written) => {
    const { head, tail } = splitReference(written);
    return tail !== null && head.toUpperCase() === from.toUpperCase() ? `${to}.${tail}` : null;
};

/** Every formula of `sheets`' shapes with the references `rewrite` reaches rewritten, each read on its own sheet. */
const rewriteFormulas = (sheets: readonly Sheet[], rules: NameRules, rewrite: Rewrite, only?: (scope: Scope) => boolean): number => {
    let rewritten = 0;
    for (const sheet of sheets) {
        for (const card of sheet.children) {
            // Each formula is read in its own shape's language, and its names on its own sheet.
            const scope = scopeOf(card, sheet);
            if (only && !only(scope)) continue;
            const was = JSON.stringify([card.cell?.text, card.next, card.showWhen, card.check, card.rules, card.effects]);
            const renamed = (text: string): string => {
                const names = rules.references(text, scope);
                if (!names) return text;
                const replacements = new Map<string, string>();
                for (const name of names) {
                    const to = rewrite(name, sheet);
                    if (to !== null && to !== name) replacements.set(name.toUpperCase(), to);
                }
                return replacements.size === 0 ? text : rules.rename(text, replacements, scope);
            };
            if (card.rules?.some((rule) => renamed(rule.when) !== rule.when)) {
                card.rules = card.rules.map((rule) => ({ ...rule, when: renamed(rule.when) }));
            }
            if (card.showWhen) card.showWhen = renamed(card.showWhen);
            if (card.check) {
                const when = renamed(card.check.when);
                if (when !== card.check.when) card.check = { ...card.check, when };
            }
            if (card.next) card.next = renamed(card.next);
            if (card.effects?.some((effect) => renamed(effect.when) !== effect.when)) {
                card.effects = card.effects.map((effect) => ({ ...effect, when: renamed(effect.when) }));
            }
            const cell = card.cell;
            if (cell && (hasFormula(card) || cell.kind === 'dropdown' || cell.kind === 'clock' || cell.kind === 'keys' || cell.kind === 'serial' || cell.kind === 'pad' || isRangeKind(cell.kind))) {
                const text = renamed(cell.text);
                if (text !== cell.text) card.cell = { ...cell, text };
            }
            if (JSON.stringify([card.cell?.text, card.next, card.showWhen, card.check, card.rules, card.effects]) !== was) rewritten += 1;
        }
    }
    return rewritten;
};

/**
 * Rewrites every call of the shared code's function `from` as `to` (W-05),
 * where the formulas are written in the language `only` says, as a shape's
 * rename rewrites its references: values, Next values, Show when, rules,
 * validations and effects. Answers how many shapes changed.
 */
export const renameWordCalls = (sheets: readonly Sheet[], rules: NameRules, from: string, to: string, only: (scope: Scope) => boolean): number =>
    rewriteFormulas(sheets, rules, (written) => (written.toUpperCase() === from.toUpperCase() ? to : null), only);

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

/**
 * Every pair of `cards` (the cards of one sheet, back to front) whose boxes
 * share area, the one further back first: where the canvas shows the back
 * one's outline over the front one, so a shape lying over another is seen
 * to.
 */
export const overlapPairs = (cards: readonly Card[]): [back: Card, front: Card][] => {
    const pairs: [Card, Card][] = [];
    cards.forEach((back, index) => {
        if (back.line) return;
        for (const front of cards.slice(index + 1)) {
            if (!front.line && rectsOverlap(cardRect(back), cardRect(front))) pairs.push([back, front]);
        }
    });
    return pairs;
};

/** Which way a restacking moves the chosen cards: past the next shape over or under them, or to the very front or back. */
export type Restack = 'forward' | 'backward' | 'front' | 'back';

/**
 * Moves `chosen` (some of `cards`, the cards of one sheet in their order
 * from back to front) in that order, as a drawing program's Bring forward,
 * Send backward, Bring to front and Send to back do. Forward and backward
 * take each chosen card past the nearest card that lies over (or under) it,
 * since passing one it does not touch would change nothing to be seen; the
 * chosen keep their order among themselves. Answers whether the order
 * changed.
 */
export const restackCards = (cards: Card[], chosen: readonly Card[], how: Restack): boolean => {
    const before = [...cards];
    const isChosen = (card: Card): boolean => chosen.includes(card);
    if (how === 'front' || how === 'back') {
        const moving = cards.filter(isChosen);
        const staying = cards.filter((card) => !isChosen(card));
        cards.splice(0, cards.length, ...(how === 'front' ? [...staying, ...moving] : [...moving, ...staying]));
    } else {
        const touches = (a: Card, b: Card): boolean => rectsOverlap(cardRect(a), cardRect(b));
        // Forward, the frontmost chosen card moves first, so one chosen card
        // never has to pass another; backward, the backmost.
        const order = cards.filter(isChosen);
        if (how === 'forward') order.reverse();
        for (const card of order) {
            const at = cards.indexOf(card);
            if (how === 'forward') {
                const past = cards.findIndex((other, index) => index > at && !isChosen(other) && touches(card, other));
                if (past < 0) continue;
                cards.splice(at, 1);
                cards.splice(past, 0, card);
            } else {
                let past = -1;
                for (let index = at - 1; index >= 0; index -= 1) {
                    if (!isChosen(cards[index]!) && touches(card, cards[index]!)) {
                        past = index;
                        break;
                    }
                }
                if (past < 0) continue;
                cards.splice(at, 1);
                cards.splice(past, 0, card);
            }
        }
    }
    return cards.some((card, index) => card !== before[index]);
};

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
/** The nearest point of the grid to `at`, the grid's lines `offset` from the page's edge and a square apart. */
export const snapToGrid = (at: number, offset = 0): number => Math.max(offset, offset + Math.round((at - offset) / SQUARE) * SQUARE);

/**
 * Where a card dragged to `moving` comes to rest: on the nearest point of the
 * grid, so its squares line up with every other card's and cards brought
 * side by side join edge to edge. A card may come to rest over others; the
 * canvas shows where it does (see `overlapPairs`).
 */
export const snapRect = (moving: Rect, offset: { readonly x: number; readonly y: number } = { x: 0, y: 0 }): { x: number; y: number } =>
    ({ x: snapToGrid(moving.x, offset.x), y: snapToGrid(moving.y, offset.y) });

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
            : how === 'center' ? left + Math.round((right - left - r.width) / 2 / SQUARE) * SQUARE : card.x;
        const y = how === 'top' ? top : how === 'bottom' ? bottom - r.height
            : how === 'middle' ? top + Math.round((bottom - top - r.height) / 2 / SQUARE) * SQUARE : card.y;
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
        // On the grid the first stands on, whatever its lines' offset.
        const place = first[key] + Math.round((at - first[key]) / SQUARE) * SQUARE;
        if (place !== card[key]) moved = true;
        card[key] = place;
        at += size(card) + gap;
    }
    return moved;
};

/**
 * Runs `arrange` (an alignment, a spacing or a nudge of some of `cards`, the
 * cards of one sheet) and keeps what it did only if every card then stays on
 * `page`; otherwise every card goes back where it was. Cards may come to lie
 * over one another. Answers whether cards moved, stayed, or could not move
 * without leaving the page.
 */
export const arrangeOnPage = (
    cards: readonly Card[],
    arrange: () => boolean | null,
    page?: Rect
): 'moved' | 'unchanged' | 'outside' => {
    const before = cards.map((card) => ({ x: card.x, y: card.y }));
    // An arrangement that says null moved shapes somewhere they may not stand.
    const done = arrange();
    if (done === false) return 'unchanged';
    const outcome = done === null || (page && !cards.every((card) => rectHolds(page, cardRect(card)))) ? 'outside' : 'moved';
    if (outcome !== 'moved') cards.forEach((card, index) => Object.assign(card, before[index]));
    return outcome;
};

/** The room a new card is given from the page's corner and from its neighbour: 32 pixels. */
export const CARD_MARGIN = 4 * SQUARE;

/**
 * Where a new card goes: right of every card, level with the highest; the
 * first of a page `CARD_MARGIN` inside its inner trim, where the grid's
 * line every 4 squares runs, as the grid is laid out from the trim (K-08).
 */
export const freshCardPlace = (cards: readonly Card[]): { x: number; y: number } => {
    if (cards.length === 0) return { x: INNER_TRIM + CARD_MARGIN, y: INNER_TRIM + CARD_MARGIN };
    const right = Math.max(...cards.map((card) => card.x + card.columns * SQUARE));
    const top = Math.min(...cards.map((card) => card.y));
    return { x: right + CARD_MARGIN, y: top };
};

/**
 * A new card, placed among `cards` (the cards of its sheet) and named apart
 * from `named` (every card of the workbook, which `cards` are by default).
 */
export const newCard = (
    cards: readonly Card[],
    id: string,
    named: readonly Card[] = cards,
    reserved: readonly string[] = [],
    random: () => number = Math.random,
    refused: (name: string) => boolean = () => false
): Card => ({
    id,
    name: freshShapeName(named, reserved, random, refused),
    ...freshCardPlace(cards),
    ...DEFAULT_CARD,
    align: DEFAULT_ALIGN,
    style: DEFAULT_STYLE,
    cell: null
});

/**
 * A new shape of `corners` corners made where the author asked for it, its
 * top-left on the grid point nearest `at` (a point on the canvas): a
 * rectangle 32 pixels high and 96 wide, as a spreadsheet's cell is, and any
 * other outline 96 pixels each way, so a circle is round. It
 * is named apart from `named`, and may lie over others of `cards`, in front
 * of them. Null only for a count of corners no outline has.
 */
export const newCardAt = (
    cards: readonly Card[],
    id: string,
    at: { readonly x: number; readonly y: number },
    corners: number,
    named: readonly Card[] = cards,
    reserved: readonly string[] = [],
    random: () => number = Math.random,
    refused: (name: string) => boolean = () => false,
    grid: { readonly x: number; readonly y: number } = { x: 0, y: 0 }
): Card | null => {
    if (!isCorners(corners)) return null;
    const rows = corners === 4 ? DEFAULT_CARD.rows : ROUND_SIDE;
    // A lens is made in its own proportions, about 1 : √3, so its two corners show sharp.
    const columns = corners === LENS ? 7 : corners === 4 ? DEFAULT_CARD.columns : ROUND_SIDE;
    const card: Card = {
        id,
        name: freshShapeName(named, reserved, random, refused),
        x: snapToGrid(at.x, grid.x),
        y: snapToGrid(at.y, grid.y),
        rows,
        columns,
        corners,
        align: DEFAULT_ALIGN,
        style: DEFAULT_STYLE,
        cell: null
    };
    return card;
};

/** An outline's name, its count of corners: `1 corner`, `5 corners`. */
export const outlineName = (corners: number): string => `${corners} ${corners === 1 ? 'corner' : 'corners'}`;

/** Gives `card` the outline of `corners` corners (1, an ellipse; 2, a lens); answers whether it changed. */
export const setCorners = (card: Card, corners: number): boolean => {
    if (card.line || !isCorners(corners) || (corners === card.corners && !card.path)) return false;
    card.corners = corners;
    delete card.path;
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
    readonly align: CardAlign;
    readonly style: CardStyle;
    readonly cell: CardCell | null;
    readonly rules?: readonly StyleRule[];
    readonly check?: ValueCheck;
    readonly showWhen?: string;
    readonly next?: string;
    readonly seed?: number;
    readonly undoAll?: boolean;
    readonly keepValue?: boolean;
    /** A state's inputs read only for their values, each by its sheet's name and its own, `Sheet1.d`. */
    readonly still?: readonly string[];
    readonly settles?: boolean;
    readonly image?: CardImage;
    readonly effects?: readonly SavedEffect[];
    readonly path?: readonly Ring[];
    /** A line's, its ends' shapes by name on its own sheet. */
    readonly line?: { readonly points: Ring; readonly arrows: CardLine['arrows']; readonly from?: string; readonly to?: string };
    readonly groups?: readonly string[];
    /** Its corners' radius in squares; `true`, as a workbook saved before there were steps has it, is one square. */
    readonly rounded?: number | boolean;
    readonly language?: string;
    /** The shapes inside it, saved as it is. */
    readonly children?: readonly SavedCard[];
}

/**
 * Whether a saved card keeps what its state has moved on to: by default
 * every state's is kept; a workbook saved for later leaves out a state's
 * that a clock or keys move, unless it is set to keep it.
 */
export type KeepHeld = (card: Card) => boolean;

/** A cell as saved: a clock's ticks and a keys shape's keys are the moment's, and never saved; a state's held value only if `keep`. */
const savedCell = (cell: CardCell | null, keep: boolean): CardCell | null => {
    if (!cell) return null;
    if (cell.kind === 'clock') return { kind: 'clock', text: cell.text };
    if (cell.kind === 'keys') return { kind: 'keys', text: cell.text };
    // A serial port's connection and the lines it sent are the moment's; the port it was open on is kept, to open it again.
    if (cell.kind === 'serial') return { kind: 'serial', text: cell.text, ...(cell.serialPort ? { serialPort: cell.serialPort } : {}) };
    if (cell.kind === 'pad') return { kind: 'pad', text: cell.text, notch: cell.notch ?? 0, notchY: cell.notchY ?? 0 };
    if (cell.kind === 'state' && !keep) return { kind: 'state', text: cell.text };
    // A state holds its value as the guest gave it, kept there by number; saved, it is the plain value.
    if (cell.kind === 'state' && cell.held !== undefined) return { ...cell, held: plainValue(cell.held) };
    return cell;
};

export const saveCards = (
    cards: readonly Card[],
    keep: KeepHeld = () => true,
    nameOf: (id: string) => string | undefined = () => undefined,
    /** The top-left of the shape they are inside, which a saved shape is placed from. */
    origin: { readonly x: number; readonly y: number } = { x: 0, y: 0 },
    /** Every shape of their sheet, flat, where a shape inside another finds it (`parent`) and a line its ends. */
    all: readonly Card[] = cards
): SavedCard[] => {
    // Only the shapes lying on what they are saved in come first; each takes the shapes inside it along.
    const here = cards === all ? cards.filter((card) => card.parent === undefined || !all.some((each) => each.id === card.parent)) : cards;
    return here.map((card) => {
        const effects = saveEffects(card.effects, nameOf);
        const still = (card.still ?? []).map(nameOf).filter((name): name is string => name !== undefined);
        return {
        name: card.name,
        x: card.x - origin.x,
        y: card.y - origin.y,
        rows: card.rows,
        columns: card.columns,
        corners: card.corners,
        align: card.align,
        style: card.style,
        cell: savedCell(card.cell, keep(card)),
        ...(card.rules && card.rules.length > 0 ? { rules: card.rules } : {}),
        ...(card.check ? { check: card.check } : {}),
        ...(card.showWhen ? { showWhen: card.showWhen } : {}),
        ...(card.next ? { next: card.next } : {}),
        ...(card.seed !== undefined ? { seed: card.seed } : {}),
        ...(card.undoAll ? { undoAll: true } : {}),
        ...(card.keepValue ? { keepValue: true } : {}),
        ...(still.length > 0 ? { still } : {}),
        ...(card.settles ? { settles: true } : {}),
        ...(card.image ? { image: card.image } : {}),
        ...(effects ? { effects } : {}),
        ...(card.path ? { path: card.path } : {}),
        ...(card.line ? { line: savedLine(card.line, all) } : {}),
        ...(card.groups && card.groups.length > 0 ? { groups: card.groups } : {}),
        ...(card.rounded ? { rounded: card.rounded } : {}),
        ...(card.language === undefined ? {} : { language: card.language }),
        // A sheet's shapes are a flat list of their own; any other shape's are those that name it as `parent`.
        ...(card.children ? { children: saveCards(card.children, keep, nameOf) } : {}),
        ...(!card.children && all.some((each) => each.parent === card.id)
            ? { children: saveCards(all.filter((each) => each.parent === card.id), keep, nameOf, { x: card.x, y: card.y }, all) }
            : {})
        };
    });
};

/** A line as saved: the shapes it runs between by name, as ids are the session's own. */
const savedLine = (line: CardLine, cards: readonly Card[]): SavedCard['line'] => {
    const name = (id: string | undefined): string | undefined => cards.find((card) => card.id === id && !card.line)?.name;
    const from = name(line.from);
    const to = name(line.to);
    return { points: line.points, arrows: line.arrows, ...(from ? { from } : {}), ...(to ? { to } : {}) };
};

/** Saved rings read back as untrusted: each ring of three or more finite points (two or more for a line), kept within its box. */
export const readRings = (value: unknown, least = 3): Ring[] => {
    if (!Array.isArray(value)) return [];
    const clamp = (at: number): number => Math.min(1, Math.max(0, at));
    return value.flatMap((ring: unknown) => {
        if (!Array.isArray(ring) || ring.length > 10000) return [];
        const points = ring.flatMap((point: unknown) =>
            Array.isArray(point) && point.length === 2 && point.every((at) => typeof at === 'number' && Number.isFinite(at))
                ? [[clamp(point[0] as number), clamp(point[1] as number)] as const]
                : []);
        return points.length >= least ? [points] : [];
    }).slice(0, 1000);
};

const ARROW_ENDS: readonly CardLine['arrows'][] = ['none', 'start', 'end', 'both'];

/** Whether `value` is a group's mark as saved. */
const isGroupMark = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9_-]{1,40}$/u.test(value);

const finite = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) ? value : fallback;

const textOf = (cell: unknown): string | undefined => {
    const text = cell !== null && typeof cell === 'object' ? (cell as Record<string, unknown>).text : undefined;
    return typeof text === 'string' ? text : undefined;
};

/** A saved cell's kind, when it was saved with one of today's. */
const kindOf = (cell: unknown): CellKind | undefined => {
    const kind = cell !== null && typeof cell === 'object' ? (cell as Record<string, unknown>).kind : undefined;
    return kind === 'formula' || kind === 'text' || kind === 'string' || kind === 'checkbox' || kind === 'dropdown' || kind === 'board' || kind === 'state' || kind === 'button' ||
        kind === 'clock' || kind === 'keys' || kind === 'slider' || kind === 'knob' || kind === 'pad' || kind === 'table' || kind === 'serial' ? kind : undefined;
};

/** A saved value read back as untrusted: the value if it is well formed, else null. */
export const readSavedValue = (value: unknown, depth = 0): GuestValue | null => {
    if (value === null || typeof value !== 'object' || depth > 32) return null;
    const saved = value as Record<string, unknown>;
    const exact = typeof saved.exact === 'string' ? { exact: saved.exact } : {};
    const integer = (text: unknown): text is string => typeof text === 'string' && /^-?\d+$/u.test(text);
    switch (saved.t) {
        case 'num':
            return integer(saved.n) && integer(saved.d) ? { t: 'num', n: saved.n, d: saved.d, ...exact } : null;
        case 'real':
            return (saved.sign === '' || saved.sign === '-') && (saved.exponent === null || Number.isInteger(saved.exponent)) && typeof saved.digits === 'string' && /^\d*$/u.test(saved.digits)
                ? { t: 'real', sign: saved.sign, exponent: saved.exponent as number | null, digits: saved.digits, ...exact }
                : null;
        case 'float':
            return typeof saved.v === 'number' ? { t: 'float', v: saved.v, ...exact } : null;
        case 'str':
        case 'sym':
            return typeof saved.v === 'string' ? { t: saved.t, v: saved.v, ...exact } : null;
        case 'bool':
            return typeof saved.v === 'boolean' ? { t: 'bool', v: saved.v, ...exact } : null;
        case 'nil':
            return { t: 'nil', ...exact };
        case 'list': {
            if (!Array.isArray(saved.items)) return null;
            const items = saved.items.map((item: unknown) => readSavedValue(item, depth + 1));
            return items.every((item): item is GuestValue => item !== null) ? { t: 'list', items, ...exact } : null;
        }
        case 'record': {
            if (!Array.isArray(saved.entries)) return null;
            const entries: (readonly [GuestValue, GuestValue])[] = [];
            for (const entry of saved.entries as unknown[]) {
                if (!Array.isArray(entry) || entry.length !== 2) return null;
                const key = readSavedValue(entry[0], depth + 1);
                const item = readSavedValue(entry[1], depth + 1);
                if (!key || !item) return null;
                entries.push([key, item]);
            }
            return { t: 'record', entries, ...exact };
        }
        default:
            return null;
    }
};

/** Whether `value` is a seed: a whole number from 0 to 2^32 - 1. */
export const isSeed = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffffff;

/** A saved cell read back: an input as it was, a formula or text if it holds any text, else none. */
const readSavedCell = (cell: unknown): CardCell | null => {
    const kind = kindOf(cell);
    const text = textOf(cell);
    if (kind === 'checkbox') return { kind, text: text ?? '', checked: (cell as Record<string, unknown>).checked === true };
    if (kind === 'button') {
        const presses = (cell as Record<string, unknown>).presses;
        return { kind, text: text ?? '', presses: typeof presses === 'number' && Number.isSafeInteger(presses) && presses >= 0 ? presses : 0 };
    }
    if (kind === 'dropdown') return { kind, text: text ?? '', choice: readSavedValue((cell as Record<string, unknown>).choice) };
    if (kind === 'slider' || kind === 'knob') {
        const notch = (cell as Record<string, unknown>).notch;
        return { kind, text: text ?? '', notch: typeof notch === 'number' && Number.isSafeInteger(notch) && notch >= 0 ? notch : 0 };
    }
    if (kind === 'pad') {
        const saved = cell as Record<string, unknown>;
        const steps = (notch: unknown): number => typeof notch === 'number' && Number.isSafeInteger(notch) && notch >= 0 ? notch : 0;
        return { kind, text: text ?? '', notch: steps(saved.notch), notchY: steps(saved.notchY) };
    }
    if (kind === 'table') {
        const saved = (cell as Record<string, unknown>).table;
        const grid = Array.isArray(saved) ? saved.filter(Array.isArray).map((row: unknown[]) => row.map((each) => (typeof each === 'string' ? each : ''))) : [];
        return { kind, text: text ?? '', table: grid };
    }
    if (kind === 'board') {
        const saved = cell as Record<string, unknown>;
        return { kind, text: text ?? '', pick: readSavedValue(saved.pick), checkered: saved.checkered === true, ...(saved.drawing === true ? { drawing: true } : {}) };
    }
    if (kind === 'state') {
        const saved = cell as Record<string, unknown>;
        const held = readSavedValue(saved.held);
        return { kind, text: text ?? '', ...(held ? { held, ...(isSeed(saved.seed) ? { seed: saved.seed } : {}) } : {}) };
    }
    if (kind === 'clock') return { kind, text: text ?? '', ticks: 0 };
    if (kind === 'keys') return { kind, text: text ?? '', keysHeld: [], keysPressed: [] };
    if (kind === 'serial') {
        const port = readPortIds((cell as Record<string, unknown>).serialPort);
        return { kind, text: text ?? '', ...(port ? { serialPort: port } : {}) };
    }
    // A Text shape stays one even while empty.
    if (kind === 'string') return { kind, text: text ?? '' };
    return text !== undefined && text.trim() !== '' ? { kind: kind ?? 'formula', text } : null;
};

/**
 * Saved cards read back as untrusted: a card keeps what is well formed (a
 * name no other card has, here or among `taken`, a shape, its cell, a place
 * on the grid over no other card) and anything else is dropped or, for a
 * place, put right. A name not shaped as a name keeps what it can
 * (`unit-price` becomes `unit_price`), and `renamed` collects each such old
 * name and the new one, so references to it can be rewritten once every
 * sheet is read. A cell saved before cells had today's kinds is collected
 * in `undecided`, to be told text from formula once every name is known.
 */
export const readSavedCards = (
    value: unknown,
    makeId: () => string,
    taken: readonly Card[] = [],
    renamed: Map<string, string> = new Map(),
    pitch: number = SQUARE,
    undecided: Card[] = [],
    pendingEffects: [Card, unknown][] = [],
    pendingStill: [Card, unknown][] = [],
    /** The id a shape of this name is to keep, if any; else it is given a new one. */
    keepId: (name: string) => string | undefined = () => undefined
): Card[] => {
    if (!Array.isArray(value)) return [];
    const cards: Card[] = [];
    const lineEnds: [Card, unknown, unknown][] = [];
    const nameFree = (name: string): boolean =>
        ![...cards, ...taken].some((card) => card.name.toUpperCase() === name.toUpperCase());
    for (const item of value as unknown[]) {
        if (item === null || typeof item !== 'object') continue;
        const saved = item as Record<string, unknown>;
        // A line has no name: it is no shape, only how two shapes stand to each other.
        const isLine = saved.line !== null && typeof saved.line === 'object';
        const written = isLine ? '' : typeof saved.name === 'string' ? saved.name : '';
        if (!isLine && (written === '' || (isCardName(written) && !nameFree(written)))) continue;
        let name = written;
        if (!isLine && !isCardName(name)) {
            const mended = nameFrom(written);
            name = isCardName(mended) && nameFree(mended) ? mended : freshCardName([...cards, ...taken], isCardName(`${mended}_`) ? `${mended}_` : 'shape');
            renamed.set(written, name);
        }
        // Kept to the half square, so a grid whose lines lie half a square in from the page's edge keeps its places.
        const half = SQUARE / 2;
        const x = pitch === SQUARE ? Math.max(0, Math.round(finite(saved.x, 0) / half) * half) : Math.max(0, finite(saved.x, 0));
        const y = pitch === SQUARE ? Math.max(0, Math.round(finite(saved.y, 0) / half) * half) : Math.max(0, finite(saved.y, 0));
        // A book saved before outlines were counted from one kept the ellipse as 0 corners.
        const corners = saved.corners === 0 ? ELLIPSE : isCorners(saved.corners) ? saved.corners : DEFAULT_CARD.corners;
        const align = isAlign(saved.align) ? { across: saved.align.across, down: saved.align.down } : DEFAULT_ALIGN;
        const style = readStyle(saved.style);
        const kind = kindOf(saved.cell);
        const card: Card = {
            id: (isLine ? undefined : keepId(name)) ?? makeId(), name, x, y, rows: DEFAULT_CARD.rows, columns: DEFAULT_CARD.columns, corners, align, style,
            cell: readSavedCell(saved.cell)
        };
        const rules = readRules(saved.rules);
        if (rules.length > 0) card.rules = rules;
        const check = readCheck(saved.check);
        if (check) card.check = check;
        if (typeof saved.showWhen === 'string' && saved.showWhen.trim() !== '') card.showWhen = saved.showWhen;
        if (card.cell?.kind === 'state') {
            if (typeof saved.next === 'string' && saved.next.trim() !== '') card.next = saved.next;
            if (isSeed(saved.seed)) card.seed = saved.seed;
            if (saved.undoAll === true) card.undoAll = true;
            if (saved.keepValue === true) card.keepValue = true;
            if (saved.settles === true) card.settles = true;
            // The inputs it reads only for their values name their shapes, found once every sheet is read.
            if (Array.isArray(saved.still)) pendingStill.push([card, saved.still]);
        }
        const image = readImage(saved.image);
        if (image) card.image = image;
        const path = readRings(saved.path);
        if (path.length > 0) card.path = path;
        const line = saved.line !== null && typeof saved.line === 'object' ? saved.line as Record<string, unknown> : null;
        const points = line ? readRings([line.points], 2)[0] : undefined;
        if (line && points) {
            card.line = { points, arrows: ARROW_ENDS.includes(line.arrows as CardLine['arrows']) ? line.arrows as CardLine['arrows'] : 'none' };
            delete card.path;
            // Its ends' shapes are found by name once the sheet is read.
            if (typeof line.from === 'string' || typeof line.to === 'string') lineEnds.push([card, line.from, line.to]);
        }
        if (Array.isArray(saved.groups)) {
            const groups = saved.groups.filter(isGroupMark).slice(0, 32);
            if (groups.length > 0) card.groups = groups;
        }
        // `locked` (Fix to canvas) is read past: the ops mode keeps every shape in place instead (U-03).
        if (saved.rounded === true) card.rounded = 1;
        else if (isRounding(saved.rounded)) card.rounded = saved.rounded;
        // The language its formulas are written in, where it names one apart from its sheet's.
        if (!isLine && typeof saved.language === 'string' && saved.language !== '') card.language = saved.language;
        // An effect names the shape it drives, found once every sheet is read.
        if (saved.effects !== undefined) pendingEffects.push([card, saved.effects]);
        if (card.cell && kind === undefined) undecided.push(card);
        resizeCard(card, finite(saved.rows, DEFAULT_CARD.rows), finite(saved.columns, DEFAULT_CARD.columns));
        regrid(card, pitch);
        cards.push(card);
        // The shapes inside it, placed from its top-left, are read into the same flat list, each naming it.
        if (!isLine && Array.isArray(saved.children) && saved.children.length > 0) {
            const inside = readSavedCards(saved.children, makeId, [...taken, ...cards], renamed, pitch, undecided, pendingEffects, pendingStill, keepId);
            for (const kid of inside) {
                kid.x += card.x;
                kid.y += card.y;
                kid.parent ??= card.id;
            }
            cards.push(...inside);
        }
    }
    const named = (name: unknown): string | undefined => {
        if (typeof name !== 'string') return undefined;
        const own = renamed.get(name) ?? name;
        return cards.find((card) => !card.line && card.name.toUpperCase() === own.toUpperCase())?.id;
    };
    for (const [card, from, to] of lineEnds) {
        const start = named(from);
        const end = named(to);
        card.line = { ...card.line!, ...(start ? { from: start } : {}), ...(end ? { to: end } : {}) };
    }
    // A line that does not join two shapes (one saved before every line had
    // to, or whose shape is gone) is dropped.
    return cards.filter((card) => !card.line || (card.line.from !== undefined && card.line.to !== undefined && card.line.from !== card.line.to));
};

/**
 * Puts a card read with its size counted in squares of `pitch` pixels on
 * today's grid: each edge to the nearest grid line, so cards that joined
 * still join, and at least one square each way.
 */
const regrid = (card: Card, pitch: number): void => {
    if (pitch === SQUARE) return;
    const left = snapToGrid(card.x);
    const top = snapToGrid(card.y);
    const right = snapToGrid(card.x + card.columns * pitch);
    const bottom = snapToGrid(card.y + card.rows * pitch);
    card.x = left;
    card.y = top;
    resizeCard(card, Math.max(1, (bottom - top) / SQUARE), Math.max(1, (right - left) / SQUARE));
};

// ── Sheets ──────────────────────────────────────────────────────────────────

/**
 * A sheet of the workbook: a canvas of its own, shown on its tab. Card names
 * are unique across the workbook, so a reference names a card the same way
 * from any sheet.
 */
/**
 * A sheet: a shape with children, one of the workbook's outermost shape's
 * children, shown one at a time on the canvas. Its rows and columns are its
 * page's, and which way the page stands is which of them is the longer.
 */
export interface Sheet extends Card {
    children: Card[];
}

// ── The page ────────────────────────────────────────────────────────────────

/**
 * Copies of `chosen` (some of `cards`, the cards of one sheet, or shapes
 * copied earlier from any sheet, for Paste), as a drawing program's
 * Duplicate makes them: the same outline, size, style and
 * contents, laid out as the originals are among themselves, moved together
 * to the nearest place on the grid where no copy lies over a shape and all
 * of them stay on `page`. A copy keeps a square's room from every shape
 * when it can, and touches one only when nothing roomier is left. A copy
 * keeps its original's name where no card of `named` (every card of the
 * workbook) has it, as when a cut shape is pasted back; else it is named
 * after its original (`price` → `price1`, `shape3` → `shape4`: the first
 * number free; `qvkox` → `qvkox1`), apart from `named`, `reserved` (the sheets' names) and
 * what `taken` says the language uses.
 * A copied formula is the same text, so it reads what its original read.
 * Where no copy fits clear of every shape, the copies lie over what is
 * there, a square or more off the originals. Null only when the group is too
 * big to move on the page.
 */
export const duplicateCards = (
    cards: readonly Card[],
    chosen: readonly Card[],
    makeId: () => string,
    page: Rect,
    named: readonly Card[] = cards,
    reserved: readonly string[] = [],
    taken: (name: string) => boolean = () => false,
    /**
     * Given, the copies' formulas read each other: a reference to one of
     * the shapes copied, from a formula of one of them written on the sheet
     * named `from` (by its name alone, or through that sheet), names its
     * copy instead, read on `dest`, and an effect that drives one drives
     * its copy (`pointCopiesAtCopies`).
     */
    among?: { readonly rules: NameRules; readonly from: string; readonly dest: Sheet }
): Card[] | null => {
    if (chosen.length === 0) return null;
    const rects = chosen.map(cardRect);
    const left = Math.min(...rects.map((rect) => rect.x));
    const top = Math.min(...rects.map((rect) => rect.y));
    const right = Math.max(...rects.map((rect) => rect.x + rect.width));
    const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
    const others = cards.map(cardRect);
    const fits = (dx: number, dy: number, room: number): boolean =>
        rects.every((rect) => {
            const moved = { ...rect, x: rect.x + dx, y: rect.y + dy };
            const spaced = { x: moved.x - room, y: moved.y - room, width: moved.width + 2 * room, height: moved.height + 2 * room };
            return !others.some((other) => rectsOverlap(spaced, other));
        });
    // Every offset that keeps the group on the page, nearest first; of two
    // as near, the one further down, then further right, as a copy is
    // looked for below or beside what it copies.
    const offsets: [number, number][] = [];
    for (let dx = page.x - left; right + dx <= page.x + page.width; dx += SQUARE) {
        for (let dy = page.y - top; bottom + dy <= page.y + page.height; dy += SQUARE) offsets.push([dx, dy]);
    }
    offsets.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]) || b[1] - a[1] || b[0] - a[0]);
    // With no free place left, the copies lie over what is there, a square
    // off the originals at the least, so they are seen to be copies.
    const place = offsets.find(([dx, dy]) => fits(dx, dy, SQUARE)) ?? offsets.find(([dx, dy]) => fits(dx, dy, 0))
        ?? offsets.find(([dx, dy]) => dx !== 0 || dy !== 0);
    if (!place) return null;
    const [dx, dy] = place;
    const copies: Card[] = [];
    // The copies of a group are a group of their own; a line is copied only
    // when both its shapes are, and joins their copies.
    const groupCopies = new Map<string, string>();
    const copyOf = new Map<string, string>();
    const nameTaken = (name: string, also: readonly string[] = []): boolean => {
        const upper = name.toUpperCase();
        return [...named.filter((other) => !other.line).map((other) => other.name), ...reserved, ...also].some((each) => each.toUpperCase() === upper) || taken(name);
    };
    // Shapes copied together whose names end in a number, two or more of
    // them that need new names, all have the same number added, the least
    // that leaves every new name free: a1, b1 and c0 copied as a2, b2 and
    // c1, as a group of shapes numbered alike stays so.
    const numbered = chosen.filter((card) => !card.line && /[0-9]$/u.test(card.name) && nameTaken(card.name));
    const shift = new Map<string, string>();
    if (numbered.length >= 2) {
        const parts = numbered.map((card) => {
            const digits = /[0-9]+$/u.exec(card.name)![0];
            return { card, stem: card.name.slice(0, card.name.length - digits.length), n: Number(digits) };
        });
        for (let k = 1; k < 100000; k += 1) {
            const names = parts.map(({ stem, n }) => `${stem}${n + k}`);
            if (names.every((name, index) => name.length <= MAX_NAME && !nameTaken(name, names.slice(0, index)))) {
                parts.forEach(({ card }, index) => shift.set(card.id, names[index]!));
                break;
            }
        }
    }
    for (const card of chosen) {
        if (card.line) {
            const copy: Card = { ...card, id: makeId(), x: card.x + dx, y: card.y + dy };
            copyOf.set(card.id, copy.id);
            copies.push(copy);
            continue;
        }
        const stem = card.name.replace(/[0-9]+$/u, '').slice(0, MAX_NAME - 4) || 'shape';
        const refused = [...reserved, ...shift.values()];
        const upper = card.name.toUpperCase();
        // A copy whose original is gone (a cut shape pasted back) keeps its name, where nothing else has it.
        const free = ![...named, ...copies].some((other) => !other.line && other.name.toUpperCase() === upper)
            && !reserved.some((each) => each.toUpperCase() === upper) && !taken(card.name);
        const fresh = (): string => freshCardName([...named, ...copies], stem, refused);
        let name = shift.get(card.id) ?? (free ? card.name : fresh());
        while (taken(name)) {
            refused.push(name);
            name = fresh();
        }
        const copy: Card = { ...card, id: makeId(), name, x: card.x + dx, y: card.y + dy, cell: card.cell && { ...card.cell } };
        copyOf.set(card.id, copy.id);
        if (card.groups) {
            copy.groups = card.groups.map((group) => {
                if (!groupCopies.has(group)) groupCopies.set(group, `${group}c${makeId().replace(/[^A-Za-z0-9]/gu, '')}`.slice(-40));
                return groupCopies.get(group)!;
            });
        }
        copies.push(copy);
    }
    for (const copy of copies) {
        // A copy stays inside its original's shape only when that shape is copied with it: then it is inside the copy.
        if (copy.parent !== undefined) {
            const into = copyOf.get(copy.parent);
            if (into) copy.parent = into;
            else delete copy.parent;
        }
        if (!copy.line) continue;
        const from = copy.line.from && copyOf.get(copy.line.from);
        const to = copy.line.to && copyOf.get(copy.line.to);
        copy.line = { points: copy.line.points, arrows: copy.line.arrows, ...(from ? { from } : {}), ...(to ? { to } : {}) };
    }
    if (among) pointCopiesAtCopies(chosen, copies, copyOf, among.from, among.dest, among.rules);
    return copies.filter((copy) => !copy.line || (copy.line.from !== undefined && copy.line.to !== undefined));
};

/**
 * Points the formulas of `copies`, made of `originals` (`copyOf` maps each
 * original's id to its copy's), at one another, as a spreadsheet's
 * relative references follow a block copied whole: each reference, in any
 * formula of a copy (its contents, Next value, rules, Show when, validation
 * and effects), that names one of the originals, by its name alone as
 * written on the sheet named `from` or through that sheet, is written as
 * that original's copy's name, read on `dest` where the copies stand; and an
 * effect that drives an original drives its copy. A reference to a shape
 * not copied is left as it is written.
 */
export const pointCopiesAtCopies = (
    originals: readonly Card[],
    copies: readonly Card[],
    copyOf: ReadonlyMap<string, string>,
    from: string,
    dest: Sheet,
    rules: NameRules
): void => {
    const byId = new Map(copies.map((copy) => [copy.id, copy]));
    const names = new Map<string, string>();
    for (const original of originals) {
        const copy = byId.get(copyOf.get(original.id) ?? '');
        if (copy && !original.line) names.set(original.name.toUpperCase(), copy.name);
    }
    if (names.size === 0) return;
    rewriteFormulas([{ ...dest, children: copies.filter((copy) => !copy.line) as Card[] }], rules, (written) => {
        const { head, tail } = splitReference(written);
        if (tail === null) return names.get(head.toUpperCase()) ?? null;
        return head.toUpperCase() === from.toUpperCase() ? names.get(tail.toUpperCase()) ?? null : null;
    });
    for (const copy of copies) {
        if (copy.effects?.some((effect) => copyOf.has(effect.target))) {
            copy.effects = copy.effects.map((effect) => ({ ...effect, target: copyOf.get(effect.target) ?? effect.target }));
        }
        if (copy.still?.some((id) => copyOf.has(id))) copy.still = copy.still.map((id) => copyOf.get(id) ?? id);
    }
};

export type Orientation = 'landscape' | 'portrait';
/**
 * A sheet's Canvas is a page in the silver ratio, 1 : √2, the ratio of every
 * A and B paper size, so it prints whole on any of them, standing wide or
 * high: 138 squares by 98 (√2 to within 0.43%), the nearest size that a
 * whole number of blocks of 8 squares fills with one square to spare at
 * every edge (17 by 12 blocks), so its inner trim is a square all round,
 * as every area's is, and its grid has no odd strip.
 */
export const PAGE_LONG = 138;
export const PAGE_SHORT = 98;

/** A sheet's page, in pixels, its top-left at the canvas's. */
export const pageRect = (orientation: Orientation): Rect => {
    const [across, down] = orientation === 'landscape' ? [PAGE_LONG, PAGE_SHORT] : [PAGE_SHORT, PAGE_LONG];
    return { x: 0, y: 0, width: across * SQUARE, height: down * SQUARE };
};

/**
 * Every area's inner trim (内トンボ): the room it leaves at its edge, where
 * nothing it holds stands: 8 pixels (one square) all round, for the page,
 * a shape's value and a shape holding shapes alike, as for the app's
 * header, footer and formula bar (`--inner-trim`). The page is the paper
 * itself, printed whole, this room and all.
 */
export const INNER_TRIM = SQUARE;

/**
 * An area's inner trim (内トンボ, as print marks the live area inside a
 * sheet's edge): `rect` less the room at its edge, inside which whatever
 * the area holds stands. Every area has one: a page and a shape holding
 * shapes keep `INNER_TRIM` all round, on the grid.
 */
export const innerTrim = (rect: Rect): Rect => ({
    x: rect.x + INNER_TRIM,
    y: rect.y + INNER_TRIM,
    width: Math.max(0, rect.width - 2 * INNER_TRIM),
    height: Math.max(0, rect.height - 2 * INNER_TRIM)
});

/**
 * A page's inner trim: what the page has over a whole number of blocks of
 * 8 squares, shared out evenly at its edges, so no odd strip is left at
 * any edge; on a page of 138 by 98 squares, one square all round.
 */
export const pageTrim = (orientation: Orientation): { x: number; y: number } => {
    const page = pageRect(orientation);
    const major = 8 * SQUARE;
    return { x: (page.width % major) / 2, y: (page.height % major) / 2 };
};

/** Where a page's grid lines lie: off the page's edge by its trim, a square apart (the trim less whole squares). */
export const gridOffset = (orientation: Orientation): { x: number; y: number } => {
    const trim = pageTrim(orientation);
    return { x: trim.x % SQUARE, y: trim.y % SQUARE };
};

/** Where a sheet's shapes may stand: its page less its inner trim. */
export const placeRect = (orientation: Orientation): Rect => {
    const page = pageRect(orientation);
    const trim = pageTrim(orientation);
    return { x: trim.x, y: trim.y, width: page.width - 2 * trim.x, height: page.height - 2 * trim.y };
};

/** Whether every one of `cards` stands within the room a page standing as `orientation` leaves for shapes. */
export const cardsFitPage = (cards: readonly Card[], orientation: Orientation): boolean =>
    cards.every((card) => rectHolds(placeRect(orientation), cardRect(card)));

export const isOrientation = (value: unknown): value is Orientation => value === 'landscape' || value === 'portrait';

/** Which way `sheet`'s page stands: higher than wide is portrait, else landscape. */
export const orientationOf = (sheet: Pick<Card, 'rows' | 'columns'>): Orientation => (sheet.rows > sheet.columns ? 'portrait' : 'landscape');

/** Stands `sheet`'s page as `orientation`, its width and height those of a page standing so. */
export const setOrientation = (sheet: Card, orientation: Orientation): void => {
    const page = pageRect(orientation);
    sheet.columns = page.width / SQUARE;
    sheet.rows = page.height / SQUARE;
};

/**
 * Whether `name` can name a sheet: a sheet's name is read in a formula as a
 * shape's is (`Sheet1.price`), so it is shaped as a shape's name is.
 */
export const isSheetName = (name: string): boolean => isCardName(name);

/**
 * Whether `sheet` (or a new sheet, for `null`) may take `name`: no other
 * sheet, and no shape anywhere in the workbook, has it, ignoring case.
 */
export const sheetNameFree = (sheets: readonly Sheet[], sheet: Sheet | null, name: string): boolean => {
    const upper = name.toUpperCase();
    return !sheets.some((other) => other !== sheet && other.name.toUpperCase() === upper)
        && !sheets.some((each) => each.children.some((card) => card.name.toUpperCase() === upper));
};

/** The sheets' names, which no shape may take. */
export const sheetNames = (sheets: readonly Sheet[]): string[] => sheets.map((sheet) => sheet.name);

/**
 * Renames `sheet` to `name` if it can take it, rewriting each reference
 * through it (`Old.price` becomes `New.price`) in every shape's formula.
 */
export const renameSheet = (sheets: readonly Sheet[], sheet: Sheet, name: string, rules: NameRules): boolean => {
    if (!isSheetName(name) || rules.reserved(name) || !sheetNameFree(sheets, sheet, name)) return false;
    const from = sheet.name;
    sheet.name = name;
    rewriteFormulas(sheets, rules, sheetRename(from, name));
    return true;
};

/** How many letters a name drawn at random has. */
const RANDOM_LETTERS = 5;

/**
 * A name drawn at random: five small letters, `a` to `z` (`qvkox`), so it
 * is short and means nothing, saying neither when a sheet or shape was
 * made nor where it stands among the others, which a deleted or moved one
 * would make untrue; one `free` refuses (taken in the workbook, or a word
 * of the language) is drawn again.
 */
export const randomName = (random: () => number, free: (name: string) => boolean): string => {
    for (;;) {
        let name = '';
        for (let k = 0; k < RANDOM_LETTERS; k += 1) name += String.fromCharCode(97 + Math.min(25, Math.floor(random() * 26)));
        if (free(name)) return name;
    }
};

/** The next sheet's name: drawn at random (`randomName`), apart from every sheet and shape and what `refused` refuses (the language's own words). */
export const freshSheetName = (sheets: readonly Sheet[], random: () => number = Math.random, refused: (name: string) => boolean = () => false): string =>
    randomName(random, (name) => sheetNameFree(sheets, null, name) && !refused(name));

/** Every card of the workbook, sheet by sheet. */
export const bookCards = (sheets: readonly Sheet[]): Card[] => sheets.flatMap((sheet) => sheet.children);

/** A new sheet: an empty page, or, for a new workbook (`withShape`), one holding a first card; written in `language` if given. */
export const newSheet = (
    sheets: readonly Sheet[],
    makeId: () => string,
    withShape = false,
    language?: string,
    random: () => number = Math.random,
    refused: (name: string) => boolean = () => false
): Sheet => {
    const name = freshSheetName(sheets, random, refused);
    const children = withShape ? [newCard([], makeId(), bookCards(sheets), [...sheetNames(sheets), name], random, refused)] : [];
    return makeSheet(makeId(), name, 'landscape', children, language);
};

/** A sheet named `name`: a plain shape the size of a page standing as `orientation`, holding `children`. */
export const makeSheet = (id: string, name: string, orientation: Orientation, children: Card[], language?: string): Sheet => {
    const page = pageRect(orientation);
    return {
        id, name, x: 0, y: 0, rows: page.height / SQUARE, columns: page.width / SQUARE,
        corners: DEFAULT_CARD.corners, align: DEFAULT_ALIGN, style: DEFAULT_STYLE, cell: null, children,
        ...(language === undefined ? {} : { language })
    };
};

/** The saved form of the format this file writes. */
export const BOOK_FORMAT = 2;

/**
 * The workbook as the session saves it: one tree of shapes. The workbook
 * is the outermost shape, `book`, and keeps what belongs to all of it; its
 * children are the sheets, in the order they are turned through, each saved
 * as any shape is, with its own children inside it. `shown` names the path
 * to the shape on the canvas.
 */
export interface SavedBook {
    readonly format: typeof BOOK_FORMAT;
    /** The grid's pitch the cards' sizes are counted in, in pixels. */
    readonly grid: number;
    readonly book: {
        /** Its shared code for each language that keeps one with the workbook (Lua, Ajisai), by the language's name. */
        readonly libraries?: Readonly<Record<string, string>>;
        /** Whether each shape's name is shown beside it (Show names); off without it. */
        readonly showNames?: boolean;
        /** Whether the grid is shown under the shapes (Show grid); off without it. */
        readonly showGrid?: boolean;
        /** Whether it opens in the ops mode, where shapes are used and not moved (U-03). */
        readonly using?: boolean;
        readonly children: readonly SavedCard[];
    };
    readonly shown: readonly string[];
}

/** Each shape's path from the workbook, `Sheet1.price`, by its id: how a saved effect or input names it. */
const pathNames = (sheets: readonly Sheet[]): Map<string, string> => {
    const names = new Map<string, string>();
    const walk = (cards: readonly Card[], above: string): void => {
        for (const card of cards) {
            const path = above === '' ? card.name : `${above}.${card.name}`;
            names.set(card.id, path);
            if (card.children) walk(card.children, path);
        }
    };
    walk(sheets, '');
    return names;
};

/** The sheets as saved, each a shape with its children: what a workbook's `book.children` holds. */
export const saveSheets = (sheets: readonly Sheet[], keep?: KeepHeld): SavedCard[] => {
    const names = pathNames(sheets);
    return saveCards(sheets, keep, (id) => names.get(id));
};

export const saveBook = (sheets: readonly Sheet[], active: number, libraries: Readonly<Record<string, string>> = {}, keep?: KeepHeld): SavedBook => {
    const kept = Object.entries(libraries).filter(([, code]) => code.trim() !== '');
    const shown = sheets[active];
    return {
        format: BOOK_FORMAT,
        grid: SQUARE,
        book: {
            ...(kept.length === 0 ? {} : { libraries: Object.fromEntries(kept) }),
            children: saveSheets(sheets, keep)
        },
        shown: shown ? [shown.name] : []
    };
};

/**
 * A saved workbook's shared code, by language. A workbook saved when one
 * language served every sheet kept one `library`: it is that language's,
 * `language`, or else `fallback`'s.
 */
export const savedLibraries = (value: unknown, fallback: string): Record<string, string> => {
    if (value === null || typeof value !== 'object') return {};
    const outer = value as Record<string, unknown>;
    // Today's workbook keeps its shared code on its outermost shape, `book`.
    const saved = outer.book !== null && typeof outer.book === 'object' ? { ...outer, ...(outer.book as Record<string, unknown>) } : outer;
    const libraries: Record<string, string> = {};
    if (saved.libraries !== null && typeof saved.libraries === 'object') {
        for (const [name, code] of Object.entries(saved.libraries as Record<string, unknown>)) {
            if (typeof code === 'string') libraries[name] = code;
        }
    }
    if (typeof saved.library === 'string' && saved.library.trim() !== '') {
        const owner = typeof saved.language === 'string' ? saved.language : fallback;
        libraries[owner] ??= saved.library;
    }
    return libraries;
};

/**
 * A saved workbook read back as untrusted: a sheet keeps a well-formed name
 * no other sheet has, and its cards as `readSavedCards` keeps them, named
 * apart from every card before them. A bare list of cards, as sessions saved
 * before there were sheets, is one sheet. A sheet saved before pages had
 * a way to stand stands wide, or high where only that holds all its cards.
 * A workbook saved before the grid was 8 pixels (with no `grid`) has its
 * cards put on today's grid, each edge to the nearest line.
 * A workbook with no sheet left starts with one, holding one blank card.
 */
/** A saved sheet's way to stand, or, saved without one, the one that holds its cards (wide if both or neither do). */
const standing = (saved: unknown, cards: readonly Card[]): Orientation => {
    if (isOrientation(saved)) return saved;
    // Read by the paper's own edge: a sheet saved before the room at the page's edge may have shapes in it.
    const onPaper = (orientation: Orientation): boolean => cards.every((card) => rectHolds(pageRect(orientation), cardRect(card)));
    return !onPaper('landscape') && onPaper('portrait') ? 'portrait' : 'landscape';
};

/**
 * Gives every sheet a name it can keep: one shaped as a shape's name, that
 * no sheet before it nor any shape has (`My data` becomes `My_data`);
 * otherwise the first free `SheetN`. Each name changed goes in `renamed`.
 */
const mendSheetNames = (sheets: Sheet[], renamed: Map<string, string>): void => {
    sheets.forEach((sheet, index) => {
        // The sheets after this one are not yet named; their shapes are.
        const pool = [...sheets.slice(0, index + 1), ...sheets.slice(index + 1).map((each) => ({ ...each, name: '' }))];
        const written = sheet.name;
        const name = nameFrom(written);
        sheet.name = isSheetName(name) && sheetNameFree(pool, sheet, name) ? name : freshSheetName(pool);
        if (sheet.name !== written) renamed.set(written, sheet.name);
    });
};

/**
 * How many sheets `readSavedBook` finds in `value` as saved, before it
 * makes up a blank one for a workbook with none (R-7): a file that holds
 * none is no workbook, though its outer wrapper is right.
 */
export const savedSheetCount = (value: unknown): number => {
    if (Array.isArray(value)) return 1;
    if (value === null || typeof value !== 'object') return 0;
    const saved = value as Record<string, unknown>;
    const book = saved.book !== null && typeof saved.book === 'object' ? saved.book as Record<string, unknown> : {};
    const items = saved.format === BOOK_FORMAT ? book.children : saved.sheets;
    return Array.isArray(items)
        ? items.filter((item) => item !== null && typeof item === 'object' && typeof (item as Record<string, unknown>).name === 'string').length
        : 0;
};

/**
 * Reads a saved workbook. With `keepId`, a shape gets the id it names for
 * its sheet's and its own name as saved (undo and redo keep the ids of the
 * shapes they leave as they were, so what was worked out for them stands),
 * each id at most once; any other shape gets a new id.
 */
export const readSavedBook = (
    value: unknown,
    makeId: () => string,
    rules?: NameRules,
    keepId?: (sheet: string, name: string) => string | undefined
): { sheets: Sheet[]; active: number } => {
    const sheets: Sheet[] = [];
    const given = new Set<string>();
    const keeping = (sheet: string) => (name: string): string | undefined => {
        const id = keepId?.(sheet, name);
        if (id === undefined || given.has(id)) return undefined;
        given.add(id);
        return id;
    };
    const renamed = new Map<string, string>();
    /** Each sheet's shapes whose saved names were mended, the old name to the new. */
    const shapesMended = new Map<Sheet, Map<string, string>>();
    const undecided: Card[] = [];
    const pendingEffects: [Card, unknown][] = [];
    const pendingStill: [Card, unknown][] = [];
    let active = 0;
    if (Array.isArray(value)) {
        const mended = new Map<string, string>();
        const cards = readSavedCards(value, makeId, [], mended, OLD_SQUARE, undecided, pendingEffects, pendingStill, keeping('Sheet1'));
        const sheet = makeSheet(makeId(), 'Sheet1', standing(undefined, cards), cards);
        sheets.push(sheet);
        if (mended.size > 0) shapesMended.set(sheet, mended);
    } else if (value !== null && typeof value === 'object' && (value as Record<string, unknown>).format === BOOK_FORMAT) {
        // Today's form: the outermost shape's children are the sheets, each a shape holding its own.
        const saved = value as Record<string, unknown>;
        const book = saved.book !== null && typeof saved.book === 'object' ? saved.book as Record<string, unknown> : {};
        const pitch = saved.grid === SQUARE ? SQUARE : OLD_SQUARE;
        for (const item of Array.isArray(book.children) ? book.children as unknown[] : []) {
            if (item === null || typeof item !== 'object') continue;
            const fields = item as Record<string, unknown>;
            const name = fields.name;
            if (typeof name !== 'string') continue;
            const mended = new Map<string, string>();
            const children = readSavedCards(fields.children, makeId, [], mended, pitch, undecided, pendingEffects, pendingStill, keeping(name));
            // The sheet itself is read as any shape is, apart from its name, which the sheets' rule mends below.
            const [shape] = readSavedCards([{ ...fields, name: 'sheet', children: undefined }], makeId, [], new Map(), pitch);
            const orientation = typeof fields.rows === 'number' && typeof fields.columns === 'number' && fields.rows > fields.columns ? 'portrait' : 'landscape';
            const sheet: Sheet = { ...(shape ?? makeSheet('', name, orientation, [])), id: makeId(), name, children };
            setOrientation(sheet, orientation);
            if (typeof fields.language === 'string') sheet.language = fields.language;
            sheets.push(sheet);
            if (mended.size > 0) shapesMended.set(sheet, mended);
        }
        const path = Array.isArray(saved.shown) ? saved.shown : [];
        const at = sheets.findIndex((sheet) => sheet.name === path[0]);
        if (at >= 0) active = at;
    } else if (value !== null && typeof value === 'object') {
        // A workbook saved before every sheet was a shape: `sheets`, each with its `cards`.
        const saved = value as Record<string, unknown>;
        const pitch = saved.grid === SQUARE ? SQUARE : OLD_SQUARE;
        // A workbook saved when one language served every sheet named it once, for all of them.
        const bookLanguage = typeof saved.language === 'string' ? saved.language : undefined;
        for (const item of Array.isArray(saved.sheets) ? saved.sheets as unknown[] : []) {
            if (item === null || typeof item !== 'object') continue;
            const name = (item as Record<string, unknown>).name;
            if (typeof name !== 'string') continue;
            // A shape's name is its sheet's own: only the shapes before it on its sheet take one.
            const mended = new Map<string, string>();
            const cards = readSavedCards((item as Record<string, unknown>).cards, makeId, [], mended, pitch, undecided, pendingEffects, pendingStill, keeping(name));
            const written = (item as Record<string, unknown>).language;
            const language = typeof written === 'string' ? written : bookLanguage;
            const sheet = makeSheet(makeId(), name, standing((item as Record<string, unknown>).orientation, cards), cards, language);
            sheets.push(sheet);
            if (mended.size > 0) shapesMended.set(sheet, mended);
        }
        if (typeof saved.active === 'number' && Number.isInteger(saved.active)) active = saved.active;
    }
    // Each effect finds its shape by the names it was saved under, before any is mended.
    const idOf = (target: string): string | undefined => {
        const dot = target.lastIndexOf('.');
        const sheet = sheets.find((each) => each.name === target.slice(0, dot));
        if (!sheet) return undefined;
        const written = target.slice(dot + 1);
        const name = (shapesMended.get(sheet)?.get(written) ?? written).toUpperCase();
        return sheet.children.find((card) => card.name.toUpperCase() === name)?.id;
    };
    for (const [card, saved] of pendingEffects) {
        const effects = readEffects(saved, idOf);
        if (effects.length > 0) card.effects = effects;
    }
    for (const [card, saved] of pendingStill) {
        const still = [...new Set((saved as unknown[]).filter((name): name is string => typeof name === 'string').map(idOf).filter((id): id is string => id !== undefined))];
        if (still.length > 0) card.still = still;
    }
    mendSheetNames(sheets, renamed);
    if (rules) {
        for (const [from, to] of renamed) rewriteFormulas(sheets, rules, sheetRename(from, to));
        for (const [sheet, mended] of shapesMended) {
            for (const [from, to] of mended) rewriteFormulas(sheets, rules, shapeRename(sheets, sheet, from, to));
        }
        for (const sheet of sheets) {
            const names = new Set(sheet.children.map((card) => card.name.toUpperCase()));
            for (const card of sheet.children) {
                if (undecided.includes(card) && card.cell && rules.isPlainText(card.cell.text, names, scopeOf(card, sheet))) card.cell = { kind: 'text', text: card.cell.text };
            }
        }
    }
    if (sheets.length === 0) sheets.push(newSheet([], makeId, true));
    return { sheets, active: Math.min(Math.max(0, active), sheets.length - 1) };
};

/**
 * Every shape of the workbook as `evaluateShapes` reads it, with the sheet
 * it stands on.
 */
export const engineShapes = (sheets: readonly Sheet[]): EngineShape[] =>
    // A line is no shape: it has no name and no formula.
    sheets.flatMap((sheet) => sheet.children.filter((card) => !card.line).map((card): EngineShape => {
        const shape = {
            id: card.id, name: card.name, sheet: sheet.name, cell: card.cell,
            ...(scopeOf(card, sheet).language === undefined ? {} : { language: scopeOf(card, sheet).language }),
            // A state's random numbers go on from where its last move left them, else from its start seed.
            ...(card.cell?.kind === 'state' ? { seed: card.cell.held !== undefined && card.cell.seed !== undefined ? card.cell.seed : card.seed ?? DEFAULT_SEED } : {})
        };
        // A dropdown's options, and its rules, are formulas of its own, which no shape reads.
        const extras: [string, string][] = [];
        if (card.cell?.kind === 'dropdown' && card.cell.text.trim() !== '') extras.push(['options', card.cell.text]);
        if (card.cell?.kind === 'board' && card.cell.text.trim() !== '') extras.push([PICTURE_EXTRA, card.cell.text]);
        if (card.cell?.kind === 'state' && card.next && card.next.trim() !== '') extras.push([NEXT_EXTRA, card.next]);
        if (card.cell?.kind === 'clock' && card.cell.text.trim() !== '') extras.push([RATE_EXTRA, card.cell.text]);
        if (card.cell?.kind === 'keys' && card.cell.text.trim() !== '') extras.push([ACCEPT_EXTRA, card.cell.text]);
        if (card.cell?.kind === 'serial' && card.cell.text.trim() !== '') extras.push([BAUD_EXTRA, card.cell.text]);
        // A slider's or a knob's range, drawn with it (its value is worked out from the same formula).
        if ((isRangeKind(card.cell?.kind) || card.cell?.kind === 'pad') && card.cell!.text.trim() !== '') extras.push([RANGE_EXTRA, card.cell!.text]);
        (card.rules ?? []).forEach((rule, index) => {
            if (rule.when.trim() !== '') extras.push([ruleExtra(index), rule.when]);
        });
        if (card.check && card.check.when.trim() !== '') extras.push([CHECK_EXTRA, card.check.when]);
        if (card.showWhen && card.showWhen.trim() !== '') extras.push([SHOW_EXTRA, card.showWhen]);
        (card.effects ?? []).forEach((effect, index) => {
            if (effect.when.trim() !== '') extras.push([effectExtra(index), effect.when]);
        });
        return extras.length > 0 ? { ...shape, extras } : shape;
    }));

/**
 * What a dropdown offers, from the result of its options formula: the
 * elements of the List it gave, or why there are none.
 */
export const dropdownOptions = (result: { readonly value?: GuestValue; readonly error?: string } | undefined): { options: readonly GuestValue[] } | { problem: string } => {
    if (!result) return { problem: 'No options yet: write a List of them in the formula bar' };
    if (result.error !== undefined) return { problem: `The options formula has an error: ${result.error}` };
    if (result.value?.t !== 'list') return { problem: 'The options formula must give a List' };
    return { options: result.value.items };
};

// ── What moves a state on ──────────────────────────────────────────────────

/** Whether `card` is an input whose use moves on the states reading it: a person's, or a clock's tick, or a key. */
export const movesStates = (card: Card): boolean => {
    const kind = card.cell?.kind;
    return kind === 'checkbox' || kind === 'dropdown' || kind === 'board' || kind === 'button' || kind === 'clock' || kind === 'keys' || kind === 'serial' || kind === 'pad' || isRangeKind(kind);
};

/** Whether the names `names`, read in a formula on `reader`, refer to `card`, standing on `home`: by its name alone from its own sheet, or through its sheet from any. */
export const namesReach = (names: readonly string[], card: Card, home: Sheet, reader: Sheet): boolean => {
    const name = card.name.toUpperCase();
    return names.some((each) => {
        const dot = each.indexOf('.');
        if (dot < 0) return reader === home && each.toUpperCase() === name;
        return each.slice(0, dot).toUpperCase() === home.name.toUpperCase() && each.slice(dot + 1).toUpperCase() === name;
    });
};

/** Whether the names `names`, read in a formula on `reader`, include TRIGGER, which no shape there is named. */
export const namesTrigger = (names: readonly string[], reader: Sheet): boolean =>
    !reader.children.some((card) => card.name.toUpperCase() === TRIGGER) && names.some((name) => name.toUpperCase() === TRIGGER);

/**
 * The shapes a formula on `reader` that reads `names` reaches, by id: each
 * shape it names, and, through each formula shape among them, every shape
 * that formula reaches in turn, on any sheet. An input, a state or a text
 * stops the way, its value being its own rather than worked out from
 * others'. `namesOf` gives the names a formula on a sheet reads, null where
 * it cannot be read; without it only the shapes named are reached.
 */
export const reachedShapes = (
    names: readonly string[],
    reader: Sheet,
    sheets: readonly Sheet[],
    namesOf?: (text: string, scope: Scope) => readonly string[] | null
): Set<string> => {
    const reached = new Set<string>();
    const walk = (read: readonly string[], on: Sheet): void => {
        for (const home of sheets) {
            for (const card of home.children) {
                if (card.line || reached.has(card.id) || !namesReach(read, card, home, on)) continue;
                reached.add(card.id);
                if (!namesOf || card.cell?.kind !== 'formula') continue;
                const further = namesOf(card.cell.text, scopeOf(card, home));
                if (further) walk(further, home);
            }
        }
    };
    walk(names, reader);
    return reached;
};

/**
 * Whether using `input`, on `inputSheet`, moves on `state`, on `reader`,
 * whose Next value reads `names`: it reads the input, or reads TRIGGER on
 * the input's sheet, and the input is not unticked under its Moves on when
 * used (`still`), which holds for TRIGGER too (R-5), so a state that reads
 * TRIGGER beside a clock it need not follow is no clock's.
 */
export const inputMoves = (state: Card, names: readonly string[], reader: Sheet, input: Card, inputSheet: Sheet): boolean =>
    !(state.still ?? []).includes(input.id) && ((reader === inputSheet && namesTrigger(names, reader)) || namesReach(names, input, inputSheet, reader));

/**
 * What moves on a state on `reader` whose Next value reads `names`: every
 * input on its sheet when it reads TRIGGER (`any`), and the inputs it
 * reads, a clock and a keys shape among them, each named as the state's
 * sheet would write it. When `any` is false and `inputs` is empty, it moves
 * by change instead (`movesByChange`).
 */
export const stateMovers = (names: readonly string[], reader: Sheet, sheets: readonly Sheet[], still: readonly string[] = []): { any: boolean; inputs: string[] } => ({
    any: namesTrigger(names, reader),
    inputs: sheets.flatMap((home) => home.children
        .filter((card) => movesStates(card) && !still.includes(card.id) && namesReach(names, card, home, reader))
        .map((card) => (home === reader ? card.name : `${home.name}.${card.name}`)))
});

/**
 * Whether a state on `reader` whose Next value reads `names` moves by
 * change: it reads no input, nor TRIGGER, so it moves on, once in a use,
 * when a shape it reaches (`reachedShapes`) changes in that use, in the
 * wave after the change. The inputs in `still`, read only for their
 * values, count as none.
 */
export const movesByChange = (names: readonly string[], reader: Sheet, sheets: readonly Sheet[], still: readonly string[] = []): boolean => {
    const { any, inputs } = stateMovers(names, reader, sheets, still);
    return !any && inputs.length === 0;
};

// ── Clocks and keys ─────────────────────────────────────────────────────────

/** How many times a second a clock ticks when its formula is empty. */
export const DEFAULT_RATE = 60;
/** The most times a second a clock ticks: more than a screen shows. */
export const MAX_RATE = 240;

type Result = { readonly value?: GuestValue; readonly error?: string } | undefined;

/** A number's size, as a JavaScript number: an exact one's quotient, a float as it is; null for any other value. */
const sizeOf = (value: GuestValue): number | null => {
    if (value.t === 'num') return Number(value.n) / Number(value.d);
    if (value.t === 'float') return value.v;
    return null;
};

/**
 * How many times a second a clock ticks, from the result of its formula
 * (`DEFAULT_RATE` when it has none): a number above 0 and at most
 * `MAX_RATE`, or why it cannot tick.
 */
export const clockRate = (text: string, result: Result): { rate: number } | { problem: string } => {
    if (text.trim() === '') return { rate: DEFAULT_RATE };
    if (!result) return { problem: 'Its formula is not worked out yet' };
    if (result.error !== undefined) return { problem: `Its formula has an error: ${result.error}` };
    const rate = result.value ? sizeOf(result.value) : null;
    if (rate === null || !Number.isFinite(rate)) return { problem: 'Its formula must give how many times a second it ticks, a number' };
    if (rate <= 0) return { problem: 'It must tick more than 0 times a second' };
    if (rate > MAX_RATE) return { problem: `It can tick at most ${MAX_RATE} times a second` };
    return { rate };
};

/**
 * The ticks a running clock owes now: those due since it started at `rate`
 * a second, `elapsed` milliseconds ago, less the `issued` already given.
 * At most `catchUp` are given at once; the rest are dropped, late, as a
 * game drops frames it cannot draw in time.
 */
export const dueTicks = (elapsed: number, rate: number, issued: number, catchUp = 2): { give: number; drop: number } => {
    const owed = Math.max(0, Math.floor((elapsed * rate) / 1000) - issued);
    return owed > catchUp ? { give: catchUp, drop: owed - catchUp } : { give: owed, drop: 0 };
};

/**
 * The keys a keys shape takes, from the result of its formula
 * (`DEFAULT_KEYS` when it has none): a List of `KeyboardEvent.code`
 * Strings, or why it takes none. Escape is never taken: it always lets go.
 */
export const acceptedKeys = (text: string, result: Result): { keys: readonly string[] } | { problem: string } => {
    if (text.trim() === '') return { keys: DEFAULT_KEYS };
    if (!result) return { problem: 'Its formula is not worked out yet' };
    if (result.error !== undefined) return { problem: `Its formula has an error: ${result.error}` };
    const value = result.value;
    if (value?.t !== 'list' || value.items.some((item) => item.t !== 'str')) return { problem: 'Its formula must give a List of key names (Strings such as "ArrowLeft" or "KeyA")' };
    return { keys: value.items.map((item) => (item as { v: string }).v).filter((code) => code !== 'Escape') };
};

/** How fast a serial port talks when its formula says nothing, in bits a second (Arduino's usual). */
export const DEFAULT_BAUD = 9600;

/**
 * How fast a serial port shape's port talks, from the result of its formula
 * (`DEFAULT_BAUD` when it has none): a whole number of bits a second, or why
 * it cannot say.
 */
export const serialBaud = (text: string, result: Result): { baud: number } | { problem: string } => {
    if (text.trim() === '') return { baud: DEFAULT_BAUD };
    if (!result) return { problem: 'Its formula is not worked out yet' };
    if (result.error !== undefined) return { problem: `Its formula has an error: ${result.error}` };
    const baud = result.value ? sizeOf(result.value) : null;
    if (baud === null || !Number.isInteger(baud) || baud <= 0 || baud > 16_000_000) return { problem: 'Its formula must give how fast the port talks, a whole number of bits a second such as 9600 or 115200' };
    return { baud };
};

/** Saved USB ids read back as untrusted: whole numbers 0 to 65535 alone. */
const readPortIds = (saved: unknown): SerialPortIds | null => {
    if (saved === null || typeof saved !== 'object') return null;
    const id = (value: unknown): number | undefined => (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffff ? value : undefined);
    const vendor = id((saved as Record<string, unknown>).vendor);
    const product = id((saved as Record<string, unknown>).product);
    return vendor === undefined && product === undefined ? null : { ...(vendor !== undefined ? { vendor } : {}), ...(product !== undefined ? { product } : {}) };
};

// ── Boards ──────────────────────────────────────────────────────────────────

/**
 * The colours a board gives the whole numbers 1 to 9, as a falling-block
 * puzzle numbers its pieces: the four hues, mid then deep, then deep grey.
 */
export const BOARD_COLOURS: readonly CardColor[] = [
    'blue-3', 'green-3', 'red-3', 'orange-3', 'blue-4', 'green-4', 'red-4', 'orange-4', 'grey-4'
];
/** A String naming a colour fills its square: a palette name, or a hue alone (its mid density). */
const BOARD_NAMED: Readonly<Record<string, CardColor>> = {
    blue: 'blue-3', green: 'green-3', red: 'red-3', orange: 'orange-3', grey: 'grey-3', gray: 'grey-3', black: 'black', white: 'white',
    // A highlight, as a marker pen's: the attention hue at its light density.
    yellow: 'orange-2'
};

/** The colour `value` names on a board: 1 to 9, or a colour's name; none for anything else. */
export const boardColour = (value: GuestValue | undefined): CardColor | null => {
    if (!value) return null;
    if (value.t === 'num' && value.d === '1' && /^[1-9]$/u.test(value.n)) return BOARD_COLOURS[Number(value.n) - 1]!;
    if (value.t !== 'str') return null;
    const name = value.v.trim().toLowerCase();
    return name in PALETTE ? name : BOARD_NAMED[name] ?? null;
};

/** The colour `value` names where a colour goes: a palette name, a hue, 1 to 9 as a board's, `#rrggbb` or `none`; null for anything else. */
export const colourOf = (value: GuestValue): CardColor | null => {
    if (value.t !== 'str') return boardColour(value);
    const name = value.v.trim().toLowerCase();
    if (name === 'none' || isCardColor(name)) return name;
    return boardColour({ t: 'str', v: name });
};

/** What a colour may be written as, said after one that names none. */
export const COLOUR_NAMES = "use a palette name (blue-1 to blue-4, and the same for green, red, orange and grey), white, black, a hue alone such as 'blue', 1 to 9, #9ecae1 or none";

/**
 * The size in pixels of the text written in one board square `width` by
 * `height` pixels: as large as the height allows (0.72 of it), and no
 * wider than the square (0.9 of its width), each character counted at its
 * likely width, a half-width one at 0.62 of the size and a full-width one
 * (Japanese, CJK) at the whole size; never under 6 pixels. A square stays
 * as it was; a wide, low square (147 by 24) now writes 13 characters at
 * 16 pixels rather than 6.
 */
export const squareTextSize = (width: number, height: number, text: string): number => {
    let ems = 0;
    for (const char of text) ems += isWide(char) ? 1 : 0.62;
    const tall = height * 0.72;
    const wide = ems > 0 ? (width * 0.9) / ems : tall;
    return Math.max(6, Math.round(Math.min(tall, wide)));
};

/** Whether `char` is written full width: CJK, kana, Hangul, full-width forms. */
const isWide = (char: string): boolean => {
    const code = char.codePointAt(0)!;
    return (code >= 0x1100 && code <= 0x115f) || (code >= 0x2e80 && code <= 0xa4cf) || (code >= 0xac00 && code <= 0xd7a3) ||
        (code >= 0xf900 && code <= 0xfaff) || (code >= 0xfe30 && code <= 0xfe4f) || (code >= 0xff00 && code <= 0xff60) ||
        (code >= 0xffe0 && code <= 0xffe6) || (code >= 0x20000 && code <= 0x3fffd);
};

/** One square of a board: its fill, if any, its text, and the text's colour if it is given one. */
export interface BoardSquare {
    readonly fill: CardColor | null;
    readonly text: string;
    readonly color?: CardColor;
    /** What in its Record could not be read, if anything; what could is drawn. */
    readonly problem?: string;
}

export interface BoardGrid {
    readonly rows: number;
    readonly columns: number;
    /** What could not be read, square by square (`Row 2, column 3: …`). */
    readonly problems: readonly string[];
    /** Row by row; a short row is filled out with empty squares. */
    readonly squares: readonly (readonly BoardSquare[])[];
}

const EMPTY_SQUARE: BoardSquare = { fill: null, text: '' };
/** The keys a board square's Record is read by. */
const SQUARE_KEYS = ['fill', 'text', 'color', 'colour'];

/** How a board draws one element of its value. */
export const boardSquare = (value: GuestValue, show: (value: GuestValue) => string): BoardSquare => {
    switch (value.t) {
        case 'nil':
            return EMPTY_SQUARE;
        case 'bool':
            return value.v ? { fill: 'grey-4', text: '' } : EMPTY_SQUARE;
        case 'str': {
            const fill = boardColour(value);
            return fill ? { fill, text: '' } : { fill: null, text: value.v };
        }
        case 'num': {
            if (value.d === '1' && value.n === '0') return EMPTY_SQUARE;
            const fill = boardColour(value);
            return fill ? { fill, text: '' } : { fill: null, text: show(value) };
        }
        case 'record': {
            // A Record (a Lua table with names) gives a square both: its
            // `fill`, its `text`, and the text's `color` (or `colour`), each
            // colour written as a drawing's; a key it does not read, or a
            // colour that names none, is said, and the rest drawn.
            const field = (key: string): GuestValue | undefined =>
                value.entries.find(([name]) => name.t === 'str' && name.v.toLowerCase() === key)?.[1];
            const text = field('text');
            const problems: string[] = [];
            const unknown = value.entries.flatMap(([name]) => (name.t === 'str' && SQUARE_KEYS.includes(name.v.toLowerCase()) ? [] : [name.t === 'str' ? name.v : show(name)]));
            if (unknown.length === value.entries.length) return { fill: null, text: show(value) };
            if (unknown.length > 0) problems.push(`${unknown.join(', ')} ${unknown.length === 1 ? 'is not a key' : 'are not keys'} a square reads; it reads fill, text and color (or colour)`);
            const colour = (key: string, given: GuestValue | undefined): CardColor | null => {
                if (given === undefined || given.t === 'nil') return null;
                const read = colourOf(given);
                if (read === null) problems.push(`${key} is not a colour: ${show(given)}; ${COLOUR_NAMES}`);
                return read === 'none' ? null : read;
            };
            const fill = colour('fill', field('fill'));
            const color = colour(field('color') !== undefined ? 'color' : 'colour', field('color') ?? field('colour'));
            return {
                fill,
                text: !text || text.t === 'nil' ? '' : text.t === 'str' ? text.v : show(text),
                ...(color ? { color } : {}),
                ...(problems.length > 0 ? { problem: problems.join('; ') } : {})
            };
        }
        default:
            return { fill: null, text: show(value) };
    }
};

/**
 * `value` as a board: a List of Lists is its rows, any other List one row;
 * anything else is not a board. 0, FALSE and NIL leave a square empty; 1 to
 * 9 fill it with a colour; a String naming a colour fills it; anything
 * else is written in it.
 */
export const boardGrid = (value: GuestValue, show: (value: GuestValue) => string): BoardGrid | null => {
    if (value.t !== 'list' || value.items.length === 0) return null;
    const rows = value.items.every((item) => item.t === 'list') ? value.items.map((item) => (item.t === 'list' ? item.items : [])) : [value.items];
    const columns = Math.max(...rows.map((row) => row.length));
    if (columns === 0) return null;
    const squares = rows.map((row) => Array.from({ length: columns }, (_, at) => (at < row.length ? boardSquare(row[at]!, show) : EMPTY_SQUARE)));
    const problems = squares.flatMap((row, r) => row.flatMap((square, c) => (square.problem ? [`Row ${r + 1}, column ${c + 1}: ${square.problem}`] : [])));
    return { rows: rows.length, columns, squares, problems };
};

// ── Offering names while a formula is typed ─────────────────────────────────

/**
 * Whether what is written in `card` is a formula (or may become one), so
 * shapes' names and its language's words are offered while it is typed:
 * not a Text shape's characters, nor a checkbox's, a button's or a
 * dropdown's label.
 */
export const takesNames = (card: Card): boolean => {
    const kind = card.cell?.kind;
    return kind !== 'string' && kind !== 'checkbox' && kind !== 'button' && kind !== 'dropdown';
};

