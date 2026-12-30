// The panel's back (src/rikyu-builder/SPECIFICATION.md): what the
// right-click menus on the Sheet offer, laid out as buttons in sections, as
// a drawing program's tool bars lay out its commands. The items are the
// menus' own (workspace.ts gives them), so the back never offers what a
// right-click would not, nor misses what it would. A short side menu of
// commands (New shape, Align shapes, Space evenly, Order) is laid out as a
// button each; any other item with a side menu or a dialog opens it beside
// its button, as the menu does.

import type { CanvasTools } from './workspace';
import { ICONS, strokeIcon } from './icons';
import { showPopupMenu, type MenuEntry } from './popup-menu';
import { englishOf, tr } from './menu-text';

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


const SECTIONS: readonly Section[] = [
    // The sheet's own items first: on a phone the panel lies under the canvas, and these are the first wanted there.
    {
        name: 'Sheet',
        slots: [
            { match: /^Turn .+ over$/u, label: 'Turn sheet over', icon: ICONS.flip },
            { match: /^Show names$/u, label: 'Show names', icon: ICONS.names },
            { match: /^Show grid$/u, label: 'Show grid', icon: ICONS.grid },
            { match: /^(Ops|Dev) mode$/u, label: 'Ops mode', icon: ICONS.ops, ownLabel: true }
        ],
        also: /^(Go to sheet|Menu language)$/u
    },
    {
        name: 'Edit',
        slots: [
            { match: /^Undo$/u, label: 'Undo', icon: ICONS.undo },
            { match: /^Redo$/u, label: 'Redo', icon: ICONS.redo },
            { match: /^Cut$/u, label: 'Cut', icon: ICONS.cut },
            { match: /^Copy$/u, label: 'Copy', icon: ICONS.copy },
            { match: /^Paste$/u, label: 'Paste', icon: ICONS.paste },
            { match: /^Duplicate/u, label: 'Duplicate', icon: ICONS.duplicate },
            { match: /^Delete/u, label: 'Delete', icon: ICONS.trash }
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
            { match: /^New line$/u, label: 'New line', icon: ICONS.drawLine }
        ]
    },
    {
        name: 'Arrange',
        slots: [
            { match: /^Left edges$/u, label: 'Left edges', icon: ICONS.alignLeft },
            { match: /^Centres$/u, label: 'Centres', icon: ICONS.alignCentre },
            { match: /^Right edges$/u, label: 'Right edges', icon: ICONS.alignRight },
            { match: /^Top edges$/u, label: 'Top edges', icon: ICONS.alignTop },
            { match: /^Middles$/u, label: 'Middles', icon: ICONS.alignMiddle },
            { match: /^Bottom edges$/u, label: 'Bottom edges', icon: ICONS.alignBottom },
            { match: /^Across$/u, label: 'Space across', icon: ICONS.across },
            { match: /^Down$/u, label: 'Space down', icon: ICONS.down },
            { match: /^Bring to front$/u, label: 'Bring to front', icon: ICONS.front },
            { match: /^Bring forward$/u, label: 'Bring forward', icon: ICONS.forward },
            { match: /^Send backward$/u, label: 'Send backward', icon: ICONS.backward },
            { match: /^Send to back$/u, label: 'Send to back', icon: ICONS.back }
        ],
        also: /^(Group|Ungroup|Join shapes|Put into .+|Take out.*|Turn)$/u
    },
    {
        name: 'Style',
        slots: [
            { match: /^Fill$/u, label: 'Fill', icon: ICONS.fill },
            { match: /^Line colour$/u, label: 'Line colour', icon: ICONS.line },
            { match: /^Line width$/u, label: 'Line width', icon: ICONS.lineWidth },
            { match: /^Line style$/u, label: 'Line style', icon: ICONS.lineStyle },
            { match: /^Text colour$/u, label: 'Text colour', icon: ICONS.textColor },
            { match: /^Text size$/u, label: 'Text size', icon: ICONS.textSize },
            { match: /^Font$/u, label: 'Font', icon: ICONS.font },
            { match: /^Text position$/u, label: 'Text position', icon: ICONS.textPosition },
            { match: /^Outline$/u, label: 'Outline', icon: ICONS.outline },
            { match: /^Corners$/u, label: 'Corners', icon: ICONS.corners }
        ],
        also: /^(Decimal places|Digit grouping|Background image|Arrowheads)$/u
    },
    // Whatever else the shape menu offers (what the shape is, its rules, its back) falls here.
    { name: 'Shape', slots: [{ match: /^Kind$/u, label: 'Kind', icon: ICONS.kind }] }
];
const OTHERS = 'Shape';

