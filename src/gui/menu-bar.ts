// The Sheet's pop-up menus (spec/gui-semantics.md, Sheet): a list of
// commands opened from a sheet's tab or by a right-click on the canvas. It
// closes on a command, a click elsewhere or Escape, and the arrow keys walk
// its items. An item may open a side menu, or a panel of choices, beside it,
// as a drawing program's right-click menu opens its submenus.

/** What an item opens beside it: a list of further items, or a panel its owner builds. */
export type SideMenu = readonly MenuEntry[] | ((close: () => void) => HTMLElement);

export type MenuEntry =
    | {
          readonly label: string;
          readonly run?: () => void;
          readonly side?: SideMenu;
          readonly shortcut?: string;
          readonly title?: string;
          /** Drawn before the label: the item's icon. */
          readonly icon?: Node;
          /** Drawn after the label: what the item now holds, such as a colour. */
          readonly detail?: Node;
          readonly disabled?: boolean;
      }
    | 'separator';

/** An open menu and the side menus opened from it, closed together. */
interface MenuLevel {
    readonly list: HTMLElement;
    side: { readonly item: HTMLElement; readonly level: MenuLevel | null; readonly element: HTMLElement } | null;
}

const ROOT_LABEL = 'Menu';

/**
 * Places `element` beside `item`: to its right, else to its left, else over
 * it, as low as the window lets the whole of it show.
 */
const placeBeside = (element: HTMLElement, item: HTMLElement): void => {
    const box = item.getBoundingClientRect();
    const width = element.offsetWidth;
    const height = element.offsetHeight;
    const left = box.right + 2 + width <= window.innerWidth - 4 ? box.right + 2
        : box.left - 2 - width >= 4 ? box.left - 2 - width
            : Math.max(4, window.innerWidth - width - 4);
    const top = Math.max(4, Math.min(box.top - 6, window.innerHeight - height - 4));
    element.style.left = `${left}px`;
    element.style.top = `${top}px`;
};

/** Walks a list's items with the arrow keys, Escape (and in a side menu ArrowLeft) going back. */
const walkKeys = (list: HTMLElement, back: () => void, leftGoesBack: boolean): void => {
    list.addEventListener('keydown', (event) => {
        const items = Array.from(list.querySelectorAll<HTMLButtonElement>(':scope > [role="menuitem"]:not(:disabled)'));
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            event.stopPropagation();
            items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
        } else if (event.key === 'Escape' || (leftGoesBack && event.key === 'ArrowLeft')) {
            event.preventDefault();
            event.stopPropagation();
            back();
        }
    });
};

/**
 * A menu opened from `anchor` on its own, as a sheet's tab opens one, or at
 * a point, as a right-click opens one: above when there is no room below. It
 * closes on a command, a click elsewhere or Escape, and focus goes back to
 * the anchor. An item with a side menu opens it beside itself when pointed
 * at, clicked or entered with the right arrow key.
 */
