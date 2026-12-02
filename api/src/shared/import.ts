/**
 * Import and export file (docs/SPEC.md section 12): one format for both, `schemaVersion: 1`. An import is fully
 * checked here before anything is written: version, ids, enums, unique ids, symmetric couples, parents that are
 * adults. Documents carry no `eventId` / `updatedAt` / `updatedBy` / `deletedAt`: the server fills them.
 *
 * This file imports only shared code: it is compiled by both the API and the app (`@shared/import`).
 */
import { BUDGET_DEFAULTS, BUDGET_FIELD_READERS, budgetConsistencyIssues, MAX_AMOUNT } from './budgets.js';
import type { Issue } from './errors.js';
import { GROUP_PATCH_READERS, linksReader } from './groups.js';
import {
  byOrder,
  docId,
  flag,
  GUEST_PATCH_READERS,
  integerIn,
  isActive,
  isoDate,
  isPlainObject,
  isStaff,
  listOf,
  MAX_AFFINITY_LEVEL,
  money,
  oneOf,
  optional,
  optionalText,
  readRecord,
  requiredText,
  sanitizePatch,
  withDefault,
  withDefaults,
} from './guests.js';
import type { FieldReaders } from './guests.js';
import { HEADCOUNT_BASES, isDocId, TABLE_LAYOUTS, WILDCARD_MODES } from './models.js';
import type { AffinityGroup, BaseDoc, Budget, EventDoc, Guest, Id, IsoDateTime, PartyTable, Task } from './models.js';
import { MAX_TABLE_CAPACITY, TABLE_FIELD_READERS } from './seating.js';
import { TASK_FIELD_READERS } from './tasks.js';

export const SCHEMA_VERSION = 1;
/** Written on export; any string is accepted on import (older files used another name). */
export const EXPORT_APP = 'birthday-planner';

export const MAX_IMPORT_ITEMS = { guests: 1000, budgets: 200, tasks: 500, tables: 200, groups: 300 } as const;
export type ImportCollection = keyof typeof MAX_IMPORT_ITEMS;

export const MAX_EVENT_NAME = 100;
export const MAX_VENUE_NOTE = 500;
export const MAX_AFFINITY_LABEL = 40;
export const MAX_TABLES = 200;

/** A document as the file carries it: its id and fields, without the server's bookkeeping. */
export type PortableDoc<T extends BaseDoc> = Omit<T, Exclude<keyof BaseDoc, 'id'>>;
export type EventSettings = Omit<EventDoc, keyof BaseDoc>;

/** Settings of a new event (and of an event the file does not describe in full). */
export const DEFAULT_EVENT_SETTINGS: Omit<
  EventSettings,
  'name' | 'date' | 'venueNote' | 'plannedBudget' | 'maxTables'
> = {
  headcountBasis: 'confirmedAndPending',
  affinityLabels: [],
  tableLayout: 'separate',
  wildcardMode: 'fill-then-group',
  defaultTableCapacity: 10,
  tableCapacityConfirmed: false,
  infantTakesSeat: true,
};

export const EVENT_FIELD_READERS: FieldReaders<EventSettings> = {
  name: requiredText(MAX_EVENT_NAME),
  date: optional(isoDate),
  venueNote: optionalText(MAX_VENUE_NOTE),
  headcountBasis: oneOf(HEADCOUNT_BASES),
  plannedBudget: optional(money(MAX_AMOUNT)),
  affinityLabels: listOf(requiredText(MAX_AFFINITY_LABEL), MAX_AFFINITY_LEVEL),
  tableLayout: oneOf(TABLE_LAYOUTS),
  wildcardMode: oneOf(WILDCARD_MODES),
  defaultTableCapacity: integerIn(1, MAX_TABLE_CAPACITY),
  tableCapacityConfirmed: flag,
  infantTakesSeat: flag,
  maxTables: optional(integerIn(1, MAX_TABLES)),
};

/** Readers of one item of each collection; `position` (1-based) is the default `order`. */
const ITEM_READERS = {
  guests: (position: number): FieldReaders<PortableDoc<Guest>> => ({
    id: docId,
    ...withDefaults(GUEST_PATCH_READERS, { order: position, affinityLevels: [] }),
    partnerId: optional(docId),
  }),
  budgets: (): FieldReaders<PortableDoc<Budget>> => ({
    id: docId,
    ...withDefaults(BUDGET_FIELD_READERS, BUDGET_DEFAULTS),
  }),
  tasks: (position: number): FieldReaders<PortableDoc<Task>> => ({
    id: docId,
    ...withDefaults(TASK_FIELD_READERS, { order: position, dueDate: null, assignee: null, done: false }),
  }),
  tables: (position: number): FieldReaders<PortableDoc<PartyTable>> => ({
    id: docId,
    ...TABLE_FIELD_READERS,
    capacity: withDefault(TABLE_FIELD_READERS.capacity, DEFAULT_EVENT_SETTINGS.defaultTableCapacity),
    order: withDefault(TABLE_FIELD_READERS.order, position),
  }),
  groups: (position: number): FieldReaders<PortableDoc<AffinityGroup>> => ({
    id: docId,
    ...withDefaults(GROUP_PATCH_READERS, { order: position }),
    links: withDefault(linksReader, []),
  }),
};

