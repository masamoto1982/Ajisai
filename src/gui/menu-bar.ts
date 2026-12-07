// The Sheet's pop-up menus (spec/gui-semantics.md, Sheet): a list of
// commands opened from a sheet's tab or by a right-click on the canvas. It
// closes on a command, a click elsewhere or Escape, and the arrow keys walk
// its items.

export type MenuEntry =
    | {
          readonly label: string;
          readonly run: () => void;
          readonly shortcut?: string;
          readonly title?: string;
      }
    | 'separator';

/** The items of a menu's list, each closing the list before it runs. */
const fillList = (list: HTMLElement, entries: readonly MenuEntry[], close: () => void): void => {
    for (const entry of entries) {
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
        if (entry.title) item.title = entry.title;
        const label = document.createElement('span');
        label.textContent = entry.label;
        item.append(label);
        if (entry.shortcut) {
            const keys = document.createElement('span');
            keys.className = 'menu-bar-shortcut';
            keys.textContent = entry.shortcut;
            item.append(keys);
        }
        item.addEventListener('click', () => {
            close();
            entry.run();
        });
        list.append(item);
    }
};

/**
 * A menu opened from `anchor` on its own, as a sheet's tab opens one, or at
 * a point, as a right-click opens one: above when there is no room below. It
 * closes on a command, a click elsewhere or Escape, and focus goes back to
 * the anchor.
 */
export const showPopupMenu = (
    anchor: HTMLElement | { readonly x: number; readonly y: number },
    label: string,
    entries: readonly MenuEntry[]
): void => {
    const list = document.createElement('div');
    list.className = 'menu-bar-list';
    list.setAttribute('role', 'menu');
    list.setAttribute('aria-label', label);
    const close = (): void => {
        list.remove();
        document.removeEventListener('pointerdown', onOutside, true);
        window.removeEventListener('resize', close);
    };
    const onOutside = (event: PointerEvent): void => {
        if (!list.contains(event.target as Node)) close();
    };
    fillList(list, entries, close);
    list.addEventListener('keydown', (event) => {
        const items = Array.from(list.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
        } else if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            close();
            if (anchor instanceof HTMLElement) anchor.focus();
        }
    });
    document.body.append(list);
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
    list.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
};
