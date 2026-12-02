/**
 * Fictitious docs and rows for the docs specs. `seedRow` writes a row exactly as the owner's data was imported into
 * Table Storage: `doc` (the whole doc as JSON), `updatedAt` and an optional `deletedAt`, nothing else.
 */
import { seed } from './fake-tables.js';

import type { Caller } from '../../src/app/access/ports.js';
import type { AffinityGroup, Budget, EventDoc, Guest, PartyTable, Task } from '../../src/shared/models.js';

export const EVENT_ID = 'party-1';
export const IMPORTED_AT = '2026-11-30T12:00:00.000Z';

export const TABLE_OF = {
  guest: 'Guests',
  budget: 'Budgets',
  task: 'Tasks',
  table: 'PartyTables',
  group: 'AffinityGroups',
} as const;

const base = { eventId: EVENT_ID, updatedAt: IMPORTED_AT, updatedBy: 'Import' };

export const guest = (id: string, fields: Partial<Guest> = {}): Guest => ({
  ...base,
  id,
  order: 1,
  name: `Guest ${id}`,
  ageGroup: 'adult',
  rsvp: 'pending',
  affinityLevels: [],
  ...fields,
});

export const budget = (id: string, fields: Partial<Budget> = {}): Budget => ({
  ...base,
  id,
  category: 'venue',
  vendor: 'Venue A',
  title: 'Option 1',
  status: 'received',
  pricingMode: 'fixed',
  priceTiers: [],
  childPrice: 0,
  staffPrice: null,
  infantFree: true,
  minAdults: null,
  fixedAmount: 1000,
  fixedItems: [],
  vatPercent: 0,
  pricesIncludeVat: true,
  payments: [],
  contact: { name: '', phone: '', email: '', website: '', address: '' },
  includes: [],
  excludes: [],
  notes: '',
  ...fields,
});

export const task = (id: string, fields: Partial<Task> = {}): Task => ({
  ...base,
  id,
  title: `Task ${id}`,
  dueDate: null,
  assignee: null,
  done: false,
  order: 1,
  ...fields,
});

export const partyTable = (id: string, fields: Partial<PartyTable> = {}): PartyTable => ({
  ...base,
  id,
  name: `Table ${id}`,
  capacity: 10,
  order: 1,
  ...fields,
});

export const affinityGroup = (id: string, fields: Partial<AffinityGroup> = {}): AffinityGroup => ({
  ...base,
  id,
  name: `Família ${id}`,
  order: 1,
  links: [],
  ...fields,
});

export const eventDoc = (fields: Partial<EventDoc> = {}): EventDoc => ({
  ...base,
  id: 'event',
  name: 'Festa de 1 ano',
  headcountBasis: 'confirmedAndPending',
  affinityLabels: [],
  tableLayout: 'separate',
  wildcardMode: 'fill-then-group',
  defaultTableCapacity: 10,
  tableCapacityConfirmed: false,
  infantTakesSeat: true,
  ...fields,
});

/** A row in the production layout (no `fieldUpdatedAt`, no `appliedOps`). */
export function seedRow(table: string, doc: { id: string; updatedAt: string; deletedAt?: string }): void {
  seed(table, {
    partitionKey: EVENT_ID,
    rowKey: doc.id,
    doc: JSON.stringify(doc),
    updatedAt: doc.updatedAt,
    ...(doc.deletedAt && { deletedAt: doc.deletedAt }),
  });
}

export const seedGuest = (doc: Guest) => seedRow(TABLE_OF.guest, doc);
export const seedBudget = (doc: Budget) => seedRow(TABLE_OF.budget, doc);
export const seedEvent = (doc: EventDoc) => seedRow('Meta', doc);
export const seedGroup = (doc: AffinityGroup) => seedRow(TABLE_OF.group, doc);

export const DEVICE_A: Caller = { name: 'Guest A', deviceId: 'dev-a', label: 'Phone', role: 'user' };
export const DEVICE_B: Caller = { name: 'Guest B', deviceId: 'dev-b', label: 'Laptop', role: 'user' };
export const ADMIN: Caller = { name: 'Admin A', deviceId: 'dev-admin', label: 'Phone', role: 'admin' };
