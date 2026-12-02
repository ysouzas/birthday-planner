import { describe, expect, it } from 'vitest';

import { BUDGET_DEFAULTS } from '../../src/shared/budgets.js';
import { buildExport, DEFAULT_EVENT_SETTINGS, MAX_IMPORT_ITEMS, validateImport } from '../../src/shared/import.js';
import type { AffinityGroup, Budget, EventDoc, Guest, PartyTable, Task } from '../../src/shared/models.js';

/** A small file in the format of spec section 12 (placeholder names only). */
function sampleFile(): Record<string, unknown> & {
  guests: Record<string, unknown>[];
  budgets: Record<string, unknown>[];
} {
  return {
    app: 'some-older-planner',
    schemaVersion: 1,
    exportedAt: '2026-12-02T10:00:00.000Z',
    event: { id: 'party-1', name: 'Festa de 1 ano', date: null, headcountBasis: 'confirmedAndPending' },
    guests: [
      {
        id: 'g01',
        order: 1,
        name: 'Guest A',
        ageGroup: 'adult',
        rsvp: 'confirmed',
        partnerId: 'g02',
        affinityLevels: [1],
      },
      {
        id: 'g02',
        order: 2,
        name: 'Guest B',
        ageGroup: 'adult',
        rsvp: 'pending',
        partnerId: 'g01',
        affinityLevels: [2, 1],
      },
      { id: 'g03', order: 3, name: 'Child C', ageGroup: 'child', rsvp: 'pending', parentIds: ['g01', 'g02'] },
      { id: 'g04', order: 4, name: 'Baby D', ageGroup: 'infant', rsvp: 'pending', parentIds: ['g02'] },
      { id: 'g05', order: 5, name: 'Photographer E', ageGroup: 'staff', rsvp: 'confirmed', affinityLevels: [] },
      { id: 'g06', order: 6, name: 'Guest F', ageGroup: 'adult', rsvp: 'confirmed', parentIds: ['g01'] },
    ],
    budgets: [
      {
        id: 'b-venue-a-1',
        category: 'venue',
        vendor: 'Venue A',
        title: 'Served menu · Option I',
        status: 'received',
        pricingMode: 'perPerson',
        priceTiers: [{ fromAdults: 50, adultPrice: 54 }],
        childPrice: 18,
        staffPrice: 18,
        infantFree: true,
        minAdults: 50,
        fixedAmount: null,
        fixedItems: [{ id: 'b-venue-a-1-x1', description: 'Extra hour', amount: 150, optional: true, included: false }],
        vatPercent: 15,
        pricesIncludeVat: false,
        payments: [
          { id: 'b-venue-a-1-p1', description: 'Deposit', amount: 575, dueDate: null, paidAt: null, isDeposit: true },
          { id: 'b-venue-a-1-p2', description: 'Rest', amount: null, dueDate: null, paidAt: null, isDeposit: false },
        ],
        contact: { name: '', phone: '', email: '', website: '', address: '' },
        includes: ['Venue for 5 h'],
        excludes: ['Cake'],
        notes: '',
        validUntil: '2027-01-31',
      },
    ],
    tasks: [],
    tables: [],
  };
}

const codes = (issues: { code: string }[]) => issues.map(issue => issue.code);

