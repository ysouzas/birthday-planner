import { describe, expect, it } from 'vitest';

import {
  clearPartner,
  countsByStatus,
  effectiveLevels,
  effectiveRsvp,
  families,
  guestLinkIssues,
  guestsById,
  headcount,
  levelOptions,
  levelsInUse,
  missingFieldIssues,
  NEW_GUEST_REQUIRED,
  roundMoney,
  sanitizeGuestPatch,
  setPartner,
  takesSeat,
  unlinkGuest,
  validParentIds,
} from '../../src/shared/guests.js';
import type { Guest } from '../../src/shared/models.js';

let nextOrder = 1;
function guest(id: string, fields: Partial<Guest> = {}): Guest {
  return {
    id,
    eventId: 'party-1',
    updatedAt: '2026-11-01T10:00:00.000Z',
    updatedBy: 'Tester',
    order: nextOrder++,
    name: `Guest ${id}`,
    ageGroup: 'adult',
    rsvp: 'confirmed',
    affinityLevels: [],
    ...fields,
  };
}

const child = (id: string, rsvp: Guest['rsvp'], parentIds: string[]) =>
  guest(id, { ageGroup: 'child', rsvp, parentIds });

describe('effectiveRsvp', () => {
  const cases: [string, Guest['rsvp'][], Guest['rsvp'], Guest['rsvp']][] = [
    // [case, parents' rsvp, child's own rsvp, expected]
    ['no parents: own answer', [], 'confirmed', 'confirmed'],
    ['no parents, pending', [], 'pending', 'pending'],
    ['1 parent declined', ['declined'], 'confirmed', 'declined'],
    ['2 parents both declined', ['declined', 'declined'], 'pending', 'declined'],
    ['1 of 2 declined + other pending: own answer', ['declined', 'pending'], 'pending', 'pending'],
    ['1 of 2 declined + other pending, child declined', ['declined', 'pending'], 'declined', 'declined'],
    ['child confirmed + parents pending → pending', ['pending', 'pending'], 'confirmed', 'pending'],
    ['child confirmed + 1 parent declined, other pending → pending', ['declined', 'pending'], 'confirmed', 'pending'],
    ['child confirmed + one parent confirmed → confirmed', ['pending', 'confirmed'], 'confirmed', 'confirmed'],
    ['child declined while parents confirmed → declined', ['confirmed', 'confirmed'], 'declined', 'declined'],
    ['child pending while parent confirmed → pending', ['confirmed'], 'pending', 'pending'],
  ];

  it.each(cases)('%s', (_name, parentRsvps, own, expected) => {
    const parents = parentRsvps.map((rsvp, index) => guest(`p${index}`, { rsvp }));
    const kid = child(
      'k',
      own,
      parents.map(parent => parent.id)
    );
    expect(effectiveRsvp(kid, guestsById([...parents, kid]))).toBe(expected);
  });

  it('infants follow their parents too', () => {
    const parent = guest('p', { rsvp: 'declined' });
    const baby = guest('b', { ageGroup: 'infant', rsvp: 'confirmed', parentIds: ['p'] });
    expect(effectiveRsvp(baby, guestsById([parent, baby]))).toBe('declined');
  });

  it('adults and staff keep their own answer', () => {
    const adult = guest('a', { rsvp: 'pending' });
    const crew = guest('s', { ageGroup: 'staff', rsvp: 'declined' });
    const byId = guestsById([adult, crew]);
    expect(effectiveRsvp(adult, byId)).toBe('pending');
    expect(effectiveRsvp(crew, byId)).toBe('declined');
  });

  it('ignores links to missing or deleted parents', () => {
    const gone = guest('p', { rsvp: 'declined', deletedAt: '2026-11-02T10:00:00.000Z' });
    const kid = child('k', 'confirmed', ['p', 'missing']);
    expect(effectiveRsvp(kid, guestsById([gone, kid]))).toBe('confirmed');
  });
});

