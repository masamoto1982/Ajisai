// Undo and redo for the Sheet (src/rikyu-builder/SPECIFICATION.md): the workbook's
// states, oldest first, each as it is saved, and where the workbook stands
// among them. A change records the state it leaves; undo and redo step back
// and forth; a change after an undo drops the states ahead of it.

export interface History {
    /** Starts again from `state`, with nothing to undo or redo. */
    readonly reset: (state: string) => void;
    /** Records `state` after a change; the same state as now is no change. Answers whether it was recorded. */
    readonly record: (state: string) => boolean;
    /** Puts `state` in place of the one the workbook stands at, so that a change made of itself just after one is undone with it. */
    readonly amend: (state: string) => void;
    /** The state before this one, or `null` when there is none. */
    readonly undo: () => string | null;
    /** The state after this one, or `null` when there is none. */
    readonly redo: () => string | null;
    readonly canUndo: () => boolean;
    readonly canRedo: () => boolean;
    /** The states and where the workbook stands among them, to be taken up again later (`take`). */
    readonly keep: () => KeptHistory;
    /** Takes up a history kept before, in place of this one. */
    readonly take: (kept: KeptHistory) => void;
}

/** A history set aside, as `History.keep` gives it. */
export interface KeptHistory {
    readonly states: readonly string[];
    readonly at: number;
}

/** A history keeping at most `limit` states, dropping the oldest first. */
export const createHistory = (limit = 100): History => {
    let states: string[] = [];
    let at = -1;
    return {
        reset: (state) => {
            states = [state];
            at = 0;
        },
        record: (state) => {
            if (states[at] === state) return false;
            states = states.slice(0, at + 1);
            states.push(state);
            if (states.length > limit) states.shift();
            at = states.length - 1;
            return true;
        },
        amend: (state) => {
            if (at >= 0) states[at] = state;
        },
        undo: () => (at > 0 ? states[(at -= 1)]! : null),
        redo: () => (at < states.length - 1 ? states[(at += 1)]! : null),
        canUndo: () => at > 0,
        canRedo: () => at < states.length - 1,
        keep: () => ({ states: [...states], at }),
        take: (kept) => {
            states = [...kept.states];
            at = Math.min(kept.at, states.length - 1);
        }
    };
};
