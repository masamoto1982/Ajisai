/**
 * Serial ports: the hardware a serial port shape talks to, through the
 * browser's Web Serial API.
 *
 * No language knows of a port. A serial port shape's value is what its port
 * last sent, a line at a time, written into the shape as a key's press is
 * written into a keys shape; what it sends is what an effect's Send drives
 * it to. This module owns the ports themselves: opening one for a shape,
 * reading its lines, writing bytes to it and closing it.
 *
 * The browser asks the person which port to open the first time (a click
 * must ask); after that it lets a workbook open the same port again unasked,
 * found by the USB ids it was last open on.
 */

import type { SerialPortIds } from './card-model';

/** A reason the browser or this module gives, ending in one full stop whether or not it ended in one (K-06). */
export const asSentence = (reason: string): string => `${reason.replace(/\.$/u, '')}.`;

/** The part of a Web Serial port this module uses. */
export interface PortLike {
    open(options: { baudRate: number }): Promise<void>;
    close(): Promise<void>;
    readonly readable: ReadableStream<Uint8Array> | null;
    readonly writable: WritableStream<Uint8Array> | null;
    getInfo(): { usbVendorId?: number; usbProductId?: number };
}

/** The part of `navigator.serial` this module uses. */
export interface SerialHost {
    getPorts(): Promise<PortLike[]>;
    requestPort(): Promise<PortLike>;
}

/** The browser's Web Serial, where it has one (Chrome, Edge, Firefox, Chrome for Android); null elsewhere (Safari). */
export const browserSerial = (): SerialHost | null => {
    const serial = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { serial?: SerialHost }).serial;
    return serial ?? null;
};

/** The longest line kept: a port that sends more before a line end has the rest cut off. */
export const MAX_LINE = 4096;

/**
 * Splits bytes into lines as they come, however they are cut: UTF-8 read
 * across the cuts, each line ended by a line feed, a carriage return before
 * it dropped (Arduino's `println` sends both), and a line past `MAX_LINE`
 * characters cut there.
 */
export class LineSplitter {
    private readonly decoder = new TextDecoder();
    private rest = '';

    /** The lines `bytes` finishes. */
    push(bytes: Uint8Array): string[] {
        const text = this.rest + this.decoder.decode(bytes, { stream: true });
        const parts = text.split('\n');
        this.rest = (parts.pop() ?? '').slice(0, MAX_LINE);
        return parts.map((line) => line.replace(/\r$/u, '').slice(0, MAX_LINE));
    }
}

/** The USB ids `port` tells. */
export const idsOf = (port: PortLike): SerialPortIds => {
    const info = port.getInfo();
    return {
        ...(info.usbVendorId !== undefined ? { vendor: info.usbVendorId } : {}),
        ...(info.usbProductId !== undefined ? { product: info.usbProductId } : {})
    };
};

/** Whether `port` is the one `ids` remember: a port that tells no ids is never taken for one remembered. */
export const sameIds = (port: PortLike, ids: SerialPortIds): boolean => {
    const own = idsOf(port);
    if (own.vendor === undefined && own.product === undefined) return false;
    return own.vendor === ids.vendor && own.product === ids.product;
};

/** What a shape's port does, as the canvas hears of it. */
export interface PortEvents {
    /** The port of shape `id` sent a whole line. */
    line(id: string, line: string): void;
    /** The port of shape `id` was opened, at `ids`. */
    opened(id: string, ids: SerialPortIds): void;
    /** The port of shape `id` closed: closed here, unplugged, or failed (`reason`). */
    closed(id: string, reason: string | null): void;
}

/** How opening a shape's port came out. */
export type OpenOutcome = { opened: true } | { opened: false; reason: string | null };

interface Open {
    /** The shape it is open for, which a step undone may give a new id. */
    id: string;
    readonly port: PortLike;
    readonly reader: ReadableStreamDefaultReader<Uint8Array> | null;
    readonly writer: WritableStreamDefaultWriter<Uint8Array> | null;
    /** The writes not yet done, in order. */
    writing: Promise<void>;
    closing: boolean;
}