describe('effectiveLevels', () => {
  it('an adult has their own levels, sorted', () => {
    const adult = guest('a', { affinityLevels: [2, 1] });
    expect(effectiveLevels(adult, guestsById([adult]))).toEqual({ everyone: false, levels: [1, 2] });
  });

  it('a host is close to everyone, keeping any levels set', () => {
    const host = guest('h', { host: true, affinityLevels: [1] });
    expect(effectiveLevels(host, guestsById([host]))).toEqual({ everyone: true, levels: [1] });
  });

  it('a child follows the union of the parents on the list, ignoring their own', () => {
    const mother = guest('m', { affinityLevels: [1, 3] });
    const father = guest('f', { affinityLevels: [3, 2] });
    const kid = guest('k', { ageGroup: 'infant', parentIds: ['m', 'f', 'gone'], affinityLevels: [4] });
    expect(effectiveLevels(kid, guestsById([mother, father, kid]))).toEqual({ everyone: false, levels: [1, 2, 3] });
  });

  it('a child of a host is close to everyone', () => {
    const host = guest('h', { host: true });
    const kid = guest('k', { ageGroup: 'child', parentIds: ['h'] });
    expect(effectiveLevels(kid, guestsById([host, kid]))).toEqual({ everyone: true, levels: [] });
  });

  it('a child with no parent on the list keeps their own levels', () => {
    const kid = guest('k', { ageGroup: 'child', parentIds: ['gone'], affinityLevels: [2] });
    expect(effectiveLevels(kid, guestsById([kid]))).toEqual({ everyone: false, levels: [2] });
  });

  it('an adult never follows anyone, even with parentIds left over', () => {
    const parent = guest('p', { affinityLevels: [1] });
    const adult = guest('a', { parentIds: ['p'], affinityLevels: [] });
    expect(effectiveLevels(adult, guestsById([parent, adult]))).toEqual({ everyone: false, levels: [] });
  });
});

describe('headcount', () => {
  const list = [
    guest('a1', { rsvp: 'confirmed' }),
    guest('a2', { rsvp: 'pending' }),
    guest('a3', { rsvp: 'declined' }),
    guest('a4', { rsvp: 'confirmed', deletedAt: '2026-11-02T10:00:00.000Z' }),
    child('c1', 'confirmed', ['a1']),
    child('c2', 'confirmed', ['a2']), // parent pending → pending
    child('c3', 'confirmed', ['a3']), // parent declined → declined
    guest('i1', { ageGroup: 'infant', rsvp: 'confirmed', parentIds: ['a1'] }),
    guest('s1', { ageGroup: 'staff', rsvp: 'confirmed' }),
    guest('s2', { ageGroup: 'staff', rsvp: 'pending' }),
  ];

  it('confirmed + pending', () => {
    expect(headcount(list, 'confirmedAndPending')).toEqual({ adults: 2, payingChildren: 2, infants: 1, staff: 2 });
  });

  it('confirmed only (by effective status)', () => {
    expect(headcount(list, 'confirmedOnly')).toEqual({ adults: 1, payingChildren: 1, infants: 1, staff: 1 });
  });

  it('counts by effective status without staff', () => {
    expect(countsByStatus(list)).toEqual({ confirmed: 3, pending: 2, declined: 2 });
  });

  it('the real list shape: 46 adults + 13 paying children + 3 infants, plus 2 staff', () => {
    const adults = Array.from({ length: 46 }, (_, i) => guest(`ad${i}`));
    const kids = Array.from({ length: 13 }, (_, i) => child(`ch${i}`, 'confirmed', [`ad${i}`]));
    const babies = Array.from({ length: 3 }, (_, i) => guest(`in${i}`, { ageGroup: 'infant', parentIds: [`ad${i}`] }));
    const crew = [guest('st1', { ageGroup: 'staff' }), guest('st2', { ageGroup: 'staff' })];
    expect(headcount([...adults, ...kids, ...babies, ...crew], 'confirmedAndPending')).toEqual({
      adults: 46,
      payingChildren: 13,
      infants: 3,
      staff: 2,
    });
  });
});