export const showPopupMenu = (
    anchor: HTMLElement | { readonly x: number; readonly y: number },
    label: string,
    entries: readonly MenuEntry[]
): void => {
    const opened: HTMLElement[] = [];
    const close = (): void => {
        for (const element of opened) element.remove();
        opened.length = 0;
        document.removeEventListener('pointerdown', onOutside, true);
        window.removeEventListener('resize', close);
    };
    const onOutside = (event: PointerEvent): void => {
        if (!opened.some((element) => element.contains(event.target as Node))) close();
    };

    const closeSide = (level: MenuLevel): void => {
        if (!level.side) return;
        if (level.side.level) closeSide(level.side.level);
        level.side.element.remove();
        opened.splice(opened.indexOf(level.side.element), 1);
        level.side.item.setAttribute('aria-expanded', 'false');
        level.side = null;
    };

    const openSide = (level: MenuLevel, item: HTMLElement, side: SideMenu, name: string, focus: boolean): void => {
        if (level.side?.item === item) {
            if (focus) level.side.element.querySelector<HTMLElement>('[aria-pressed="true"], button:not(:disabled), input')?.focus();
            return;
        }
        closeSide(level);
        let element: HTMLElement;
        let child: MenuLevel | null = null;
        if (typeof side === 'function') {
            element = side(close);
            element.addEventListener('keydown', (event) => {
                if (event.key === 'Escape' || (event.key === 'ArrowLeft' && !(event.target instanceof HTMLInputElement))) {
                    event.preventDefault();
                    event.stopPropagation();
                    closeSide(level);
                    item.focus();
                }
            });
        } else {
            child = buildList(side, name, () => {
                closeSide(level);
                item.focus();
            });
            element = child.list;
        }
        element.classList.add('is-side');
        document.body.append(element);
        opened.push(element);
        placeBeside(element, item);
        item.setAttribute('aria-expanded', 'true');
        level.side = { item, level: child, element };
        if (focus) element.querySelector<HTMLElement>('[aria-pressed="true"], button:not(:disabled), input')?.focus();
    };

    /** A list of `entries`, as a menu level of its own. */
    const buildList = (items: readonly MenuEntry[], name: string, back: () => void, isSide = true): MenuLevel => {
        const list = document.createElement('div');
        list.className = 'menu-bar-list';
        list.setAttribute('role', 'menu');
        list.setAttribute('aria-label', name);
        const level: MenuLevel = { list, side: null };
        // Where some items have an icon, the rest keep its room, so the labels line up.
        const iconRoom = items.some((entry) => entry !== 'separator' && entry.icon !== undefined);
        for (const entry of items) {
            if (entry === 'separator') {
                const line = document.createElement('div');
                line.className = 'menu-bar-separator';
                line.setAttribute('role', 'separator');
                list.append(line);
                continue;
            }
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'menu-bar-item';
            item.setAttribute('role', 'menuitem');
            item.disabled = entry.disabled === true;
            if (entry.title) item.title = entry.title;
            if (entry.icon || iconRoom) {
                const icon = document.createElement('span');
                icon.className = 'menu-bar-icon';
                icon.setAttribute('aria-hidden', 'true');
                if (entry.icon) icon.append(entry.icon);
                item.append(icon);
            }
            const text = document.createElement('span');
            text.className = 'menu-bar-label';
            text.textContent = entry.label;
            item.append(text);
            if (entry.detail) {
                const detail = document.createElement('span');
                detail.className = 'menu-bar-detail';
                detail.setAttribute('aria-hidden', 'true');
                detail.append(entry.detail);
                item.append(detail);
            }
            if (entry.shortcut) {
                const keys = document.createElement('span');
                keys.className = 'menu-bar-shortcut';
                keys.textContent = entry.shortcut;
                item.append(keys);
            }
            const { side } = entry;
            if (side) {
                item.setAttribute('aria-haspopup', 'true');
                item.setAttribute('aria-expanded', 'false');
                const arrow = document.createElement('span');
                arrow.className = 'menu-bar-arrow';
                arrow.setAttribute('aria-hidden', 'true');
                arrow.textContent = '›';
                item.append(arrow);
                item.addEventListener('click', () => openSide(level, item, side, entry.label, true));
                item.addEventListener('pointerenter', (event) => {
                    if (event.pointerType === 'mouse' && !item.disabled) openSide(level, item, side, entry.label, false);
                });
                item.addEventListener('keydown', (event) => {
                    if (event.key === 'ArrowRight' || event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        event.stopPropagation();
                        openSide(level, item, side, entry.label, true);
                    }
                });
            } else {
                // Pointing at a plain item closes a side menu left open by another.
                item.addEventListener('pointerenter', (event) => {
                    if (event.pointerType === 'mouse') closeSide(level);
                });
                item.addEventListener('click', () => {
                    close();
                    entry.run?.();
                });
            }
            list.append(item);
        }
        walkKeys(list, back, isSide);
        return level;
    };

    const root = buildList(entries, label || ROOT_LABEL, () => {
        close();
        if (anchor instanceof HTMLElement) anchor.focus();
    }, false);
    const { list } = root;
    document.body.append(list);
    opened.push(list);
    const box = anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : { left: anchor.x, top: anchor.y, bottom: anchor.y };
    // Below, else above, else as low as the window lets the whole list show.
    const height = list.offsetHeight;
    const top = box.bottom + 2 + height <= window.innerHeight ? box.bottom + 2
        : box.top - 2 - height >= 4 ? box.top - 2 - height
            : Math.max(4, window.innerHeight - height - 4);
    list.style.top = `${top}px`;
    list.style.left = `${Math.max(4, Math.min(box.left, window.innerWidth - list.offsetWidth - 4))}px`;
    document.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('resize', close);
    list.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
};