export interface ImportData {
  /** Only the settings the file gives (null or missing fields are left out, so a merge never clears them). */
  event: Partial<EventSettings>;
  guests: PortableDoc<Guest>[];
  budgets: PortableDoc<Budget>[];
  tasks: PortableDoc<Task>[];
  tables: PortableDoc<PartyTable>[];
  /** Affinity families ("Família" boxes); missing in older files. */
  groups: PortableDoc<AffinityGroup>[];
}

/** For the confirmation screen ("62 guests, 2 budgets"). */
export interface ImportSummary {
  /** Guests without staff. */
  guests: number;
  staff: number;
  budgets: number;
  tasks: number;
  tables: number;
  groups: number;
}

export interface ImportResult {
  /** true when `issues` is empty: `data` and `summary` are then set. */
  ok: boolean;
  data: ImportData | null;
  /** Anything that refuses the file. */
  issues: Issue[];
  /** Fixed on the way in (the import still goes ahead). */
  warnings: Issue[];
  summary: ImportSummary | null;
}

export interface ExportFile extends ImportData {
  app: string;
  schemaVersion: typeof SCHEMA_VERSION;
  exportedAt: IsoDateTime;
  event: PortableDoc<EventDoc>;
}

// ---------------------------------------------------------------------------------------------------------------
// Import
// ---------------------------------------------------------------------------------------------------------------

const refused = (issues: Issue[]): ImportResult => ({ ok: false, data: null, issues, warnings: [], summary: null });

/** How an item is named in messages: its id when it has a valid one, else its position. */
const itemLabel = (item: Record<string, unknown>, position: number): string =>
  isDocId(item['id']) ? item['id'] : `#${position}`;

/** Checks an import file (already parsed from JSON) and answers clean documents, issues, warnings and a summary. */
export function validateImport(file: unknown): ImportResult {
  if (!isPlainObject(file)) {
    return refused([{ code: 'import-not-object' }]);
  }
  const envelope = envelopeIssues(file);
  if (envelope.length > 0) {
    return refused(envelope);
  }
  const warnings: Issue[] = [];
  const issues: Issue[] = [];
  const event = readEvent(file['event'], issues);
  const guests = readCollection(file, 'guests', ITEM_READERS.guests, issues, (item, position) =>
    dropParentsOfStaff(item, position, warnings)
  );
  const budgets = readCollection(file, 'budgets', ITEM_READERS.budgets, issues);
  const tasks = readCollection(file, 'tasks', ITEM_READERS.tasks, issues);
  const tables = readCollection(file, 'tables', ITEM_READERS.tables, issues);
  const groups = readCollection(file, 'groups', ITEM_READERS.groups, issues);
  if (issues.length > 0) {
    // Links are checked only between items that read cleanly, so one bad item does not cascade.
    return { ok: false, data: null, issues, warnings, summary: null };
  }
  issues.push(
    ...duplicateIdIssues('guests', guests),
    ...duplicateIdIssues('budgets', budgets),
    ...duplicateIdIssues('tasks', tasks),
    ...duplicateIdIssues('tables', tables),
    ...duplicateIdIssues('groups', groups),
    ...groupLinkIssues(groups),
    ...partnerIssues(guests),
    ...parentIssues(guests),
    ...budgetIssues(budgets)
  );
  if (issues.length > 0) {
    return { ok: false, data: null, issues, warnings, summary: null };
  }
  const pinnedGuests = dropInvalidGroups(dropMissingTablePins(guests, tables, warnings), groups, warnings);
  return {
    ok: true,
    data: { event, guests: pinnedGuests, budgets, tasks, tables, groups },
    issues: [],
    warnings,
    summary: {
      guests: guests.filter(guest => !isStaff(guest)).length,
      staff: guests.filter(isStaff).length,
      budgets: budgets.length,
      tasks: tasks.length,
      tables: tables.length,
      groups: groups.length,
    },
  };
}