describe('families', () => {
  it('groups a couple with their children, ordered by list order', () => {
    const solo = guest('solo', { order: 1 });
    const mom = guest('mom', { order: 2, partnerId: 'dad' });
    const dad = guest('dad', { order: 5, partnerId: 'mom' });
    const kid = child('kid', 'confirmed', ['dad', 'mom']);
    kid.order = 3;
    const orphan = child('orphan', 'confirmed', []);
    orphan.order = 0;
    const crew = guest('crew', { ageGroup: 'staff', order: 4 });
    const result = families([dad, kid, solo, crew, mom, orphan]);
    expect(result.map(f => [f.adults.map(g => g.id), f.children.map(g => g.id)])).toEqual([
      [[], ['orphan']],
      [['solo'], []],
      [['mom', 'dad'], ['kid']],
    ]);
  });

  it('a one-sided partner link is not a couple', () => {
    const a = guest('a', { partnerId: 'b' });
    const b = guest('b');
    expect(families([a, b]).map(f => f.adults.length)).toEqual([1, 1]);
  });

  const shape = (list: Guest[]) => families(list).map(f => [f.adults.map(g => g.id), f.children.map(g => g.id)]);

  it("an adult child joins her first parent's family with her partner and her own children", () => {
    const mom = guest('mom', { order: 1, partnerId: 'dad' });
    const dad = guest('dad', { order: 2, partnerId: 'mom' });
    const daughter = guest('daughter', { order: 3, partnerId: 'spouse', parentIds: ['dad', 'mom'] });
    const spouse = guest('spouse', { order: 9, partnerId: 'daughter' });
    const grandchild = guest('grandchild', { order: 4, ageGroup: 'child', parentIds: ['daughter', 'spouse'] });
    const kid = child('kid', 'confirmed', ['mom']);
    kid.order = 5;
    expect(shape([spouse, grandchild, kid, daughter, dad, mom])).toEqual([
      [
        ['mom', 'dad'],
        ['daughter', 'spouse', 'grandchild', 'kid'],
      ],
    ]);
  });

  it('follows a chain of three generations', () => {
    const grandma = guest('grandma', { order: 1 });
    const parent = guest('parent', { order: 2, parentIds: ['grandma'] });
    const grandchild = child('grandchild', 'confirmed', ['parent']);
    expect(shape([grandchild, parent, grandma])).toEqual([[['grandma'], ['parent', 'grandchild']]]);
  });

  it("the partner's parents count when the adult child has none on the list", () => {
    const inLaw = guest('inLaw', { order: 1 });
    const a = guest('a', { order: 2, partnerId: 'b' });
    const b = guest('b', { order: 3, partnerId: 'a', parentIds: ['inLaw'] });
    expect(shape([a, b, inLaw])).toEqual([[['inLaw'], ['a', 'b']]]);
  });

  it('an adult whose parents are not on the list heads her own family', () => {
    const adult = guest('adult', { parentIds: ['gone'] });
    expect(shape([adult])).toEqual([[['adult'], []]]);
  });

  it("a loop of parents (bad data) falls back to each one's own family and does not hang", () => {
    const a = guest('a', { order: 1, parentIds: ['c'] });
    const b = guest('b', { order: 2, parentIds: ['a'] });
    const c = guest('c', { order: 3, parentIds: ['b'] });
    const kid = child('kid', 'confirmed', ['b']);
    kid.order = 4;
    expect(shape([a, b, c, kid])).toEqual([
      [['a'], []],
      [['b'], ['kid']],
      [['c'], []],
    ]);
  });
});

describe('couples', () => {
  it('pairs both sides', () => {
    const byId = guestsById([guest('a'), guest('b')]);
    const { docs, issues } = setPartner('a', 'b', byId);
    expect(issues).toEqual([]);
    expect(docs.map(d => [d.id, d.partnerId])).toEqual([
      ['a', 'b'],
      ['b', 'a'],
    ]);
  });

  it('forming a couple undoes the previous couples of both', () => {
    const byId = guestsById([
      guest('a', { partnerId: 'x' }),
      guest('x', { partnerId: 'a' }),
      guest('b', { partnerId: 'y' }),
      guest('y', { partnerId: 'b' }),
    ]);
    const { docs } = setPartner('a', 'b', byId);
    expect(docs.map(d => [d.id, d.partnerId])).toEqual([
      ['a', 'b'],
      ['b', 'a'],
      ['x', undefined],
      ['y', undefined],
    ]);
    expect('partnerId' in docs[2]).toBe(false);
  });

  it('refuses self, children, staff and unknown guests', () => {
    const byId = guestsById([guest('a'), child('k', 'confirmed', []), guest('s', { ageGroup: 'staff' })]);
    for (const other of ['a', 'k', 's', 'nobody']) {
      expect(setPartner('a', other, byId).issues).toEqual([{ code: 'guest-partner-invalid' }]);
    }
  });

  it('pairing an existing couple changes nothing', () => {
    const byId = guestsById([guest('a', { partnerId: 'b' }), guest('b', { partnerId: 'a' })]);
    expect(setPartner('b', 'a', byId)).toEqual({ docs: [], issues: [] });
  });

  it('clears both sides', () => {
    const byId = guestsById([guest('a', { partnerId: 'b' }), guest('b', { partnerId: 'a' })]);
    expect(clearPartner('a', byId).map(d => [d.id, d.partnerId])).toEqual([
      ['a', undefined],
      ['b', undefined],
    ]);
    expect(clearPartner('nobody', byId)).toEqual([]);
  });

  it('deleting a guest clears every link pointing at it', () => {
    const list = [
      guest('p', { partnerId: 'q' }),
      guest('q', { partnerId: 'p' }),
      child('k', 'confirmed', ['p', 'q']),
      guest('other'),
    ];
    const docs = unlinkGuest('p', list);
    expect(docs.map(d => [d.id, d.partnerId, d.parentIds])).toEqual([
      ['q', undefined, undefined],
      ['k', undefined, ['q']],
    ]);
  });
});

