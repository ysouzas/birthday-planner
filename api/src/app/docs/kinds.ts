/**
 * What differs per target: the shared sanitizer of a patch, the readers of a new doc (defaults filled in), the fields
 * it can hold, its trash label, and the rows it lives in.
 */
import { BUDGET_DEFAULTS, BUDGET_FIELD_READERS, sanitizeBudgetPatch } from '../../shared/budgets.js';
import { GROUP_PATCH_READERS, sanitizeGroupPatch } from '../../shared/groups.js';
import { accepted, GUEST_PATCH_READERS, sanitizeGuestPatch, sanitizePatch, withDefaults } from '../../shared/guests.js';
import { DEFAULT_EVENT_SETTINGS, EVENT_FIELD_READERS } from '../../shared/import.js';
import { sanitizeTablePatch, TABLE_FIELD_READERS } from '../../shared/seating.js';
import { EVENT_DOC_ID } from '../../shared/sync.js';
import { sanitizeTaskPatch, TASK_FIELD_READERS } from '../../shared/tasks.js';
import { EPOCH } from './time.js';

import type { Issue } from '../../shared/errors.js';
import type { FieldReader } from '../../shared/guests.js';
import type { EventDoc, Id } from '../../shared/models.js';
import type { MutationTarget } from '../../shared/sync.js';
import type { Fields } from './fields.js';
import type { Doc, DocsDeps, StoredDoc } from './ports.js';

export const MUTATION_TARGETS: readonly MutationTarget[] = ['guest', 'budget', 'task', 'table', 'group', 'event'];

/** Used only when nothing ever named the event (a placeholder, like the app's). */
export const DEFAULT_EVENT_NAME = 'Festa de 1 ano';

type Readers = Record<string, FieldReader<unknown>>;

export interface TargetSpec {
  /** The shared whitelist of a patch. */
  sanitize(fields: unknown): { patch: Fields; issues: Issue[] };
  /** Readers of a whole new doc: required fields refuse a missing value, the others take their default. */
  newDocReaders: Readers;
  /** Every data field the kind can hold (stamped on each write). */
  fields: readonly string[];
  /** A short name for the trash. */
  label(doc: Fields): string;
}

const textOf = (doc: Fields, key: string): string => (typeof doc[key] === 'string' ? doc[key] : '');

const asFields = (result: { patch: object; issues: Issue[] }) => ({
  patch: result.patch as Fields,
  issues: result.issues,
});

export const TARGETS: Record<MutationTarget, TargetSpec> = {
  guest: {
    sanitize: fields => asFields(sanitizeGuestPatch(fields)),
    newDocReaders: withDefaults(GUEST_PATCH_READERS, { order: 0, affinityLevels: [] }),
    fields: [...Object.keys(GUEST_PATCH_READERS), 'partnerId'],
    label: doc => textOf(doc, 'name'),
  },
  budget: {
    sanitize: fields => asFields(sanitizeBudgetPatch(fields)),
    newDocReaders: withDefaults(BUDGET_FIELD_READERS, BUDGET_DEFAULTS),
    fields: Object.keys(BUDGET_FIELD_READERS),
    label: doc => [textOf(doc, 'vendor'), textOf(doc, 'title')].filter(Boolean).join(' · '),
  },
  task: {
    sanitize: fields => asFields(sanitizeTaskPatch(fields)),
    newDocReaders: withDefaults(TASK_FIELD_READERS, { order: 0, dueDate: null, assignee: null, done: false }),
    fields: Object.keys(TASK_FIELD_READERS),
    label: doc => textOf(doc, 'title'),
  },
  table: {
    sanitize: fields => asFields(sanitizeTablePatch(fields)),
    newDocReaders: withDefaults(TABLE_FIELD_READERS, {
      capacity: DEFAULT_EVENT_SETTINGS.defaultTableCapacity,
      order: 0,
    }),
    fields: Object.keys(TABLE_FIELD_READERS),
    label: doc => textOf(doc, 'name'),
  },
  group: {
    sanitize: fields => asFields(sanitizeGroupPatch(fields)),
    // A new box has no lines yet: they are drawn afterwards, both sides at once (`link`).
    newDocReaders: { ...withDefaults(GROUP_PATCH_READERS, { order: 0 }), links: () => accepted([]) },
    fields: [...Object.keys(GROUP_PATCH_READERS), 'links'],
    label: doc => textOf(doc, 'name'),
  },
  event: {
    sanitize: fields => asFields(sanitizePatch(fields, EVENT_FIELD_READERS)),
    newDocReaders: withDefaults(EVENT_FIELD_READERS, DEFAULT_EVENT_SETTINGS),
    fields: Object.keys(EVENT_FIELD_READERS),
    label: doc => textOf(doc, 'name'),
  },
};

/** Where the rows of a target live: a kind's table, or the single event row. */
export interface RowStore {
  get(id: Id): Promise<StoredDoc | null>;
  write(rows: readonly StoredDoc[]): Promise<boolean>;
}

export function storeOf(deps: DocsDeps, target: MutationTarget): RowStore {
  if (target !== 'event') {
    return deps.docs[target];
  }
  return {
    get: async () => deps.event.get(),
    write: async rows => {
      const [row, ...others] = rows;
      // Event changes never touch another row.
      return row !== undefined && others.length === 0 && deps.event.write(row as StoredDoc<EventDoc>);
    },
  };
}

/** The event before anything was saved: defaults and the placeholder name. */
export const defaultEvent = (eventId: string): EventDoc => ({
  id: EVENT_DOC_ID,
  eventId,
  updatedAt: EPOCH,
  updatedBy: '',
  name: DEFAULT_EVENT_NAME,
  ...DEFAULT_EVENT_SETTINGS,
});

export const isDeleted = (doc: Doc): boolean => doc.deletedAt !== undefined;
