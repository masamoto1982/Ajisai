import { describe, expect, it } from 'vitest';
import { foldMenus, type Menu } from './menu-bar';

describe('foldMenus', () => {
    const run = (): void => {};
    const menus: Menu[] = [
        { label: 'Edit', entries: [{ label: 'Undo', shortcut: 'Ctrl+Z', run }, 'separator', { label: 'Delete card', run }] },
        { label: 'Insert', entries: [{ label: 'Card', fullLabel: 'Insert card', run }] }
    ];

    it('keeps every command, each menu apart from the next, with full labels and no keys', () => {
        const folded = foldMenus(menus);
        expect(folded.map((entry) => (entry === 'separator' ? '—' : entry.label))).toEqual(['Undo', '—', 'Delete card', '—', 'Insert card']);
        expect(folded.some((entry) => entry !== 'separator' && entry.shortcut)).toBe(false);
    });

    it('gives nothing for no menus', () => {
        expect(foldMenus([])).toEqual([]);
    });
});
