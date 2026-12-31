// Rikyu Builder's own store for its workbook: what it carries over from the
// session that kept it before, and the workbook file it reads.

import { describe, expect, it } from 'vitest';
import {
    BOOK_FILE,
    createFileBookStore,
    LEGACY_KEY,
    readWorkbookFile,
    toWorkbookFile,
    WORKBOOK_FILE_FORMAT,
    type AppDataFiles,
    type ProjectSummary
} from './book-store';
import { copyName, projectNameProblem } from './app';

const BOOK = { grid: 8, sheets: [{ name: 'Sheet1', orientation: 'landscape', cards: [] }], active: 0 };

describe('createFileBookStore', () => {
    const files = (initial: string | null): AppDataFiles & { text: string | null; names: string[] } => {
        const state = {
            text: initial,
            names: [] as string[],
            exists: async (name: string) => { state.names.push(name); return state.text !== null; },
            read: async () => state.text ?? '',
            write: async (name: string, text: string) => { state.names.push(name); state.text = text; }
        };
        return state;
    };

    it('keeps every project in its own file and reads each back', async () => {
        const disk = files(null);
        const store = createFileBookStore(disk);
        await expect(store.list()).resolves.toEqual([]);
        await expect(store.load('a')).resolves.toBeNull();
        await store.save('a', BOOK, 'first');
        await store.save('b', { ...BOOK, active: 1 }, 'second');
        await expect(store.load('a')).resolves.toEqual(BOOK);
        await expect(store.load('b')).resolves.toEqual({ ...BOOK, active: 1 });
        expect((await store.list()).map((project) => [project.key, project.name])).toEqual([['a', 'first'], ['b', 'second']]);
        expect(new Set(disk.names)).toEqual(new Set([BOOK_FILE]));
    });

    it('keeps a name across saves, renames, deletes and remembers the shown project', async () => {
        const store = createFileBookStore(files(null));
        await store.save('a', BOOK, 'first');
        await store.save('a', { ...BOOK, active: 2 }, 'ignored');
        await store.save('b', BOOK, 'second');
        expect((await store.list()).find((project) => project.key === 'a')?.name).toBe('first');
        await store.rename('a', 'renamed');
        await store.remove('b');
        await store.setShown('a');
        expect((await store.list()).map((project) => project.name)).toEqual(['renamed']);
        await expect(store.load('a')).resolves.toEqual({ ...BOOK, active: 2 });
        await expect(store.shown()).resolves.toBe('a');
    });

    it('reads the one workbook kept before projects as a project with no name yet', async () => {
        const store = createFileBookStore(files(JSON.stringify({ key: LEGACY_KEY, book: BOOK, updatedAt: '2026-12-01T00:00:00.000Z' })));
        expect(await store.list()).toEqual([{ key: LEGACY_KEY, name: '', createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' }]);
        await expect(store.load(LEGACY_KEY)).resolves.toEqual(BOOK);
        await expect(store.shown()).resolves.toBeNull();
    });

    it('reads a file cut short, or holding null, as no projects', async () => {
        for (const text of ['null', '{"book": {"sheets"']) {
            await expect(createFileBookStore(files(text)).list()).resolves.toEqual([]);
        }
    });
});

describe('project names', () => {
    const project = (key: string, name: string): ProjectSummary => ({ key, name, createdAt: '', updatedAt: '' });
    const projects = [project('a', 'qvkox'), project('b', 'qvkox1'), project('c', 'Sales')];

    it('names a copy as a shape\'s copy is named, with the first free number', () => {
        expect(copyName(projects, 'qvkox')).toBe('qvkox2');
        expect(copyName(projects, 'qvkox1')).toBe('qvkox2');
        expect(copyName(projects, 'Sales')).toBe('Sales1');
    });

    it('refuses an empty name and one another project has, ignoring case', () => {
        expect(projectNameProblem(projects, 'a', '  ')).toBe('A project needs a name.');
        expect(projectNameProblem(projects, 'a', 'sales')).toBe('Another project is named sales.');
        expect(projectNameProblem(projects, 'c', 'SALES')).toBeNull();
        expect(projectNameProblem(projects, 'a', 'Budget')).toBeNull();
    });
});

describe('workbook files', () => {
    it('reads back the workbook it wrote', () => {
        const text = JSON.stringify(toWorkbookFile(BOOK));
        expect(readWorkbookFile(text)).toEqual({ book: BOOK });
    });

    it('refuses what is not a Rikyu Builder workbook, saying why', () => {
        expect(readWorkbookFile('{')).toEqual({ error: 'The file is not JSON.' });
        expect(readWorkbookFile('[1]')).toEqual({ error: 'The file is not a Rikyu Builder workbook.' });
        // An exported User Words file is JSON of another kind.
        expect(readWorkbookFile(JSON.stringify({ formatVersion: 3, words: [] }))).toEqual({ error: 'The file is not a Rikyu Builder workbook.' });
        expect(readWorkbookFile(JSON.stringify({ format: WORKBOOK_FILE_FORMAT, version: 3, book: BOOK }))).toEqual({ error: 'The workbook was saved by a newer Rikyu Builder.' });
        expect(readWorkbookFile(JSON.stringify({ format: WORKBOOK_FILE_FORMAT, version: 1, book: { sheets: 'x' } }))).toEqual({ error: 'The file holds no workbook.' });
    });

    it('refuses a workbook of which no sheet can be read, and opens one saved with sheets as before (R-7)', () => {
        const sheet = { name: 'Sheet1', children: [] };
        // Today's form without its inner format reads as the old form, which has no sheets.
        expect(readWorkbookFile(JSON.stringify(toWorkbookFile({ grid: 8, book: { children: [sheet] } })))).toEqual({ error: 'The file holds no workbook.' });
        expect(readWorkbookFile(JSON.stringify(toWorkbookFile({ format: 2, grid: 8, book: { children: [] } })))).toEqual({ error: 'The file holds no workbook.' });
        expect(readWorkbookFile(JSON.stringify(toWorkbookFile({ sheets: [{ cards: [] }] })))).toEqual({ error: 'The file holds no workbook.' });
        const today = { format: 2, grid: 8, book: { children: [sheet] } };
        expect(readWorkbookFile(JSON.stringify(toWorkbookFile(today)))).toEqual({ book: today });
        expect(readWorkbookFile(JSON.stringify({ format: WORKBOOK_FILE_FORMAT, version: 1, book: BOOK }))).toEqual({ book: BOOK });
    });
});
