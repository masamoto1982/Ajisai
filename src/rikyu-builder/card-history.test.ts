// The Sheet's undo and redo: states recorded after each change, stepped back
// and forth, and dropped ahead of a new change.

import { describe, expect, it } from 'vitest';
import { createHistory } from './card-history';

describe('undo and redo', () => {
    it('steps back and forth through the recorded states', () => {
        const history = createHistory();
        history.reset('a');
        expect(history.canUndo()).toBe(false);
        expect(history.record('a')).toBe(false);
        history.record('b');
        history.record('c');
        expect(history.undo()).toBe('b');
        expect(history.undo()).toBe('a');
        expect(history.undo()).toBeNull();
        expect(history.redo()).toBe('b');
        // A change after an undo drops what was ahead.
        history.record('d');
        expect(history.canRedo()).toBe(false);
        expect(history.undo()).toBe('b');
        expect(history.redo()).toBe('d');
    });

    it('amends the state it stands at, so a follow-on change is undone with it (M-08)', () => {
        const history = createHistory();
        history.reset('a');
        history.record('b');
        history.amend('b+');
        expect(history.undo()).toBe('a');
        expect(history.redo()).toBe('b+');
        expect(history.canRedo()).toBe(false);
    });

    it('keeps at most its limit, dropping the oldest', () => {
        const history = createHistory(3);
        history.reset('a');
        for (const state of ['b', 'c', 'd']) history.record(state);
        expect(history.undo()).toBe('c');
        expect(history.undo()).toBe('b');
        expect(history.undo()).toBeNull();
    });

    it('is kept and taken up again, as a project shown again takes up its own (U-10)', () => {
        const history = createHistory();
        history.reset('a');
        history.record('b');
        history.record('c');
        history.undo();
        const kept = history.keep();
        history.reset('other');
        history.record('other2');
        history.take(kept);
        expect(history.redo()).toBe('c');
        expect(history.undo()).toBe('b');
        expect(history.undo()).toBe('a');
    });
});
