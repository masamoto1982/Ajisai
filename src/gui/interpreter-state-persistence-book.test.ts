// The session hands Rikyu Builder's workbook over and stops keeping it: a
// workbook the session saved before Rikyu Builder kept its own is written
// back with every save until Rikyu Builder says it keeps it, and left out
// after. Every save in between — the Example Words a load seeds — keeps it.

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { InterpreterStateSnapshot, StoredInterpreterState } from '../platform';

const stored = vi.hoisted(() => ({ record: null as StoredInterpreterState | null, saves: [] as InterpreterStateSnapshot[] }));

vi.mock('../platform', () => ({
    getPlatform: () => ({
        persistence: {
            open: async () => {},
            saveInterpreterState: async (state: InterpreterStateSnapshot) => { stored.saves.push(state); },
            loadInterpreterState: async () => stored.record && {
                stateVersion: Number(stored.record.stateVersion),
                stackSnapshot: stored.record.stackSnapshot,
                userWords: stored.record.userWords,
                book: stored.record.book
            },
            clearAll: async () => {},
            exportInterpreterState: async () => stored.record
        }
    })
}));

import { createPersistence } from './interpreter-state-persistence';
import type { AjisaiInterpreter } from '../wasm-interpreter-types';

const interpreter = {
    snapshot_stack: () => 'stack',
    collect_user_words_info: () => [],
    restore_user_words: () => [],
    restore_stack_snapshot: () => {}
} as unknown as AjisaiInterpreter;

const BOOK = { grid: 8, sheets: [], active: 0 };

beforeEach(() => {
    vi.useFakeTimers();
    stored.saves = [];
});
afterEach(() => vi.useRealTimers());

const saveNow = async (save: () => Promise<void>): Promise<void> => {
    const done = save();
    await vi.runAllTimersAsync();
    await done;
};

it('writes the earlier workbook back until Rikyu Builder keeps it, then leaves it out', async () => {
    stored.record = { key: 'interpreter_state', stateVersion: 5, stackSnapshot: 'stack', userWords: [], book: BOOK, updatedAt: '' };
    const persistence = createPersistence(interpreter, {});
    await persistence.init();
    const restored = await persistence.loadDatabaseData();
    expect(restored.earlierBook).toEqual(BOOK);

    await saveNow(persistence.saveCurrentState);
    expect(stored.saves.at(-1)?.book).toEqual(BOOK);

    persistence.releaseEarlierBook();
    await saveNow(persistence.saveCurrentState);
    expect(stored.saves.at(-1)).not.toHaveProperty('book');
});

it('keeps the workbook through the Example Words a session of another format is given', async () => {
    stored.record = { key: 'interpreter_state', stateVersion: 4, stackSnapshot: 'stack', userWords: [], book: BOOK, updatedAt: '' };
    const persistence = createPersistence(interpreter, {});
    await persistence.init();
    const loading = persistence.loadDatabaseData();
    await vi.runAllTimersAsync();
    const restored = await loading;
    expect(restored.earlierBook).toEqual(BOOK);
    expect(stored.saves.length).toBeGreaterThan(0);
    expect(stored.saves.every((save) => save.book === BOOK)).toBe(true);
});

it('saves no workbook for a session that kept none', async () => {
    stored.record = { key: 'interpreter_state', stateVersion: 5, stackSnapshot: 'stack', userWords: [], updatedAt: '' };
    const persistence = createPersistence(interpreter, {});
    await persistence.init();
    expect((await persistence.loadDatabaseData()).earlierBook).toBeUndefined();
    await saveNow(persistence.saveCurrentState);
    expect(stored.saves.at(-1)).not.toHaveProperty('book');
});
