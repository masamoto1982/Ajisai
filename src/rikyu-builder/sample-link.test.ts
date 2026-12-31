import { describe, expect, it } from 'vitest';
import { readSampleHash } from './sample-link';
import { toWorkbookFile } from './book-store';

const book = { format: 2, grid: 8, book: { children: [{ name: 'Sheet1', children: [{ name: 'price', x: 32, y: 48, rows: 6, columns: 20, cell: { text: '120' } }] }] }, shown: ['Sheet1'] };
const link = (file: unknown, name: string): string => `#book=${encodeURIComponent(JSON.stringify(file))}&name=${encodeURIComponent(name)}`;

describe('a Reference sample handed over in the URL', () => {
    it('reads the workbook and the project name', () => {
        const read = readSampleHash(link(toWorkbookFile(book), 'ref-values'));
        expect(read?.name).toBe('ref-values');
        expect(read?.book).toEqual(book);
    });

    it('reads a name with characters a URL escapes', () => {
        expect(readSampleHash(link(toWorkbookFile(book), 'a&b 試し'))?.name).toBe('a&b 試し');
    });

    it('holds nothing for another hash, a file that is no workbook, or broken text', () => {
        expect(readSampleHash('#code=1%202%20ADD')).toBeNull();
        expect(readSampleHash(link({ format: 'something-else', version: 2, book }, 'x'))).toBeNull();
        expect(readSampleHash('#book=%E0%A4%A')).toBeNull();
    });
});