/** The ports open for shapes, by shape id. */
export interface SerialPorts {
    /** Whether the browser has Web Serial at all. */
    readonly supported: boolean;
    /**
     * Opens a port for shape `id` at `baud` bits a second: the one `ids`
     * remember among those the browser allows, or, when `ask`, the one the
     * person chooses. `reason` is null when nothing was chosen or found.
     */
    open(id: string, baud: number, ask: boolean, ids?: SerialPortIds): Promise<OpenOutcome>;
    /** Writes `bytes` to shape `id`'s port, after whatever it is writing; nothing when none is open. */
    send(id: string, bytes: readonly number[]): void;
    /** Closes shape `id`'s port, if one is open. */
    close(id: string): Promise<void>;
    /** Shape `from`'s port is shape `to`'s now: a step undone or redone remade the shape. */
    rekey(from: string, to: string): void;
    /** Whether shape `id` has a port open. */
    isOpen(id: string): boolean;
    /** The shapes with a port open. */
    openIds(): string[];
}

/** Ports opened through `host` (none when null), telling `events` what they do. */
export const serialPorts = (host: SerialHost | null, events: PortEvents): SerialPorts => {
    const opens = new Map<string, Open>();
    /** The shapes whose port is being opened, so a second click does not ask again. */
    const opening = new Set<string>();

    const finish = async (open: Open, reason: string | null): Promise<void> => {
        if (opens.get(open.id) !== open) return;
        opens.delete(open.id);
        open.closing = true;
        try {
            await open.reader?.cancel();
        } catch {
            // Already done with.
        }
        open.reader?.releaseLock();
        try {
            // Closed here, what is being written is written first; a failure writes no more.
            if (reason === null) await open.writing;
            await open.writer?.close();
        } catch {
            // A port unplugged cannot finish writing.
        }
        open.writer?.releaseLock();
        try {
            await open.port.close();
        } catch {
            // Closed already, or unplugged.
        }
        events.closed(open.id, reason);
    };

    const readAll = async (open: Open): Promise<void> => {
        if (!open.reader) return;
        const lines = new LineSplitter();
        try {
            for (;;) {
                const { value, done } = await open.reader.read();
                if (done) break;
                if (value) for (const line of lines.push(value)) events.line(open.id, line);
            }
            if (!open.closing) await finish(open, 'The port stopped sending');
        } catch (error) {
            if (!open.closing) await finish(open, `The port failed: ${error instanceof Error ? error.message : String(error)}`);
        }
    };

    const isTaken = (port: PortLike): boolean => [...opens.values()].some((open) => open.port === port);

    return {
        supported: host !== null,
        async open(id, baud, ask, ids) {
            if (!host) return { opened: false, reason: 'This browser has no serial ports (Chrome, Edge and Firefox have them; Safari does not)' };
            if (opens.has(id) || opening.has(id)) return { opened: false, reason: null };
            opening.add(id);
            try {
                let port: PortLike | undefined;
                if (ids) port = (await host.getPorts()).find((each) => sameIds(each, ids) && !isTaken(each));
                if (!port && ask) {
                    try {
                        port = await host.requestPort();
                    } catch {
                        // Nothing chosen.
                        return { opened: false, reason: null };
                    }
                }
                if (!port) return { opened: false, reason: null };
                if (isTaken(port)) return { opened: false, reason: 'That port is open for another shape already' };
                try {
                    await port.open({ baudRate: baud });
                } catch (error) {
                    return { opened: false, reason: `The port could not be opened: ${error instanceof Error ? error.message : String(error)}` };
                }
                const open: Open = { id, port, reader: port.readable?.getReader() ?? null, writer: port.writable?.getWriter() ?? null, writing: Promise.resolve(), closing: false };
                opens.set(id, open);
                events.opened(id, idsOf(port));
                void readAll(open);
                return { opened: true };
            } finally {
                opening.delete(id);
            }
        },
        send(id, bytes) {
            const open = opens.get(id);
            if (!open?.writer || open.closing) return;
            const writer = open.writer;
            open.writing = open.writing.then(() => writer.write(Uint8Array.from(bytes))).catch(() => finish(open, 'The port could not be written to'));
        },
        close: async (id) => {
            const open = opens.get(id);
            if (open) await finish(open, null);
        },
        rekey(from, to) {
            const open = opens.get(from);
            if (!open || from === to) return;
            opens.delete(from);
            open.id = to;
            opens.set(to, open);
        },
        isOpen: (id) => opens.has(id),
        openIds: () => [...opens.keys()]
    };
};
