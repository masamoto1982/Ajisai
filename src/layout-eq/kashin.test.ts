import { describe, expect, it } from 'vitest';
import { newCard, newSheet, setCardText, type Card, type Sheet } from './card-model';
import { connectionsOf, formulaParts } from './kashin';

let ids = 0;
const makeId = (): string => `k${(ids += 1)}`;
const shape = (sheet: Sheet, name: string, text = ''): Card => {
    const card = newCard(sheet.cards, makeId());
    card.name = name;
    if (text) setCardText(card, text);
    sheet.cards.push(card);
    return card;
};
// Every word that is not a number or an upper-case Word is a name.
const read = (text: string): string[] => text.split(/\s+/u).filter((word) => /^[a-z][\w.]*$/iu.test(word) && word !== word.toUpperCase());

describe('connections', () => {
    it('finds what a shape reads, what reads it, what it drives and what drives it, across sheets', () => {
        const one = newSheet([], makeId, true);
        const two = newSheet([one], makeId, true);
        const price = shape(one, 'price', '3');
        const qty = shape(one, 'qty', '4');
        const total = shape(one, 'total', 'price qty MUL');
        const far = shape(two, 'far', `${one.name}.total 2 MUL`);
        total.effects = [{ target: far.id, item: 'fill', when: "'red'" }];
        const all = connectionsOf([one, two], read);
        expect([...all.get(total.id)!.reads]).toEqual([price.id, qty.id]);
        expect([...all.get(total.id)!.readBy]).toEqual([far.id]);
        expect([...all.get(total.id)!.drives]).toEqual([far.id]);
        expect([...all.get(far.id)!.drivenBy]).toEqual([total.id]);
        expect([...all.get(price.id)!.readBy]).toEqual([total.id]);
    });
});

describe('a formula shown with its names as 仮身', () => {
    it('cuts out each name, the longest first, never inside quotes or another word', () => {
        expect(formulaParts("price qty MUL 'price' prices", ['price', 'qty'])).toEqual([
            { name: 'price', written: 'price' }, { text: ' ' }, { name: 'qty', written: 'qty' }, { text: " MUL 'price' prices" }
        ]);
        expect(formulaParts('Sheet2.price price', ['price', 'Sheet2.price'])).toEqual([
            { name: 'Sheet2.price', written: 'Sheet2.price' }, { text: ' ' }, { name: 'price', written: 'price' }
        ]);
        // A field read after a name stays text.
        expect(formulaParts('game.over', ['game'])).toEqual([{ name: 'game', written: 'game' }, { text: '.over' }]);
    });
});
