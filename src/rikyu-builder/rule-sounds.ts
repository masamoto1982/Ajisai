// The sounds a conditional-style rule may play (src/rikyu-builder/SPECIFICATION.md):
// short tones made on the spot with the Web Audio API, so the app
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
export const VOLUME = 0.18;

/** How a note fades: in a straight line, or as a struck string does, fast then slow. */
export type Decay = 'linear' | 'exponential';
export const DECAYS: readonly Decay[] = ['linear', 'exponential'];
/** The timbres a sound is made in. */
export const TIMBRES: readonly OscillatorType[] = ['sine', 'triangle', 'square', 'sawtooth'];

/**
 * A sound as an effect drives it: one of the four sounds, or a single note
 * of `hz`; then how loud (0 to 1, where 1 is the four sounds' own),
 * how long in all, in what timbre, fading how. What is not given is the
 * sound's own.
 */
export interface ToneSpec {
    readonly preset?: RuleSound;
    readonly hz?: number;
    readonly length?: number;
    readonly volume?: number;
    readonly wave?: OscillatorType;
    readonly decay?: Decay;
}

/** The notes a sound is played as. A note given its pitch is one note, 0.2 seconds unless told; a preset stretched to the length asked. */
export const toneNotes = (spec: ToneSpec): { wave: OscillatorType; volume: number; decay: Decay; notes: readonly Note[] } => {
    const preset = SOUND_NOTES[spec.preset ?? 'notice'];
    let notes: readonly Note[];
    if (spec.hz !== undefined) notes = [{ hz: spec.hz, at: 0, length: spec.length ?? 0.2 }];
    else if (spec.length !== undefined) {
        const whole = Math.max(...preset.notes.map((note) => note.at + note.length));
        const k = spec.length / whole;
        notes = preset.notes.map((note) => ({ hz: note.hz, at: note.at * k, length: note.length * k }));
    } else notes = preset.notes;
    return {
        wave: spec.wave ?? preset.wave,
        volume: VOLUME * (spec.volume ?? 1),
        decay: spec.decay ?? 'exponential',
        notes
    };
};

let context: AudioContext | null = null;

/**
 * Plays `spec` now. A browser lets a page make sound only after the person
 * has used it, and a rule or an effect fires after a change they made, so
 * that is so; where there is no Web Audio, nothing plays.
 */
export const playTone = (spec: ToneSpec): void => {
    if (typeof AudioContext === 'undefined') return;
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    const { wave, volume, decay, notes } = toneNotes(spec);
    if (volume <= 0) return;
    const start = context.currentTime + 0.01;
    for (const note of notes) {
        const oscillator = context.createOscillator();
        const gain = context.createGain();
        oscillator.type = wave;
        oscillator.frequency.value = note.hz;
        // A quick rise and a fall as the decay says, so no note clicks.
        const from = start + note.at;
        const rise = Math.min(0.01, note.length / 4);
        gain.gain.setValueAtTime(0, from);
        gain.gain.linearRampToValueAtTime(volume, from + rise);
        if (decay === 'linear') gain.gain.linearRampToValueAtTime(0, from + note.length);
        else gain.gain.exponentialRampToValueAtTime(0.0001, from + note.length);
        oscillator.connect(gain).connect(context.destination);
        oscillator.start(from);
        oscillator.stop(from + note.length + 0.02);
    }
};

/** Plays one of the four sounds, as a rule does. */
export const playSound = (sound: RuleSound): void => playTone({ preset: sound });
