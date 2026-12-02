import { TestBed } from '@angular/core/testing';

import { GuestsState } from '@core/guests-state';
import { MutationQueue } from '@core/mutation-queue';

import { seedGuests } from '../helpers/guests';
import { useFakeIndexedDb } from '../helpers/sync';

/** The ops waiting in the queue, as `docId action fields`. */
function queued() {
  return TestBed.inject(MutationQueue)
    .ops()
    .map(({ op }) => ({ docId: op.docId, action: op.action, fields: op.fields }));
}

describe('GuestsState', () => {
  useFakeIndexedDb();

  beforeEach(async () => {
    await seedGuests();
  });

  it('puts a new guest at the end of the list', () => {
    expect(TestBed.inject(GuestsState).nextOrder()).toBe(9);
  });

  it('sets the RSVP with a one-field patch', async () => {
    await TestBed.inject(GuestsState).setRsvp('g', 'confirmed');
    expect(queued()).toEqual([{ docId: 'g', action: 'patch', fields: { rsvp: 'confirmed' } }]);
  });

  it('pairs with one op on the edited guest and shows both sides, former partners unpaired', async () => {
    const state = TestBed.inject(GuestsState);
    expect(await state.setPartner('a', 'd')).toEqual([]);
    expect(queued()).toEqual([
      { docId: 'a', action: 'patch', fields: { partnerId: 'd' } },
      // The new couple shares the union of their levels.
      { docId: 'a', action: 'patch', fields: { affinityLevels: [1, 2] } },
      { docId: 'd', action: 'patch', fields: { affinityLevels: [1, 2] } },
    ]);
    expect(state.get('a')?.partnerId).toBe('d');
    expect(state.get('d')?.partnerId).toBe('a');
    expect(state.get('b')?.partnerId).toBeUndefined();
    expect(state.get('e')?.partnerId).toBeUndefined();
  });

  it('refuses a couple the rules do not allow, writing nothing', async () => {
    const state = TestBed.inject(GuestsState);
    expect(await state.setPartner('a', 'c')).toEqual([{ code: 'guest-partner-invalid' }]);
    expect(queued()).toEqual([]);
  });

  it('unpairs with null on the edited guest; the other side shows unpaired too', async () => {
    const state = TestBed.inject(GuestsState);
    await state.clearPartner('a');
    await state.clearPartner('g');
    expect(queued()).toEqual([{ docId: 'a', action: 'patch', fields: { partnerId: null } }]);
    expect(state.get('b')?.partnerId).toBeUndefined();
  });

  it('a pairing after an unpairing reads the cleared links', async () => {
    const state = TestBed.inject(GuestsState);
    await state.clearPartner('a');
    expect(await state.setPartner('a', 'g')).toEqual([]);
    expect(state.get('a')?.partnerId).toBe('g');
    expect(state.get('g')?.partnerId).toBe('a');
  });

  it('a delete is one op; the links to the deleted guest disappear on screen', async () => {
    const state = TestBed.inject(GuestsState);
    await state.remove('a');
    expect(queued()).toEqual([{ docId: 'a', action: 'delete', fields: undefined }]);
    expect(state.get('a')).toBeUndefined();
    expect(state.get('b')?.partnerId).toBeUndefined();
    expect(state.get('c')?.parentIds).toEqual(['b']);
  });

  it('an adult who becomes a child leaves the couple and stops being a parent', async () => {
    const state = TestBed.inject(GuestsState);
    await state.changeAgeGroup('a', 'child');
    expect(queued()).toEqual([
      { docId: 'c', action: 'patch', fields: { parentIds: ['b'] } },
      { docId: 'a', action: 'patch', fields: { ageGroup: 'child', partnerId: null } },
    ]);
    expect(state.get('b')?.partnerId).toBeUndefined();
  });

  it('a child who grows into an adult keeps the parents', async () => {
    await TestBed.inject(GuestsState).changeAgeGroup('c', 'adult');
    expect(queued()).toEqual([{ docId: 'c', action: 'patch', fields: { ageGroup: 'adult' } }]);
  });

  it('someone who joins the crew loses the parents', async () => {
    await TestBed.inject(GuestsState).changeAgeGroup('c', 'staff');
    expect(queued()).toEqual([{ docId: 'c', action: 'patch', fields: { ageGroup: 'staff', parentIds: [] } }]);
  });

  it('a change to the same age group writes nothing', async () => {
    await TestBed.inject(GuestsState).changeAgeGroup('c', 'child');
    expect(queued()).toEqual([]);
  });

  it('levels change on both sides of a couple, one op per doc', async () => {
    const state = TestBed.inject(GuestsState);
    await state.setLevels('a', [2, 1, 2]);
    expect(queued()).toEqual([
      { docId: 'a', action: 'patch', fields: { affinityLevels: [1, 2] } },
      { docId: 'b', action: 'patch', fields: { affinityLevels: [1, 2] } },
    ]);
  });

  it('levels of someone alone change only them, and an unchanged side is skipped', async () => {
    const state = TestBed.inject(GuestsState);
    await state.setLevels('g', [3]);
    await state.setLevels('e', [2]);
    expect(queued()).toEqual([
      { docId: 'g', action: 'patch', fields: { affinityLevels: [3] } },
      { docId: 'e', action: 'patch', fields: { affinityLevels: [2] } },
    ]);
  });

  it('the host mark goes on and off for both sides of a couple', async () => {
    const state = TestBed.inject(GuestsState);
    await state.setHost('a', true);
    expect(state.get('b')?.host).toBe(true);
    await state.setHost('b', false);
    expect(queued()).toEqual([
      { docId: 'a', action: 'patch', fields: { host: true } },
      // Unmarking from the partner's side: the waiting patch of the same field coalesces.
      { docId: 'b', action: 'patch', fields: { host: null } },
      { docId: 'a', action: 'patch', fields: { host: null } },
    ]);
  });

  it('pairing gives both the union of levels and the host mark', async () => {
    const state = TestBed.inject(GuestsState);
    await state.setHost('g', true);
    await state.clearPartner('e');
    await state.setPartner('e', 'g');
    expect(queued().slice(1)).toEqual([
      { docId: 'e', action: 'patch', fields: { partnerId: 'g' } },
      { docId: 'e', action: 'patch', fields: { affinityLevels: [1, 2] } },
      { docId: 'e', action: 'patch', fields: { host: true } },
    ]);
  });
});
