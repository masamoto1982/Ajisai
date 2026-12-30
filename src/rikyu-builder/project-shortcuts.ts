// The project list's back (src/rikyu-builder/SPECIFICATION.md): what the
// right-click menus on the Sheet offer, laid out as buttons in sections, as
// a drawing program's tool bars lay out its commands. The items are the
// menus' own (card-canvas.ts gives them), so the back never offers what a
// right-click would not, nor misses what it would. A short side menu of
// commands (New shape, Align shapes, Space evenly, Order) is laid out as a
// button each; any other item with a side menu or a panel opens it beside
// its button, as the menu does.

import type { CanvasShortcuts } from './card-canvas';
import { showPopupMenu, type MenuEntry } from './menu-bar';

type Item = Exclude<MenuEntry, 'separator'>;

/** A button a section always shows in the dev mode, greyed while nothing chosen offers it, so the buttons keep their places. */
interface Slot {
    readonly match: RegExp;
    readonly label: string;
    readonly icon?: string;
    /** Shows the item's own label (Ops mode, Dev mode) rather than the slot's. */
    readonly ownLabel?: boolean;
}

interface Section {
    readonly name: string;
    readonly slots: readonly Slot[];
    /** Further items that belong here, after the slots. */
    readonly also?: RegExp;
}

/** The side menus laid out as a button for each of their items. */
const SPREAD = /^(New shape|Align shapes|Space evenly|Order)$/u;

const PATHS = {
    undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
    redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
    cut: 'M6 6l12 12M18 6L6 18M8.5 18.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM20.5 18.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
    copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
    paste: 'M8 4h8v3H8zM6 5H5v16h14V5h-1M9 12h6M9 16h6',
    duplicate: 'M8 8h12v12H8zM4 4h12v2M4 4v12h2M14 11v6M11 14h6',
    trash: 'M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
    line: 'M4 20c3-8 6-2 9-9s5-5 7-7',
    alignLeft: 'M4 3v18M8 6h10v4H8zM8 14h6v4H8z',
    alignCentre: 'M12 3v18M6 6h12v4H6zM8 14h8v4H8z',
    alignRight: 'M20 3v18M6 6h10v4H6zM10 14h6v4h-6z',
    alignTop: 'M3 4h18M6 8h4v10H6zM14 8h4v6h-4z',
    alignMiddle: 'M3 12h18M6 6h4v12H6zM14 8h4v8h-4z',
    alignBottom: 'M3 20h18M6 6h4v10H6zM14 10h4v6h-4z',
    across: 'M3 4v16M21 4v16M8 8h3v8H8zM13 8h3v8h-3z',
    down: 'M4 3h16M4 21h16M8 8h8v3H8zM8 13h8v3H8z',
    front: 'M4 4h11v11H4zM9 9h11v11H9z',
    forward: 'M4 4h11v11H4zM9 9h11v11H9zM12 15l2.5-2.5L17 15',
    backward: 'M9 9h11v11H9zM4 4h11v11H4zM7 7l2.5 2.5L12 7',
    back: 'M9 9h11v11H9zM4 4h11v11H4z',
    fill: 'M5 11l6-6 7 7-6 6zM19 13c1 1.5 1.5 2.3 1.5 3a1.5 1.5 0 0 1-3 0c0-.7.5-1.5 1.5-3z',
    lineColour: 'M4 17L17 4l3 3L7 20H4z',
    lineWidth: 'M4 5h16M4 10h16M4 16h16',
    lineStyle: 'M4 6h16M4 12h4M11 12h4M18 12h2M4 18h1M8 18h1M12 18h1M16 18h1',
    textColour: 'M6 18L12 4l6 14M8.5 13h7',
    textSize: 'M3 19l5-12 5 12M4.7 15h6.6M14 19l3.5-8 3.5 8M15.2 16.5h4.6',
    font: 'M5 20h5M7.5 20V4H4v2M7.5 4H11v2M14 20h6M17 20v-9h-3M17 11h3',
    textPosition: 'M4 4h16v16H4zM9 12h6',
    outline: 'M12 3l8 6-3 11H7L4 9z',
    corners: 'M4 20V10a6 6 0 0 1 6-6h10',
    kind: 'M4 5h16v14H4zM8 10l2 2 4-4',
    flip: 'M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4',
    names: 'M4 8h8M4 12h12M4 16h6',
    grid: 'M4 4h16v16H4zM4 12h16M12 4v16',
    ops: 'M8 5v14l11-7z'
} as const;