function envelopeIssues(file: Record<string, unknown>): Issue[] {
  const version = file['schemaVersion'];
  if (version !== SCHEMA_VERSION) {
    return [{ code: 'import-schema-version', params: { version: typeof version === 'number' ? version : '?' } }];
  }
  if (file['app'] !== undefined && typeof file['app'] !== 'string') {
    return [{ code: 'import-not-object' }];
  }
  return [];
}

/** Read as a patch; null values are left out so importing a minimal event block never clears a setting. */
function readEvent(raw: unknown, issues: Issue[]): Partial<EventSettings> {
  if (raw === undefined) {
    return {};
  }
  if (!isPlainObject(raw)) {
    issues.push({ code: 'field-invalid', params: { field: 'event' } });
    return {};
  }
  const given = Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== null));
  const { patch, issues: found } = sanitizePatch(given, EVENT_FIELD_READERS);
  issues.push(...found.map(issue => withFieldPrefix(issue, 'event.')));
  return Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
}

const withFieldPrefix = (issue: Issue, prefix: string): Issue =>
  issue.params && typeof issue.params['field'] === 'string'
    ? { ...issue, params: { ...issue.params, field: `${prefix}${issue.params['field']}` } }
    : issue;

type PrepareItem = (item: Record<string, unknown>, position: number) => Record<string, unknown>;

/** A missing collection is empty; each item is read with the readers for its position (1-based). */
function readCollection<T>(
  file: Record<string, unknown>,
  collection: ImportCollection,
  readersAt: (position: number) => FieldReaders<T>,
  issues: Issue[],
  prepare: PrepareItem = item => item
): T[] {
  const raw = file[collection] ?? [];
  if (!Array.isArray(raw)) {
    issues.push({ code: 'import-list-invalid', params: { collection } });
    return [];
  }
  const max = MAX_IMPORT_ITEMS[collection];
  if (raw.length > max) {
    issues.push({ code: 'import-too-many', params: { collection, max } });
    return [];
  }
  return raw.flatMap((item: unknown, index): T[] => {
    const position = index + 1;
    const field = `${collection}[${index}]`;
    if (!isPlainObject(item)) {
      issues.push({ code: 'field-invalid', params: { field } });
      return [];
    }
    const read = readRecord(prepare(item, position), readersAt(position), `${field}.`);
    if (!read.ok) {
      issues.push(...read.issues);
      return [];
    }
    return [read.value];
  });
}

/** The crew has no parents: on staff the field is dropped with a warning (real lists have had it). */
function dropParentsOfStaff(
  item: Record<string, unknown>,
  position: number,
  warnings: Issue[]
): Record<string, unknown> {
  if (item['ageGroup'] !== 'staff' || !Object.hasOwn(item, 'parentIds')) {
    return item;
  }
  const { parentIds, ...rest } = item;
  if (Array.isArray(parentIds) && parentIds.length > 0) {
    warnings.push({ code: 'import-parents-ignored', params: { id: itemLabel(item, position) } });
  }
  return rest;
}

function duplicateIdIssues(collection: ImportCollection, docs: readonly { id: Id }[]): Issue[] {
  const seen = new Set<Id>();
  const repeated = new Set<Id>();
  for (const { id } of docs) {
    if (seen.has(id)) {
      repeated.add(id);
    }
    seen.add(id);
  }
  return [...repeated].map((id): Issue => ({ code: 'import-duplicate-id', params: { id, collection } }));
}

/** Every partner exists, is an adult, is not the guest, and points back. */
function partnerIssues(guests: readonly PortableDoc<Guest>[]): Issue[] {
  const byId = new Map(guests.map(guest => [guest.id, guest]));
  return guests.flatMap((guest): Issue[] => {
    if (guest.partnerId === undefined) {
      return [];
    }
    const partner = byId.get(guest.partnerId);
    const params = { id: guest.id, partnerId: guest.partnerId };
    if (!partner) {
      return [{ code: 'import-partner-missing', params }];
    }
    if (partner.id === guest.id || guest.ageGroup !== 'adult' || partner.ageGroup !== 'adult') {
      return [{ code: 'guest-partner-invalid', params }];
    }
    return partner.partnerId === guest.id ? [] : [{ code: 'import-partner-not-mutual', params }];
  });
}

/** Every parent is another adult in the file, not the guest's partner, and not listing the guest as its parent. */
function parentIssues(guests: readonly PortableDoc<Guest>[]): Issue[] {
  const byId = new Map(guests.map(guest => [guest.id, guest]));
  const invalid = (guest: PortableDoc<Guest>, parentId: Id): boolean => {
    const parent = byId.get(parentId);
    return (
      !parent ||
      parent.id === guest.id ||
      parent.ageGroup !== 'adult' ||
      guest.partnerId === parent.id ||
      (parent.parentIds ?? []).includes(guest.id)
    );
  };
  return guests.flatMap(guest =>
    (guest.parentIds ?? [])
      .filter(parentId => invalid(guest, parentId))
      .map((parentId): Issue => ({ code: 'import-parent-invalid', params: { id: guest.id, parentId } }))
  );
}

