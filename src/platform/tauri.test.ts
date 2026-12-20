// The Tauri host with its plugins replaced by fakes: the save dialog answers
// with a path the user picked.

import { expect, it, vi } from 'vitest';

const fsState = vi.hoisted(() => ({ written: [] as string[] }));

vi.mock('@tauri-apps/plugin-dialog', () => ({
    save: async () => '/home/u/Documents/my-words-backup.json',
    open: async () => null
}));
vi.mock('@tauri-apps/plugin-fs', () => ({
    BaseDirectory: { AppData: 1 },
    writeTextFile: async (path: string) => { fsState.written.push(path); }
}));

import { TauriFileIO } from './tauri';

it('reports an export under the name the user chose, not the one offered', async () => {
    const saved = await new TauriFileIO().saveJson('user-words.json', { words: [] });
    expect(fsState.written).toContain('/home/u/Documents/my-words-backup.json');
    expect(saved.filename).toBe('my-words-backup.json');
});
