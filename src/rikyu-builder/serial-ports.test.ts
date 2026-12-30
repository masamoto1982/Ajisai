import { describe, expect, it } from 'vitest';
import { asSentence, LineSplitter, MAX_LINE, sameIds, serialPorts, type PortLike, type SerialHost } from './serial-ports';

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

/** A port that sends what `feed` is given and keeps what is written to it. */
const fakePort = (info: { usbVendorId?: number; usbProductId?: number } = { usbVendorId: 0x2341, usbProductId: 0x43 }) => {
    let feed: ReadableStreamDefaultController<Uint8Array> | null = null;
    const written: number[][] = [];
    const port = {
        baud: 0,
        closed: false,
        open: async ({ baudRate }: { baudRate: number }) => {
            port.baud = baudRate;
        },
        close: async () => {
            port.closed = true;
        },
        readable: new ReadableStream<Uint8Array>({ start: (controller) => void (feed = controller) }),
        writable: new WritableStream<Uint8Array>({ write: (chunk) => void written.push([...chunk]) }),
        getInfo: () => info
    };
    return { port: port as PortLike & typeof port, send: (text: string) => feed!.enqueue(bytes(text)), end: () => feed!.close(), written };
};

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('splitting what a port sends into lines', () => {
    it('reads lines however the bytes are cut, dropping a carriage return before a line feed', () => {
        const lines = new LineSplitter();
        expect(lines.push(bytes('T=2'))).toEqual([]);
        expect(lines.push(bytes('1\r\nT=22\r'))).toEqual(['T=21']);
        expect(lines.push(bytes('\n\n'))).toEqual(['T=22', '']);
        const e = bytes('é\n');
        expect(lines.push(e.slice(0, 1))).toEqual([]);
        expect(lines.push(e.slice(1))).toEqual(['é']);
    });

    it('cuts a line past the longest kept', () => {
        const lines = new LineSplitter();
        lines.push(bytes('x'.repeat(MAX_LINE + 10)));
        expect(lines.push(bytes('y\n'))[0]).toHaveLength(MAX_LINE);
    });

    it('knows a port again by its USB ids, never one that tells none', () => {
        expect(sameIds(fakePort().port, { vendor: 0x2341, product: 0x43 })).toBe(true);
        expect(sameIds(fakePort().port, { vendor: 0x2341, product: 0x44 })).toBe(false);
        expect(sameIds(fakePort({}).port, {})).toBe(false);
    });
});

describe('a reason as a sentence (K-06)', () => {
    it('ends in one full stop, whether or not the browser ended it with one', () => {
        expect(asSentence('The port failed: The device has been lost.')).toBe('The port failed: The device has been lost.');
        expect(asSentence('no port was chosen')).toBe('no port was chosen.');
    });
});

describe('ports open for shapes', () => {
    const recorder = () => {
        const events: string[] = [];
        return {
            events,
            handlers: {
                line: (id: string, line: string) => void events.push(`${id} line ${line}`),
                opened: (id: string, ids: { vendor?: number; product?: number }) => void events.push(`${id} opened ${ids.vendor}:${ids.product}`),
                closed: (id: string, reason: string | null) => void events.push(`${id} closed ${reason}`)
            }
        };
    };

    it('says there are none where the browser has no Web Serial', async () => {
        const { handlers } = recorder();
        const ports = serialPorts(null, handlers);
        expect(ports.supported).toBe(false);
        expect(await ports.open('s', 9600, true)).toEqual({ opened: false, reason: expect.stringContaining('no serial ports') });
    });

    it('opens the port chosen, reads its lines, writes bytes in order and closes it', async () => {
        const fake = fakePort();
        const host: SerialHost = { getPorts: async () => [], requestPort: async () => fake.port };
        const { events, handlers } = recorder();
        const ports = serialPorts(host, handlers);
        expect(await ports.open('s', 115200, true)).toEqual({ opened: true });
        expect(fake.port.baud).toBe(115200);
        fake.send('hello\r\nwor');
        fake.send('ld\n');
        await settle();
        ports.send('s', [1, 2]);
        ports.send('s', [3]);
        ports.rekey('s', 't');
        await settle();
        expect(fake.written).toEqual([[1, 2], [3]]);
        await ports.close('t');
        expect(fake.port.closed).toBe(true);
        expect(events).toEqual(['s opened 9025:67', 's line hello', 's line world', 't closed null']);
        expect(ports.isOpen('t')).toBe(false);
    });

    it('opens a remembered port unasked, never asking, and refuses one open for another shape', async () => {
        const fake = fakePort();
        let asked = 0;
        const host: SerialHost = { getPorts: async () => [fake.port], requestPort: async () => (asked += 1, fake.port) };
        const { handlers } = recorder();
        const ports = serialPorts(host, handlers);
        expect(await ports.open('s', 9600, false, { vendor: 1, product: 2 })).toEqual({ opened: false, reason: null });
        expect(await ports.open('s', 9600, false, { vendor: 0x2341, product: 0x43 })).toEqual({ opened: true });
        expect(asked).toBe(0);
        expect(await ports.open('u', 9600, true)).toEqual({ opened: false, reason: 'That port is open for another shape already' });
        expect(ports.openIds()).toEqual(['s']);
    });

    it('tells when a port stops sending, as one unplugged does', async () => {
        const fake = fakePort();
        const host: SerialHost = { getPorts: async () => [], requestPort: async () => fake.port };
        const { events, handlers } = recorder();
        const ports = serialPorts(host, handlers);
        await ports.open('s', 9600, true);
        fake.end();
        await settle();
        await settle();
        expect(events.at(-1)).toBe('s closed The port stopped sending');
        expect(ports.isOpen('s')).toBe(false);
    });

    it('opens nothing when the person chooses no port', async () => {
        const host: SerialHost = { getPorts: async () => [], requestPort: async () => Promise.reject(new Error('No port selected')) };
        const { events, handlers } = recorder();
        const ports = serialPorts(host, handlers);
        expect(await ports.open('s', 9600, true)).toEqual({ opened: false, reason: null });
        expect(events).toEqual([]);
    });
});