const SECTIONS: readonly Section[] = [
    {
        name: 'Edit',
        slots: [
            { match: /^Undo$/u, label: 'Undo', icon: PATHS.undo },
            { match: /^Redo$/u, label: 'Redo', icon: PATHS.redo },
            { match: /^Cut$/u, label: 'Cut', icon: PATHS.cut },
            { match: /^Copy$/u, label: 'Copy', icon: PATHS.copy },
            { match: /^Paste$/u, label: 'Paste', icon: PATHS.paste },
            { match: /^Duplicate/u, label: 'Duplicate', icon: PATHS.duplicate },
            { match: /^Delete/u, label: 'Delete', icon: PATHS.trash }
        ],
        also: /^(Clear contents|Copy exact value)$/u
    },
    {
        name: 'Make',
        slots: [
            // New shape's outlines, named as the menu names them.
            { match: /^1 corner$/u, label: '1 corner' },
            { match: /^3 corners$/u, label: '3 corners' },
            { match: /^4 corners$/u, label: '4 corners' },
            { match: /^New line$/u, label: 'New line', icon: PATHS.line }
        ]
    },
    {
        name: 'Arrange',
        slots: [
            { match: /^Left edges$/u, label: 'Left edges', icon: PATHS.alignLeft },
            { match: /^Centres$/u, label: 'Centres', icon: PATHS.alignCentre },
            { match: /^Right edges$/u, label: 'Right edges', icon: PATHS.alignRight },
            { match: /^Top edges$/u, label: 'Top edges', icon: PATHS.alignTop },
            { match: /^Middles$/u, label: 'Middles', icon: PATHS.alignMiddle },
            { match: /^Bottom edges$/u, label: 'Bottom edges', icon: PATHS.alignBottom },
            { match: /^Across$/u, label: 'Space across', icon: PATHS.across },
            { match: /^Down$/u, label: 'Space down', icon: PATHS.down },
            { match: /^Bring to front$/u, label: 'Bring to front', icon: PATHS.front },
            { match: /^Bring forward$/u, label: 'Bring forward', icon: PATHS.forward },
            { match: /^Send backward$/u, label: 'Send backward', icon: PATHS.backward },
            { match: /^Send to back$/u, label: 'Send to back', icon: PATHS.back }
        ],
        also: /^(Group|Ungroup|Join shapes|Put into .+|Take out.*|Turn)$/u
    },
    {
        name: 'Style',
        slots: [
            { match: /^Fill$/u, label: 'Fill', icon: PATHS.fill },
            { match: /^Line colour$/u, label: 'Line colour', icon: PATHS.lineColour },
            { match: /^Line width$/u, label: 'Line width', icon: PATHS.lineWidth },
            { match: /^Line style$/u, label: 'Line style', icon: PATHS.lineStyle },
            { match: /^Text colour$/u, label: 'Text colour', icon: PATHS.textColour },
            { match: /^Text size$/u, label: 'Text size', icon: PATHS.textSize },
            { match: /^Font$/u, label: 'Font', icon: PATHS.font },
            { match: /^Text position$/u, label: 'Text position', icon: PATHS.textPosition },
            { match: /^Outline$/u, label: 'Outline', icon: PATHS.outline },
            { match: /^Corners$/u, label: 'Corners', icon: PATHS.corners }
        ],
        also: /^(Decimal places|Digit grouping|Background image|Arrowheads)$/u
    },
    // Whatever else the shape menu offers (what the shape is, its rules, its back) falls here.
    { name: 'Shape', slots: [{ match: /^Kind$/u, label: 'Kind', icon: PATHS.kind }] },
    {
        name: 'Sheet',
        slots: [
            { match: /^Turn .+ over$/u, label: 'Turn sheet over', icon: PATHS.flip },
            { match: /^Show names$/u, label: 'Show names', icon: PATHS.names },
            { match: /^Show grid$/u, label: 'Show grid', icon: PATHS.grid },
            { match: /^(Ops|Dev) mode$/u, label: 'Ops mode', icon: PATHS.ops, ownLabel: true }
        ],
        also: /^Go to sheet$/u
    }
];
const OTHERS = 'Shape';

/** An item's label without the tick that marks it on. */
const bare = (label: string): string => label.replace(/ ✓$/u, '');

/** The items, each short side menu of commands laid out item by item. */
export const spreadItems = (entries: readonly MenuEntry[]): Item[] => entries.flatMap((entry): Item[] => {
    if (entry === 'separator') return [];
    const { side } = entry;
    if (SPREAD.test(entry.label) && Array.isArray(side)) {
        return (side as readonly MenuEntry[]).filter((each): each is Item => each !== 'separator').map((each) => (entry.disabled ? { ...each, disabled: true } : each));
    }
    return [entry];
});