describe('validateImport', () => {
  it('accepts a valid file and summarizes it', () => {
    const result = validateImport(sampleFile());
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.summary).toEqual({ guests: 5, staff: 1, budgets: 1, tasks: 0, tables: 0, groups: 0 });
    expect(result.data?.event).toEqual({ name: 'Festa de 1 ano', headcountBasis: 'confirmedAndPending' });
  });

  it('keeps the parents of an adult child', () => {
    const result = validateImport(sampleFile());
    expect(result.warnings).toEqual([]);
    expect(result.data?.guests.find(g => g.id === 'g06')?.parentIds).toEqual(['g01']);
  });

  it('drops parentIds of the crew with a warning instead of failing', () => {
    const file = sampleFile();
    file.guests[4] = { ...file.guests[4], parentIds: ['g01'] };
    const result = validateImport(file);
    expect(result.warnings).toEqual([{ code: 'import-parents-ignored', params: { id: 'g05' } }]);
    expect(result.data?.guests.find(g => g.id === 'g05')).not.toHaveProperty('parentIds');
  });

  it('fills missing affinity levels with [] and sorts them', () => {
    const guests = validateImport(sampleFile()).data?.guests ?? [];
    expect(guests.find(g => g.id === 'g04')?.affinityLevels).toEqual([]);
    expect(guests.find(g => g.id === 'g02')?.affinityLevels).toEqual([1, 2]);
  });

  it('fills budget defaults and missing collections', () => {
    const file = sampleFile();
    file.budgets = [
      {
        id: 'b-cake',
        category: 'cake',
        vendor: 'Bakery A',
        title: 'Cake',
        status: 'received',
        pricingMode: 'fixed',
        fixedAmount: 180,
      },
    ];
    delete file['tasks'];
    delete file['tables'];
    const result = validateImport(file);
    expect(result.ok).toBe(true);
    expect(result.data?.budgets[0]).toEqual({
      ...BUDGET_DEFAULTS,
      id: 'b-cake',
      category: 'cake',
      vendor: 'Bakery A',
      title: 'Cake',
      status: 'received',
      pricingMode: 'fixed',
      fixedAmount: 180,
    });
    expect(result.data?.tasks).toEqual([]);
    expect(result.data?.groups).toEqual([]);
  });

  it('reads family boxes with their lines, and older files with levels still import', () => {
    const file = sampleFile();
    file['groups'] = [
      { id: 'f1', name: 'Família A', links: [{ groupId: 'f2', kind: 'friends' }], position: { x: 10, y: 20 } },
      { id: 'f2', name: 'Família B', order: 5, links: [{ groupId: 'f1', kind: 'friends' }] },
    ];
    file.guests[0] = { ...file.guests[0], groupId: 'f1' };
    const result = validateImport(file);
    expect(result.issues).toEqual([]);
    expect(result.summary?.groups).toBe(2);
    expect(result.data?.groups).toEqual([
      {
        id: 'f1',
        name: 'Família A',
        order: 1,
        position: { x: 10, y: 20 },
        links: [{ groupId: 'f2', kind: 'friends' }],
      },
      { id: 'f2', name: 'Família B', order: 5, links: [{ groupId: 'f1', kind: 'friends' }] },
    ]);
    expect(result.data?.guests[0]).toMatchObject({ groupId: 'f1', affinityLevels: [1] });
  });

  it('lines point at another box of the file that shows the same line back', () => {
    const file = sampleFile();
    file['groups'] = [
      { id: 'f1', name: 'Família A', links: [{ groupId: 'f2', kind: 'friends' }] },
      { id: 'f2', name: 'Família B', links: [{ groupId: 'f1', kind: 'acquaintances' }] },
      { id: 'f3', name: 'Família C', links: [{ groupId: 'f9', kind: 'friends' }] },
      { id: 'f4', name: 'Família D', links: [{ groupId: 'f4', kind: 'friends' }] },
    ];
    expect(validateImport(file).issues).toEqual([
      { code: 'import-group-link-not-mutual', params: { id: 'f1', groupId: 'f2' } },
      { code: 'import-group-link-not-mutual', params: { id: 'f2', groupId: 'f1' } },
      { code: 'import-group-link-invalid', params: { id: 'f3', groupId: 'f9' } },
      { code: 'import-group-link-invalid', params: { id: 'f4', groupId: 'f4' } },
    ]);
  });

  it('drops a family box that is not in the file with a warning; the crew may be in a box', () => {
    const file = sampleFile();
    file['groups'] = [{ id: 'f1', name: 'Família A' }];
    file.guests[0] = { ...file.guests[0], groupId: 'f9' };
    file.guests[4] = { ...file.guests[4], groupId: 'f1' };
    const result = validateImport(file);
    expect(result.ok).toBe(true);
    expect(result.warnings).toContainEqual({ code: 'import-group-ignored', params: { id: 'g01', groupId: 'f9' } });
    expect(result.data?.guests.map(guest => guest.groupId ?? null)).toEqual([null, null, null, null, 'f1', null]);
  });

  it('refuses what is not an export', () => {
    expect(codes(validateImport([]).issues)).toEqual(['import-not-object']);
    expect(codes(validateImport({ ...sampleFile(), app: 3 }).issues)).toEqual(['import-not-object']);
    expect(validateImport({ ...sampleFile(), schemaVersion: 2 }).issues).toEqual([
      { code: 'import-schema-version', params: { version: 2 } },
    ]);
    expect(validateImport({ ...sampleFile(), guests: 'x' }).issues).toEqual([
      { code: 'import-list-invalid', params: { collection: 'guests' } },
    ]);
  });

  it('refuses too many items', () => {
    const guests = Array.from({ length: MAX_IMPORT_ITEMS.guests + 1 }, () => ({}));
    expect(validateImport({ ...sampleFile(), guests }).issues).toEqual([
      { code: 'import-too-many', params: { collection: 'guests', max: MAX_IMPORT_ITEMS.guests } },
    ]);
  });

  it('reports invalid ids and enums by path', () => {
    const file = sampleFile();
    file.guests[0] = { ...file.guests[0], id: 'g 01', ageGroup: 'teen' };
    file.budgets[0] = { ...file.budgets[0], status: 'signed' };
    expect(validateImport(file).issues).toEqual([
      { code: 'field-invalid', params: { field: 'guests[0].id' } },
      { code: 'field-invalid', params: { field: 'guests[0].ageGroup' } },
      { code: 'field-invalid', params: { field: 'budgets[0].status' } },
    ]);
  });

  it('refuses repeated ids', () => {
    const file = sampleFile();
    file.guests.push({ ...file.guests[4], order: 7 });
    expect(validateImport(file).issues).toEqual([
      { code: 'import-duplicate-id', params: { id: 'g05', collection: 'guests' } },
    ]);
  });

  it('couples must exist, be adults and point at each other', () => {
    const missing = sampleFile();
    missing.guests[0] = { ...missing.guests[0], partnerId: 'g99' };
    expect(validateImport(missing).issues).toEqual([
      { code: 'import-partner-missing', params: { id: 'g01', partnerId: 'g99' } },
      { code: 'import-partner-not-mutual', params: { id: 'g02', partnerId: 'g01' } },
    ]);
    const oneSided = sampleFile();
    oneSided.guests[5] = { ...oneSided.guests[5], partnerId: 'g01', parentIds: undefined };
    expect(validateImport(oneSided).issues).toEqual([
      { code: 'import-partner-not-mutual', params: { id: 'g06', partnerId: 'g01' } },
    ]);
    const withChild = sampleFile();
    withChild.guests[0] = { ...withChild.guests[0], partnerId: 'g03' };
    expect(codes(validateImport(withChild).issues)).toContain('guest-partner-invalid');
  });

  it("a parent is not the partner, and two guests are not each other's parents", () => {
    const partner = sampleFile();
    partner.guests[0] = { ...partner.guests[0], parentIds: ['g02'] };
    expect(validateImport(partner).issues).toEqual([
      { code: 'import-parent-invalid', params: { id: 'g01', parentId: 'g02' } },
    ]);
    const cycle = sampleFile();
    cycle.guests[0] = { ...cycle.guests[0], parentIds: ['g06'] };
    expect(validateImport(cycle).issues).toEqual([
      { code: 'import-parent-invalid', params: { id: 'g01', parentId: 'g06' } },
      { code: 'import-parent-invalid', params: { id: 'g06', parentId: 'g01' } },
    ]);
  });

  it('parents of a child must be adults in the file', () => {
    const file = sampleFile();
    file.guests[3] = { ...file.guests[3], parentIds: ['g03', 'g99'] };
    expect(validateImport(file).issues).toEqual([
      { code: 'import-parent-invalid', params: { id: 'g04', parentId: 'g03' } },
      { code: 'import-parent-invalid', params: { id: 'g04', parentId: 'g99' } },
    ]);
  });

  it('one chosen budget per category, and the rules of each budget', () => {
    const file = sampleFile();
    const chosen = { ...file.budgets[0], status: 'chosen' };
    file.budgets = [chosen, { ...chosen, id: 'b-venue-a-2', priceTiers: [] }];
    expect(validateImport(file).issues).toEqual([
      { code: 'budget-tier-required', params: { id: 'b-venue-a-2' } },
      { code: 'import-chosen-repeated', params: { category: 'venue' } },
    ]);
  });

  it('drops a pin to a table that is not in the file, with a warning', () => {
    const file = sampleFile();
    file.guests[0] = { ...file.guests[0], tableId: 'tb09', tableLocked: true };
    const result = validateImport(file);
    expect(result.warnings).toContainEqual({ code: 'import-table-ignored', params: { id: 'g01', tableId: 'tb09' } });
    expect(result.data?.guests[0]).not.toHaveProperty('tableId');
    expect(result.data?.guests[0]).not.toHaveProperty('tableLocked');
  });

  it('drops prototype keys anywhere in the file and never echoes raw input in issues', () => {
    const file = sampleFile();
    const hostile: unknown = JSON.parse(
      '{"__proto__":{"polluted":true},"id":"g07","order":7,"name":"Guest G","ageGroup":"adult","rsvp":"pending"}'
    );
    file.guests.push(hostile as Record<string, unknown>);
    file['event'] = JSON.parse('{"__proto__":{"polluted":true},"name":"Party"}');
    const result = validateImport(file);
    expect(result.ok).toBe(true);
    const imported = result.data?.guests.find(g => g.id === 'g07');
    expect(Object.getPrototypeOf(imported)).toBe(Object.prototype);
    expect(Object.keys(result.data?.event ?? {})).toEqual(['name']);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
    const bad = validateImport({ ...sampleFile(), schemaVersion: '<script>' });
    expect(bad.issues).toEqual([{ code: 'import-schema-version', params: { version: '?' } }]);
  });

  it('reports event fields with their path', () => {
    expect(validateImport({ ...sampleFile(), event: { name: 'Party', tableLayout: 'circle' } }).issues).toEqual([
      { code: 'field-invalid', params: { field: 'event.tableLayout' } },
    ]);
  });
});