/** Rules across fields of each budget, and one chosen option per category. */
function budgetIssues(budgets: readonly PortableDoc<Budget>[]): Issue[] {
  const perBudget = budgets.flatMap(budget =>
    budgetConsistencyIssues(budget).map((issue): Issue => ({ ...issue, params: { ...issue.params, id: budget.id } }))
  );
  const chosen = budgets.filter(budget => budget.status === 'chosen').map(budget => budget.category);
  const repeated = [...new Set(chosen.filter((category, index) => chosen.indexOf(category) !== index))];
  return [
    ...perBudget,
    ...repeated.map((category): Issue => ({ code: 'import-chosen-repeated', params: { category } })),
  ];
}

/** Every line points at another family of the file, which shows the same line (same kind) back. */
function groupLinkIssues(groups: readonly PortableDoc<AffinityGroup>[]): Issue[] {
  const byId = new Map(groups.map(group => [group.id, group]));
  return groups.flatMap(group =>
    group.links.flatMap((link): Issue[] => {
      const other = byId.get(link.groupId);
      const params = { id: group.id, groupId: link.groupId };
      if (!other || other.id === group.id) {
        return [{ code: 'import-group-link-invalid', params }];
      }
      const back = other.links.find(candidate => candidate.groupId === group.id);
      return back?.kind === link.kind ? [] : [{ code: 'import-group-link-not-mutual', params }];
    })
  );
}

/** A family box that is not in the file is dropped with a warning. */
function dropInvalidGroups(
  guests: PortableDoc<Guest>[],
  groups: readonly PortableDoc<AffinityGroup>[],
  warnings: Issue[]
): PortableDoc<Guest>[] {
  const groupIds = new Set(groups.map(group => group.id));
  return guests.map(guest => {
    if (guest.groupId === undefined || groupIds.has(guest.groupId)) {
      return guest;
    }
    warnings.push({ code: 'import-group-ignored', params: { id: guest.id, groupId: guest.groupId } });
    const { groupId: _groupId, ...outside } = guest;
    return outside;
  });
}

/** A pin to a table that is not in the file is dropped with a warning (seating is automatic anyway). */
function dropMissingTablePins(
  guests: PortableDoc<Guest>[],
  tables: readonly PortableDoc<PartyTable>[],
  warnings: Issue[]
): PortableDoc<Guest>[] {
  const tableIds = new Set(tables.map(table => table.id));
  return guests.map(guest => {
    if (guest.tableId === undefined || tableIds.has(guest.tableId)) {
      return guest;
    }
    warnings.push({ code: 'import-table-ignored', params: { id: guest.id, tableId: guest.tableId } });
    const { tableId: _tableId, tableLocked: _tableLocked, ...unpinned } = guest;
    return unpinned;
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------------------------------------------

/** Only the fields the format knows (server bookkeeping such as merge metadata never leaves). */
function portable<T extends object>(doc: T, readers: object): T {
  const keys = new Set(['id', ...Object.keys(readers)]);
  const source: Partial<Record<string, unknown>> = doc;
  return Object.fromEntries([...keys].filter(key => source[key] !== undefined).map(key => [key, source[key]])) as T;
}

const activeByOrder = <T extends BaseDoc & { order: number }>(docs: readonly T[]): T[] =>
  docs.filter(isActive).sort(byOrder);

export interface ExportInput {
  event: EventDoc;
  guests: readonly Guest[];
  budgets: readonly Budget[];
  tasks: readonly Task[];
  tables: readonly PartyTable[];
  groups: readonly AffinityGroup[];
  /** Server clock. */
  exportedAt: IsoDateTime;
}

/** The backup / export file: active documents only, in list order, in the import format. */
export function buildExport(input: ExportInput): ExportFile {
  return {
    app: EXPORT_APP,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: input.exportedAt,
    event: portable(input.event, EVENT_FIELD_READERS),
    guests: activeByOrder(input.guests).map(guest => portable(guest, ITEM_READERS.guests(0))),
    budgets: input.budgets.filter(isActive).map(budget => portable(budget, ITEM_READERS.budgets())),
    tasks: activeByOrder(input.tasks).map(task => portable(task, ITEM_READERS.tasks(0))),
    tables: activeByOrder(input.tables).map(table => portable(table, ITEM_READERS.tables(0))),
    groups: activeByOrder(input.groups).map(group => portable(group, ITEM_READERS.groups(0))),
  };
}
