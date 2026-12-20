// The web host: the browser's own file dialogs.

import type { FileIO, OpenResult, SaveResult } from './index';

/** The one serialization every JSON document this host writes uses. */
export const formatJsonDocument = (data: unknown): string => JSON.stringify(data, null, 2);

const readFileAsText = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (event) => {
            const result = event.target?.result;
            if (typeof result === 'string') {
                resolve(result);
            } else {
                reject(new Error('Failed to read file'));
            }
        };
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsText(file);
    });

export class WebFileIO implements FileIO {
    async saveJson(defaultName: string, data: unknown): Promise<SaveResult> {
        const jsonString = formatJsonDocument(data);
        const blob = new Blob([jsonString], { type: 'application/json' });
        const url = URL.createObjectURL(blob);

        const a = document.createElement('a');
        a.href = url;
        a.download = defaultName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);

        return { filename: defaultName };
    }

    async openJsonFile(): Promise<OpenResult | null> {
        return new Promise((resolve, reject) => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.json';

            input.onchange = () => {
                const file = input.files?.[0];
                if (!file) {
                    resolve(null);
                    return;
                }
                readFileAsText(file)
                    .then((text) => resolve({ filename: file.name, text }))
                    .catch(reject);
            };

            input.click();
        });
    }
}
