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
    /** Seconds each note takes to rise; a hundredth, or a quarter of a short note, when not given. */
    readonly attack?: number;
    /** Hertz above which it is cut, and how much the filter rings there. */
    readonly filter?: number;
    readonly resonance?: number;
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
        const rise = Math.min(spec.attack ?? 0.01, note.length / (spec.attack === undefined ? 4 : 1));
        gain.gain.setValueAtTime(0, from);
        gain.gain.linearRampToValueAtTime(volume, from + rise);
        if (decay === 'linear') gain.gain.linearRampToValueAtTime(0, from + note.length);
        else gain.gain.exponentialRampToValueAtTime(0.0001, from + note.length);
        if (spec.filter !== undefined || spec.resonance !== undefined) {
            const filter = context.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.value = spec.filter ?? OPEN_FILTER;
            filter.Q.value = spec.resonance ?? 0;
            oscillator.connect(filter).connect(gain).connect(context.destination);
        } else oscillator.connect(gain).connect(context.destination);
        oscillator.start(from);
        oscillator.stop(from + note.length + 0.02);
    }
};

/** Plays one of the four sounds, as a rule does. */
export const playSound = (sound: RuleSound): void => playTone({ preset: sound });

// ── Held sounds ─────────────────────────────────────────────────────────────
// A shape whose Sound on is driven TRUE sounds for as long as it is: one
// voice for each shape, an oscillator through a low-pass filter. Its pitch,
// loudness, timbre and filter follow what drives them while it sounds,
// gliding over a hundredth of a second so a knob turned never clicks; it
// rises over its attack and, once let go, fades over its release.

/** What a held sound is made of. */
export interface VoiceSpec {
    readonly hz: number;
    /** 0 to 1, where 1 is as loud as the four sounds. */
    readonly volume: number;
    readonly wave: OscillatorType;
    /** Seconds it takes to rise, and to fade once let go. */
    readonly attack: number;
    readonly release: number;
    /** Hertz above which it is cut; none, nothing is. */
    readonly filter?: number;
    /** How much the filter rings at its hertz, 0 to 30. */
    readonly resonance?: number;
}

/** A held sound's pitch with none driven: A4. */
export const VOICE_HZ = 440;
/** How long a held sound takes to follow a change, as a time constant, in seconds. */
const GLIDE = 0.01;
/** The filter's hertz when none is driven: high enough to let everything heard through. */
const OPEN_FILTER = 20000;
/** A held sound's rise and fade when none is driven, in seconds: quick, but no click. */
export const VOICE_ATTACK = 0.01;
export const VOICE_RELEASE = 0.05;

interface Voice {
    readonly oscillator: OscillatorNode;
    readonly filter: BiquadFilterNode;
    readonly gain: GainNode;
    /** When its rise ends, on the audio clock: a change of loudness before then waits for it. */
    readonly risen: number;
    /** How long it fades once let go, as last driven. */
    release: number;
}

const voices = new Map<string, Voice>();

/** The shapes sounding now, by id. */
export const soundingVoices = (): string[] => [...voices.keys()];

/**
 * Sounds the voice of `id` as `spec` says, starting it if it is silent,
 * or, with no `spec`, lets it go. Where there is no Web Audio, nothing sounds.
 */
export const holdVoice = (id: string, spec: VoiceSpec | null): void => {
    if (typeof AudioContext === 'undefined') return;
    const voice = voices.get(id);
    if (!spec) {
        if (!voice || !context) return;
        voices.delete(id);
        const now = context.currentTime;
        const release = Math.max(voice.release, 0.005);
        voice.gain.gain.cancelScheduledValues(now);
        voice.gain.gain.setValueAtTime(voice.gain.gain.value, now);
        voice.gain.gain.linearRampToValueAtTime(0, now + release);
        voice.oscillator.stop(now + release + 0.05);
        return;
    }
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    const now = context.currentTime;
    const level = VOLUME * spec.volume;
    if (!voice) {
        const oscillator = context.createOscillator();
        const filter = context.createBiquadFilter();
        const gain = context.createGain();
        oscillator.type = spec.wave;
        oscillator.frequency.value = spec.hz;
        filter.type = 'lowpass';
        filter.frequency.value = spec.filter ?? OPEN_FILTER;
        filter.Q.value = spec.resonance ?? 0;
        gain.gain.setValueAtTime(0, now);
        gain.gain.linearRampToValueAtTime(level, now + Math.max(spec.attack, 0.005));
        oscillator.connect(filter).connect(gain).connect(context.destination);
        oscillator.start(now);
        voices.set(id, { oscillator, filter, gain, risen: now + Math.max(spec.attack, 0.005), release: spec.release });
        return;
    }
    if (voice.oscillator.type !== spec.wave) voice.oscillator.type = spec.wave;
    voice.oscillator.frequency.setTargetAtTime(spec.hz, now, GLIDE);
    voice.filter.frequency.setTargetAtTime(spec.filter ?? OPEN_FILTER, now, GLIDE);
    voice.filter.Q.setTargetAtTime(spec.resonance ?? 0, now, GLIDE);
    voice.gain.gain.setTargetAtTime(level, Math.max(now, voice.risen), GLIDE);
    voice.release = spec.release;
};
