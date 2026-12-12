// The sounds a conditional-style rule may play (spec/gui-semantics.md,
// Sheet): short tones made on the spot with the Web Audio API, so the app
// carries no sound files and owes no one a license for them. Each is soft
// and under half a second, one for each hue's meaning in the design
// language: notice (blue) a rising pair, done (green) a rising three,
// alarm (red) a falling pair, attention (orange) two equal beeps.

import type { RuleSound } from './card-model';

/** One note: its pitch in hertz, when it starts and how long it lasts, in seconds. */
interface Note {
    readonly hz: number;
    readonly at: number;
    readonly length: number;
}

export const SOUND_NOTES: Readonly<Record<RuleSound, { readonly wave: OscillatorType; readonly notes: readonly Note[] }>> = {
    notice: { wave: 'sine', notes: [{ hz: 1046.5, at: 0, length: 0.12 }, { hz: 1318.5, at: 0.12, length: 0.2 }] },
    done: { wave: 'sine', notes: [{ hz: 784, at: 0, length: 0.1 }, { hz: 988, at: 0.1, length: 0.1 }, { hz: 1174.7, at: 0.2, length: 0.24 }] },
    alarm: { wave: 'triangle', notes: [{ hz: 880, at: 0, length: 0.16 }, { hz: 659.3, at: 0.18, length: 0.24 }] },
    attention: { wave: 'triangle', notes: [{ hz: 987.8, at: 0, length: 0.1 }, { hz: 987.8, at: 0.16, length: 0.1 }] }
};

/** How loud a note is at its peak, out of 1: soft, as a notice should be. */
const VOLUME = 0.18;

let context: AudioContext | null = null;

/**
 * Plays `sound` now. A browser lets a page make sound only after the person
 * has used it, and a rule turns TRUE after a change they made, so that is
 * so; where there is no Web Audio, nothing plays.
 */
export const playSound = (sound: RuleSound): void => {
    if (typeof AudioContext === 'undefined') return;
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    const { wave, notes } = SOUND_NOTES[sound];
    const start = context.currentTime + 0.01;
    for (const note of notes) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = wave;
        oscillator.frequency.value = note.hz;
        // A quick rise and a gentle fall, so no note clicks.
        const from = start + note.at;
        gain.gain.setValueAtTime(0, from);
        gain.gain.linearRampToValueAtTime(VOLUME, from + 0.01);
        gain.gain.exponentialRampToValueAtTime(0.0001, from + note.length);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(from);
        oscillator.stop(from + note.length + 0.02);
    }
};
