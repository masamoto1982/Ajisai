import { describe, expect, it } from 'vitest';
import { foldMenus, type Menu } from './menu-bar';

describe('foldMenus', () => {
    const run = (): void => {};
    const menus: Menu[] = [
        { label: 'Edit', entries: [{ label: 'Undo', shortcut: 'Ctrl+Z', run }, 'separator', { label: 'Delete shape', run }] },
        { label: 'Insert', entries: [{ label: 'Shape', fullLabel: 'Insert shape', run }] }
    ];

    it('keeps every command, each menu apart from the next, with full labels and no keys', () => {
        const folded = foldMenus(menus);
        expect(folded.map((entry) => (entry === 'separator' ? '—' : entry.label))).toEqual(['Undo', '—', 'Delete shape', '—', 'Insert shape']);
        expect(folded.some((entry) => entry !== 'separator' && entry.shortcut)).toBe(false);
    });

    it('gives nothing for no menus', () => {
        expect(foldMenus([])).toEqual([]);
    });
});