export interface LaidSection {
    readonly name: string;
    /** Each button's item; null for a slot nothing offers now, shown greyed. */
    readonly items: readonly { readonly label: string; readonly item: Item | null; readonly icon?: string }[];
}

/**
 * The sections and their buttons for what the menus offer: in the dev mode
 * every slot keeps its place, greyed when nothing offers it; in the ops
 * mode, or on a sheet's back, only what is offered.
 */
export const laySections = (shortcuts: CanvasShortcuts): LaidSection[] => {
    const items = [...spreadItems(shortcuts.canvas), ...spreadItems(shortcuts.chosen ?? [])];
    const used = new Set<Item>();
    const keepSlots = shortcuts.state === 'dev';
    const homeOf = (item: Item): string => {
        const label = bare(item.label);
        return SECTIONS.find((section) => section.slots.some((slot) => slot.match.test(label)) || section.also?.test(label))?.name ?? OTHERS;
    };
    const laid = SECTIONS.map((section): LaidSection => {
        const buttons: { label: string; item: Item | null; icon?: string }[] = [];
        for (const slot of section.slots) {
            const item = items.find((each) => !used.has(each) && slot.match.test(bare(each.label)));
            if (item) used.add(item);
            if (item || keepSlots) buttons.push({ label: item && slot.ownLabel ? bare(item.label) : slot.label, item: item ?? null, ...(slot.icon ? { icon: slot.icon } : {}) });
        }
        for (const item of items) {
            if (used.has(item) || homeOf(item) !== section.name) continue;
            used.add(item);
            buttons.push({ label: bare(item.label), item });
        }
        return { name: section.name, items: buttons };
    });
    return laid.filter((section) => section.items.length > 0);
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const pathIcon = (d: string): SVGSVGElement => {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
};

/** Lays out `shortcuts` in `board`, a button for each item; keeps the keyboard on the button it was on. */
export const paintShortcuts = (board: HTMLElement, shortcuts: CanvasShortcuts): void => {
    const focused = document.activeElement instanceof HTMLElement && board.contains(document.activeElement) ? document.activeElement.dataset.label : undefined;
    const sections = laySections(shortcuts).map((section) => {
        const part = document.createElement('section');
        part.className = 'shortcut-section';
        part.setAttribute('aria-label', section.name);
        const heading = document.createElement('h3');
        heading.className = 'shortcut-heading';
        heading.textContent = section.name;
        const grid = document.createElement('div');
        grid.className = 'shortcut-grid';
        for (const { label, item, icon } of section.items) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'shortcut-tile';
            button.dataset.label = label;
            // The menu's own words in the tip: the full label (Delete 2 shapes), what it does, its keys.
            const full = item ? bare(item.label) : label;
            button.title = item?.title ? `${full}: ${item.title}` : full + (item?.shortcut ? ` (${item.shortcut})` : '');
            button.disabled = item === null || item.disabled === true;
            if (item && / ✓$/u.test(item.label)) button.setAttribute('aria-pressed', 'true');
            const mark = document.createElement('span');
            mark.className = 'shortcut-icon';
            mark.setAttribute('aria-hidden', 'true');
            if (item?.icon) mark.append(item.icon.cloneNode(true));
            else if (icon) mark.append(pathIcon(icon));
            const text = document.createElement('span');
            text.className = 'shortcut-label';
            text.textContent = label;
            button.append(mark, text);
            if (item?.side) {
                button.setAttribute('aria-haspopup', 'true');
                const { side } = item;
                button.addEventListener('click', () => {
                    if (typeof side === 'function') showPopupMenu(button, label, [item], undefined, true);
                    else showPopupMenu(button, label, side);
                });
            } else if (item?.run) {
                const { run } = item;
                button.addEventListener('click', () => run());
            }
            grid.append(button);
        }
        part.append(heading, grid);
        return part;
    });
    if (shortcuts.state === 'dev' && shortcuts.chosen === null) {
        const hint = document.createElement('p');
        hint.className = 'shortcut-hint';
        hint.textContent = 'Choose a shape on the Sheet to style and arrange it here.';
        sections.splice(1, 0, hint);
    }
    board.replaceChildren(...sections);
    if (focused !== undefined) board.querySelector<HTMLElement>(`[data-label="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
};