describe('guest patch', () => {
  it('keeps only known fields, trims text and sorts levels', () => {
    const { patch, issues } = sanitizeGuestPatch({
      name: '  Guest A ',
      affinityLevels: [2, 1],
      partnerId: 'x',
      updatedBy: 'Someone',
      phone: null,
    });
    expect(issues).toEqual([]);
    expect(patch).toEqual({ name: 'Guest A', affinityLevels: [1, 2], phone: undefined });
    expect('phone' in patch).toBe(true);
  });

  it('reports types, enums and lengths by field', () => {
    const { issues } = sanitizeGuestPatch({
      name: 'x'.repeat(81),
      ageGroup: 'teen',
      rsvp: 3,
      order: Number.NaN,
      affinityLevels: [1, 1],
      parentIds: ['a', 'b', 'c'],
      tableId: 'bad id',
    });
    expect(issues).toEqual([
      { code: 'field-invalid', params: { field: 'order' } },
      { code: 'field-too-long', params: { field: 'name', max: 80 } },
      { code: 'field-invalid', params: { field: 'ageGroup' } },
      { code: 'field-invalid', params: { field: 'rsvp' } },
      { code: 'field-too-many', params: { field: 'parentIds', max: 2 } },
      { code: 'field-repeated', params: { field: 'affinityLevels' } },
      { code: 'field-invalid', params: { field: 'tableId' } },
    ]);
  });

  it('reads the hosts mark: true, cleared by null, nothing else', () => {
    expect(sanitizeGuestPatch({ host: true }).patch).toEqual({ host: true });
    expect(sanitizeGuestPatch({ host: null }).patch).toEqual({ host: undefined });
    expect(sanitizeGuestPatch({ host: 'yes' }).issues).toEqual([{ code: 'field-invalid', params: { field: 'host' } }]);
  });

  it('reads the own-chair mark of a baby: true, cleared by null, nothing else', () => {
    expect(sanitizeGuestPatch({ needsSeat: true }).patch).toEqual({ needsSeat: true });
    expect(sanitizeGuestPatch({ needsSeat: null }).patch).toEqual({ needsSeat: undefined });
    expect(sanitizeGuestPatch({ needsSeat: 1 }).issues).toEqual([
      { code: 'field-invalid', params: { field: 'needsSeat' } },
    ]);
  });

  it('everyone takes a seat but a baby without their own chair', () => {
    expect(takesSeat({ ageGroup: 'adult' })).toBe(true);
    expect(takesSeat({ ageGroup: 'child' })).toBe(true);
    expect(takesSeat({ ageGroup: 'staff' })).toBe(true);
    expect(takesSeat({ ageGroup: 'infant' })).toBe(false);
    expect(takesSeat({ ageGroup: 'infant', needsSeat: true })).toBe(true);
  });

  it('refuses a body that is not an object', () => {
    expect(sanitizeGuestPatch([]).issues).toEqual([{ code: 'body-not-object' }]);
  });

  it('never copies __proto__ or constructor keys from the body', () => {
    const body: unknown = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"x":1},"name":"Guest A"}');
    const { patch } = sanitizeGuestPatch(body);
    expect(Object.keys(patch)).toEqual(['name']);
    expect(Object.getPrototypeOf(patch)).toBe(Object.prototype);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('a new guest needs name, age group and rsvp', () => {
    expect(missingFieldIssues(sanitizeGuestPatch({ name: 'Guest A' }).patch, NEW_GUEST_REQUIRED)).toEqual([
      { code: 'field-invalid', params: { field: 'ageGroup' } },
      { code: 'field-invalid', params: { field: 'rsvp' } },
    ]);
  });

  it('anyone may be in a family box, the crew too', () => {
    const byId = guestsById([guest('a')]);
    expect(guestLinkIssues(guest('x', { ageGroup: 'staff', groupId: 'f1' }), byId)).toEqual([]);
    expect(guestLinkIssues(guest('x', { groupId: 'f1' }), byId)).toEqual([]);
    expect(sanitizeGuestPatch({ groupId: null }).patch).toEqual({ groupId: undefined });
    expect(sanitizeGuestPatch({ groupId: 'no spaces' }).issues).toEqual([
      { code: 'field-invalid', params: { field: 'groupId' } },
    ]);
  });

  it('parents for anyone but the crew, each another adult', () => {
    const byId = guestsById([guest('a'), guest('b'), child('k', 'confirmed', [])]);
    expect(guestLinkIssues(guest('x', { ageGroup: 'staff', parentIds: ['a'] }), byId)).toEqual([
      { code: 'guest-parents-staff' },
    ]);
    expect(guestLinkIssues(guest('x', { parentIds: ['a', 'b'] }), byId)).toEqual([]);
    expect(guestLinkIssues(child('c', 'confirmed', ['a', 'b']), byId)).toEqual([]);
    expect(guestLinkIssues(child('c', 'confirmed', ['a', 'k', 'zz']), byId)[0]).toEqual({
      code: 'field-too-many',
      params: { field: 'parentIds', max: 2 },
    });
    expect(guestLinkIssues(child('c', 'confirmed', ['k', 'zz']), byId)).toEqual([
      { code: 'guest-parent-invalid', params: { parentId: 'k' } },
      { code: 'guest-parent-invalid', params: { parentId: 'zz' } },
    ]);
  });
});

