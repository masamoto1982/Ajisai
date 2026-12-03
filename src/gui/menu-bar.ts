// The Sheet's menu bar (spec/gui-semantics.md, Sheet): a row of menus under
// the title, each a list of commands, laid out as a spreadsheet lays out its
// own. A menu opens on a click and closes on a command, a click elsewhere or
// Escape; while one is open, pointing at another opens that one instead, and
// the arrow keys walk the items and the menus.

export type MenuEntry =
    | { readonly label: string; readonly run: () => void; readonly shortcut?: string; readonly title?: string }
    | 'separator';

export interface Menu {
    readonly label: string;
    readonly entries: readonly MenuEntry[];
}

export const createMenuBar = (root: HTMLElement, menus: readonly Menu[]): void => {
    root.replaceChildren();
    root.setAttribute('role', 'menubar');
    const triggers: HTMLButtonElement[] = [];
    const lists: HTMLElement[] = [];
    let open = -1;

    const itemsOf = (index: number): HTMLButtonElement[] =>
        Array.from(lists[index]?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);

    const close = (): void => {
        if (open < 0) return;
        lists[open]!.hidden = true;
        triggers[open]!.setAttribute('aria-expanded', 'false');
        open = -1;
        document.removeEventListener('pointerdown', onOutside, true);
    };

    const show = (index: number, focusItem: boolean): void => {
        if (open === index) return;
        close();
        open = index;
        const trigger = triggers[index]!;
        const list = lists[index]!;
        // The list is placed under its menu by the page, so a menu bar that
        // scrolls sideways on a narrow screen does not cut it off.
        const box = trigger.getBoundingClientRect();
        list.hidden = false;
        list.style.top = `${box.bottom + 2}px`;
        list.style.left = `${Math.max(4, Math.min(box.left, window.innerWidth - list.offsetWidth - 4))}px`;
        trigger.setAttribute('aria-expanded', 'true');
        document.addEventListener('pointerdown', onOutside, true);
        if (focusItem) itemsOf(index)[0]?.focus();
    };

    const onOutside = (event: PointerEvent): void => {
        if (!root.contains(event.target as Node) && !lists.some((list) => list.contains(event.target as Node))) close();
    };

    menus.forEach((menu, index) => {
        const trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'menu-bar-trigger';
        trigger.textContent = menu.label;
        trigger.setAttribute('role', 'menuitem');
        trigger.setAttribute('aria-haspopup', 'menu');
        trigger.setAttribute('aria-expanded', 'false');
        const list = document.createElement('div');
        list.className = 'menu-bar-list';
        list.setAttribute('role', 'menu');
        list.setAttribute('aria-label', menu.label);
        list.hidden = true;
        for (const entry of menu.entries) {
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
        trigger.addEventListener('click', () => (open === index ? close() : show(index, false)));
        trigger.addEventListener('pointerenter', () => {
            if (open >= 0 && open !== index) show(index, false);
        });
        trigger.addEventListener('keydown', (event) => {
            if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                show(index, true);
            } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                event.preventDefault();
                triggers[(index + (event.key === 'ArrowRight' ? 1 : -1) + menus.length) % menus.length]!.focus();
            }
        });
        list.addEventListener('keydown', (event) => {
            const items = itemsOf(index);
            const at = items.indexOf(document.activeElement as HTMLButtonElement);
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                items[(at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
            } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
                event.preventDefault();
                show((index + (event.key === 'ArrowRight' ? 1 : -1) + menus.length) % menus.length, true);
            } else if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                close();
                trigger.focus();
            }
        });
        triggers.push(trigger);
        lists.push(list);
        root.append(trigger);
        document.body.append(list);
    });
    window.addEventListener('resize', close);
};
