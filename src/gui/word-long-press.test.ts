// A long press on a Dictionary word shows its summary and must not also insert
// it; a finger that moves or lifts early is an ordinary tap or a scroll.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachLongPress } from './vocabulary-state-controller';

type Listener = (event: { pointerType?: string; clientX?: number; clientY?: number }) => void;

const fakeButton = () => {
    const listeners = new Map<string, Listener[]>();
    return {
        addEventListener: (type: string, listener: Listener) => {
            listeners.set(type, [...(listeners.get(type) ?? []), listener]);
        },
        fire: (type: string, event: Parameters<Listener>[0] = {}) => {
            for (const listener of listeners.get(type) ?? []) listener(event);
        }
    };
};

describe('attachLongPress', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    const setUp = () => {
        const button = fakeButton();
        const onLongPress = vi.fn();
        const tookLongPress = attachLongPress(button as unknown as HTMLElement, onLongPress);
        return { button, onLongPress, tookLongPress };
    };

    it('shows the summary after half a second and swallows the click that follows', () => {
        const { button, onLongPress, tookLongPress } = setUp();
        button.fire('pointerdown', { pointerType: 'touch', clientX: 40, clientY: 60 });
        vi.advanceTimersByTime(500);
        expect(onLongPress).toHaveBeenCalledWith({ x: 40, y: 60 });
        button.fire('pointerup');
        expect(tookLongPress()).toBe(true);
        expect(tookLongPress()).toBe(false);
    });

    it('leaves a quick tap to insert the word', () => {
        const { button, onLongPress, tookLongPress } = setUp();
        button.fire('pointerdown', { pointerType: 'touch', clientX: 40, clientY: 60 });
        vi.advanceTimersByTime(200);
        button.fire('pointerup');
        vi.advanceTimersByTime(1000);
        expect(onLongPress).not.toHaveBeenCalled();
        expect(tookLongPress()).toBe(false);
    });

    it('cancels when the finger moves more than 10px', () => {
        const { button, onLongPress } = setUp();
        button.fire('pointerdown', { pointerType: 'touch', clientX: 40, clientY: 60 });
        button.fire('pointermove', { clientX: 40, clientY: 75 });
        vi.advanceTimersByTime(1000);
        expect(onLongPress).not.toHaveBeenCalled();
    });

    it('ignores a mouse, which has its tooltip and right click', () => {
        const { button, onLongPress } = setUp();
        button.fire('pointerdown', { pointerType: 'mouse', clientX: 40, clientY: 60 });
        vi.advanceTimersByTime(1000);
        expect(onLongPress).not.toHaveBeenCalled();
    });
});