describe('parent links of adults', () => {
  it('a parent is not the partner', () => {
    const byId = guestsById([guest('a', { partnerId: 'b' }), guest('b', { partnerId: 'a' })]);
    expect(guestLinkIssues(guest('a', { partnerId: 'b', parentIds: ['b'] }), byId)).toEqual([
      { code: 'guest-parent-partner', params: { parentId: 'b' } },
    ]);
  });

  it("two guests are not each other's parents", () => {
    const byId = guestsById([guest('mom', { parentIds: ['x'] }), guest('x')]);
    expect(guestLinkIssues(guest('x', { parentIds: ['mom'] }), byId)).toEqual([
      { code: 'guest-parent-cycle', params: { parentId: 'mom' } },
    ]);
  });

  it('a guest cannot pair with their parent or their child', () => {
    const byId = guestsById([guest('mom'), guest('son', { parentIds: ['mom'] })]);
    expect(setPartner('mom', 'son', byId).issues).toEqual([{ code: 'guest-parent-partner' }]);
    expect(setPartner('son', 'mom', byId).issues).toEqual([{ code: 'guest-parent-partner' }]);
  });

  it('keeps only the valid links, and none for the crew', () => {
    const byId = guestsById([guest('a'), child('k', 'confirmed', []), guest('p', { partnerId: 'x' })]);
    expect(validParentIds(guest('x', { partnerId: 'p', parentIds: ['a', 'k', 'p', 'zz'] }), byId)).toEqual(['a']);
    expect(validParentIds(guest('s', { ageGroup: 'staff', parentIds: ['a'] }), byId)).toEqual([]);
  });

  it('an adult child answers for herself and keeps her own levels', () => {
    const mom = guest('mom', { rsvp: 'declined', affinityLevels: [1], host: true });
    const byId = guestsById([mom]);
    const daughter = guest('d', { rsvp: 'confirmed', affinityLevels: [3], parentIds: ['mom'] });
    expect(effectiveRsvp(daughter, byId)).toBe('confirmed');
    expect(effectiveLevels(daughter, byId)).toEqual({ everyone: false, levels: [3] });
  });
});

describe('levels', () => {
  it('lists the levels in use, ascending, without deleted guests', () => {
    const list = [
      guest('a', { affinityLevels: [3, 1] }),
      guest('b', { affinityLevels: [1] }),
      guest('x', { affinityLevels: [7], deletedAt: '2026-11-02T10:00:00.000Z' }),
    ];
    expect(levelsInUse(list)).toEqual([1, 3]);
  });

  it('offers at least four levels, and always the next one after the highest in use', () => {
    expect(levelOptions([])).toEqual([1, 2, 3, 4]);
    expect(levelOptions([guest('a', { affinityLevels: [3] })])).toEqual([1, 2, 3, 4]);
    expect(levelOptions([guest('a', { affinityLevels: [4] })])).toEqual([1, 2, 3, 4, 5]);
    expect(levelOptions([guest('a', { affinityLevels: [6] })])).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('never offers past the highest level allowed', () => {
    expect(levelOptions([guest('a', { affinityLevels: [20] })])).toHaveLength(20);
  });
});

describe('roundMoney', () => {
  it('rounds to cents without float noise', () => {
    expect(roundMoney(1.005)).toBe(1.01);
    expect(roundMoney(2754 * 0.15)).toBe(413.1);
    expect(roundMoney(0.1 + 0.2)).toBe(0.3);
  });
});