/** An item's label without the tick that marks it on. */
const bare = (label: string): string => label.replace(/ ✓$/u, '');
/** An item's label as the slots match it: bare, in English whatever the menus' language. */
const matched = (label: string): string => englishOf(bare(label));

/** The items, each short side menu of commands laid out item by item. */
export const spreadItems = (entries: readonly MenuEntry[]): Item[] => entries.flatMap((entry): Item[] => {
    if (entry === 'separator') return [];
    const { side } = entry;
    if (SPREAD.test(matched(entry.label)) && Array.isArray(side)) {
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
export const laySections = (tools: CanvasTools): LaidSection[] => {
    const items = [...spreadItems(tools.canvas), ...spreadItems(tools.chosen ?? [])];
    const used = new Set<Item>();
    const keepSlots = tools.state === 'dev';
    const homeOf = (item: Item): string => {
        const label = matched(item.label);
        return SECTIONS.find((section) => section.slots.some((slot) => slot.match.test(label)) || section.also?.test(label))?.name ?? OTHERS;
    };
    const laid = SECTIONS.map((section): LaidSection => {
        const buttons: { label: string; item: Item | null; icon?: string }[] = [];
        for (const slot of section.slots) {
            const item = items.find((each) => !used.has(each) && slot.match.test(matched(each.label)));
            if (item) used.add(item);
            if (item || keepSlots) buttons.push({ label: item && slot.ownLabel ? bare(item.label) : tr(slot.label), item: item ?? null, ...(slot.icon ? { icon: slot.icon } : {}) });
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


/** Lays out `tools` in `board`, a button for each item; keeps the keyboard on the button it was on. */
export const paintTools = (board: HTMLElement, tools: CanvasTools): void => {
    const focused = document.activeElement instanceof HTMLElement && board.contains(document.activeElement) ? document.activeElement.dataset.label : undefined;
    const sections = laySections(tools).map((section) => {
        const part = document.createElement('section');
        part.className = 'tool-section';
        part.setAttribute('aria-label', tr(section.name));
        const heading = document.createElement('h3');
        heading.className = 'tool-heading';
        heading.textContent = tr(section.name);
        const grid = document.createElement('div');
        grid.className = 'tool-grid';
        for (const { label, item, icon } of section.items) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'tool-tile';
            button.dataset.label = label;
            // The menu's own words in the tip: the full label (Delete 2 shapes), what it does, its keys.
            const full = item ? bare(item.label) : label;
            button.title = item?.title ? `${full}: ${item.title}` : full + (item?.shortcut ? ` (${item.shortcut})` : '');
            button.disabled = item === null || item.disabled === true;
            if (item && / ✓$/u.test(item.label)) button.setAttribute('aria-pressed', 'true');
            const mark = document.createElement('span');
            mark.className = 'tool-icon';
            mark.setAttribute('aria-hidden', 'true');
            if (item?.icon) mark.append(item.icon.cloneNode(true));
            else if (icon) mark.append(strokeIcon(icon, 20, 1.5));
            const text = document.createElement('span');
            text.className = 'tool-label';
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
    if (tools.state === 'dev' && tools.chosen === null) {
        const hint = document.createElement('p');
        hint.className = 'tool-hint';
        hint.textContent = tr('Choose a shape on the Sheet to style and arrange it here.');
        sections.splice(1, 0, hint);
    }
    board.replaceChildren(...sections);
    if (focused !== undefined) board.querySelector<HTMLElement>(`[data-label="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
};
