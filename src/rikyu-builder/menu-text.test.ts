import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { FONT_NAMES, HUES, IMAGE_FIT_NAMES, INPUT_KIND_NAMES, ROUNDING_NAMES, TEXT_SIZE_NAMES } from './card-model';
import { ARROW_NAMES, JOIN_NAMES } from './drawing';
import { englishOf, getMenuLanguage, hasJapanese, setMenuLanguage, tr } from './menu-text';

/** Every English key written as `tr('…'` in a source file. */
const writtenKeys = (path: string): string[] => {
    const source = readFileSync(new URL(path, import.meta.url), 'utf8');
    return [...source.matchAll(/\btr\('((?:[^'\\]|\\.)*)'/gu)].map((match) => match[1]!.replace(/\\'/gu, '\''));
};

/** The panel's tools' own words: each section's name and each slot's label. */
const toolKeys = (): string[] => {
    const source = readFileSync(new URL('./panel-tools.ts', import.meta.url), 'utf8');
    return [...source.matchAll(/\b(?:name|label): '((?:[^'\\]|\\.)*)'/gu)].map((match) => match[1]!);
};

/** Keys the menus reach through a table or a choice, not written as `tr('…'`. */
const reachedKeys: readonly string[] = [
    ...Object.values(FONT_NAMES), ...Object.values(TEXT_SIZE_NAMES), ...Object.values(INPUT_KIND_NAMES), ...ROUNDING_NAMES,
    ...Object.values(ARROW_NAMES), ...Object.values(JOIN_NAMES),
    ...HUES.map((hue) => `${hue[0]!.toUpperCase()}${hue.slice(1)}`), 'White', 'Black', 'None', 'No fill', 'No line',
    'Solid', 'Dashed', 'Dotted', 'Dash-dot', 'On', 'Off', 'Refuse', 'Warn', 'Start clock', 'Stop clock', 'Stop the clock first', 'Moves the clock on by one tick',
    'Top left', 'Top centre', 'Top right', 'Middle left', 'Centre', 'Middle right', 'Bottom left', 'Bottom centre', 'Bottom right',
    'Undo takes back', 'A person\'s use', 'Every move', 'Saved value', 'Its start', 'As it is', 'Moves', 'In its wave', 'After the others settle',
    'Menu'
];

describe('menu language', () => {
    afterEach(() => setMenuLanguage('en'));

    it('is English unless Japanese is chosen', () => {
        expect(getMenuLanguage()).toBe('en');
        expect(tr('Delete {n} shapes', { n: 3 })).toBe('Delete 3 shapes');
        setMenuLanguage('ja');
        expect(tr('Delete {n} shapes', { n: 3 })).toBe('3 個のシェイプを削除');
        expect(tr('Put into {name}', { name: 'qvkox' })).toBe('qvkox に入れる');
    });

    it('tells one English word apart by its context', () => {
        setMenuLanguage('ja');
        expect(tr('Fill')).toBe('塗りつぶし');
        expect(tr('Fill', undefined, 'image fit')).not.toBe('塗りつぶし');
        expect(tr('Fill', undefined, 'image fit')).not.toBe('Fill');
    });

    it('reads a Japanese label back as its English, for the panel\'s tools', () => {
        setMenuLanguage('ja');
        expect(englishOf(tr('Delete {n} shapes', { n: 2 }))).toBe('Delete 2 shapes');
        expect(englishOf('qvkox')).toBe('qvkox');
    });

    it('keeps an English word without Japanese as it is', () => {
        setMenuLanguage('ja');
        expect(tr('No such words {x}', { x: 1 })).toBe('No such words 1');
    });

    it('has Japanese for every word the menus show', () => {
        const keys = [...writtenKeys('./workspace.ts'), ...writtenKeys('./popup-menu.ts'), ...writtenKeys('./panel-tools.ts'), ...toolKeys(), ...reachedKeys];
        const missing = keys.filter((key) => !hasJapanese(key));
        expect(missing).toEqual([]);
        for (const name of Object.values(IMAGE_FIT_NAMES)) expect(hasJapanese(name, 'image fit')).toBe(true);
    });
});
