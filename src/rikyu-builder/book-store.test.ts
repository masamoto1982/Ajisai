// Rikyu Builder's own store for its workbook: what it carries over from the
// session that kept it before, and the workbook file it reads.

import { describe, expect, it } from 'vitest';
import {
    BOOK_FILE,
    createFileBookStore,
    readWorkbookFile,
    toWorkbookFile,
    WORKBOOK_FILE_FORMAT,
    type AppDataFiles
} from './book-store';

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

    it('keeps the workbook in its own file and reads it back', async () => {
        const disk = files(null);
        const store = createFileBookStore(disk);
        await expect(store.load()).resolves.toBeNull();
        await store.save(BOOK);
        await expect(store.load()).resolves.toEqual(BOOK);
        expect(new Set(disk.names)).toEqual(new Set([BOOK_FILE]));
    });

    it('reads a file cut short, or holding null, as no workbook', async () => {
        for (const text of ['null', '{"book": {"sheets"']) {
            await expect(createFileBookStore(files(text)).load()).resolves.toBeNull();
        }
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
});