describe('buildExport', () => {
  const base = { eventId: 'party-1', updatedAt: '2026-11-01T10:00:00.000Z', updatedBy: 'Tester' };
  const event: EventDoc = {
    ...base,
    id: 'party-1',
    name: 'Festa de 1 ano',
    ...DEFAULT_EVENT_SETTINGS,
    plannedBudget: 5500,
  };
  const guests: Guest[] = [
    {
      ...base,
      id: 'g02',
      order: 2,
      name: 'Guest B',
      ageGroup: 'adult',
      rsvp: 'pending',
      partnerId: 'g01',
      affinityLevels: [1],
    },
    {
      ...base,
      id: 'g01',
      order: 1,
      name: 'Guest A',
      ageGroup: 'adult',
      rsvp: 'confirmed',
      partnerId: 'g02',
      affinityLevels: [],
    },
    {
      ...base,
      id: 'g03',
      order: 3,
      name: 'Gone',
      ageGroup: 'adult',
      rsvp: 'confirmed',
      affinityLevels: [],
      deletedAt: '2026-11-02T10:00:00.000Z',
    },
  ];
  const budgets: Budget[] = [
    {
      ...base,
      ...BUDGET_DEFAULTS,
      id: 'b1',
      category: 'cake',
      vendor: 'Bakery A',
      title: 'Cake',
      status: 'chosen',
      pricingMode: 'fixed',
      fixedAmount: 180,
    },
  ];
  const tasks: Task[] = [
    { ...base, id: 't01', title: 'Book the venue', dueDate: null, assignee: null, done: false, order: 1 },
  ];
  const tables: PartyTable[] = [{ ...base, id: 'tb01', name: 'Table 1', capacity: 10, order: 1 }];
  const groups: AffinityGroup[] = [
    { ...base, id: 'f2', name: 'Família B', order: 2, links: [{ groupId: 'f1', kind: 'acquaintances' }] },
    {
      ...base,
      id: 'f1',
      name: 'Família A',
      order: 1,
      position: { x: 0, y: 40 },
      links: [{ groupId: 'f2', kind: 'acquaintances' }],
    },
    { ...base, id: 'f3', name: 'Gone', order: 3, links: [], deletedAt: '2026-11-02T10:00:00.000Z' },
  ];

  it('writes the import format: active docs by order, no server fields', () => {
    const withMeta = { ...guests[0], fieldUpdatedAt: { name: 'x' } } as Guest;
    const file = buildExport({
      event,
      guests: [withMeta, ...guests.slice(1)],
      budgets,
      tasks,
      tables,
      groups,
      exportedAt: '2026-12-02T10:00:00.000Z',
    });
    expect(file.groups.map(group => group.id)).toEqual(['f1', 'f2']);
    expect(file.groups[0]).toEqual({
      id: 'f1',
      name: 'Família A',
      order: 1,
      position: { x: 0, y: 40 },
      links: [{ groupId: 'f2', kind: 'acquaintances' }],
    });
    expect(file).toMatchObject({ app: 'birthday-planner', schemaVersion: 1, exportedAt: '2026-12-02T10:00:00.000Z' });
    expect(file.guests.map(g => g.id)).toEqual(['g01', 'g02']);
    expect(file.guests[1]).toEqual({
      id: 'g02',
      order: 2,
      name: 'Guest B',
      ageGroup: 'adult',
      rsvp: 'pending',
      partnerId: 'g01',
      affinityLevels: [1],
    });
    expect(file.event).toEqual({
      id: 'party-1',
      name: 'Festa de 1 ano',
      ...DEFAULT_EVENT_SETTINGS,
      plannedBudget: 5500,
    });
  });

  it('round-trips through validateImport', () => {
    const file = buildExport({
      event,
      guests,
      budgets,
      tasks,
      tables,
      groups,
      exportedAt: '2026-12-02T10:00:00.000Z',
    });
    const result = validateImport(JSON.parse(JSON.stringify(file)));
    expect(result.issues).toEqual([]);
    expect(result.warnings).toEqual([]);
    const { id: _id, ...settings } = file.event;
    expect(result.data).toEqual({
      event: settings,
      guests: file.guests,
      budgets: file.budgets,
      tasks: file.tasks,
      tables: file.tables,
      groups: file.groups,
    });
  });
});
