import { guestLinkEffects } from '@core/guest-links';

import { guestList } from '../helpers/guests';

import type { MutationOp } from '@shared/sync';

const view = new Map(guestList().map(guest => [guest.id, guest]));

const op = (overrides: Partial<MutationOp>): MutationOp => ({
  opId: 'op-1',
  target: 'guest',
  docId: 'a',
  action: 'patch',
  ...overrides,
});

describe('guestLinkEffects', () => {
  it('pairing shows the partner side and unpairs both former partners', () => {
    const docs = guestLinkEffects(view, op({ fields: { partnerId: 'd' } }));
    expect(docs.map(doc => [doc.id, doc.partnerId])).toEqual([
      ['d', 'a'],
      ['b', undefined],
      ['e', undefined],
    ]);
  });

  it('unpairing with null clears the other side', () => {
    expect(guestLinkEffects(view, op({ fields: { partnerId: null } })).map(doc => [doc.id, doc.partnerId])).toEqual([
      ['b', undefined],
    ]);
  });

  it('a delete clears the partner and parent links pointing at the guest', () => {
    const docs = guestLinkEffects(view, op({ action: 'delete' }));
    expect(docs.map(doc => [doc.id, doc.partnerId, doc.parentIds])).toEqual([
      ['b', undefined, undefined],
      ['c', undefined, ['b']],
    ]);
  });

  it('other patches and creates touch nothing else', () => {
    expect(guestLinkEffects(view, op({ fields: { rsvp: 'declined' } }))).toEqual([]);
    expect(guestLinkEffects(view, op({ action: 'put', fields: { name: 'Guest Z' } }))).toEqual([]);
    expect(guestLinkEffects(view, op({ fields: { partnerId: 'c' } }))).toEqual([]);
  });
});
