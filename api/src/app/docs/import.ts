/**
 * Import and export (docs/SPEC.md section 12), admin only. The file is checked whole by the shared `validateImport`
 * before anything is written. `merge` upserts by id and repairs links of docs the file does not name; `replace`
 * also moves every doc the file does not name to the trash (restorable for TRASH_DAYS). A dry run answers the same
 * counts without writing, for the confirmation screen.
 */
import { isActive, validParentIds } from '../../shared/guests.js';
import { buildExport, validateImport } from '../../shared/import.js';
import { EVENT_DOC_ID } from '../../shared/sync.js';
import { refuse } from '../errors.js';
import { fieldsOf, sameData } from './fields.js';
import { DEFAULT_EVENT_NAME, defaultEvent, isDeleted } from './kinds.js';
import { writtenRow } from './rows.js';
import { isoAt } from './time.js';
import { MAX_ATTEMPTS, trashEntry, writeContext } from './trash.js';

import type { Issue } from '../../shared/errors.js';
import type { ExportFile, ImportData, ImportSummary } from '../../shared/import.js';
import type { AffinityGroup, Budget, DocKind, EventDoc, Guest, Id } from '../../shared/models.js';
import type { AnyDoc } from '../../shared/sync.js';
import type { Caller } from '../access/ports.js';
import type { Doc, DocRepo, DocsDeps, StoredDoc, StoredTrash } from './ports.js';
import type { Change, WriteContext } from './rows.js';

export const IMPORT_MODES = ['merge', 'replace'] as const;
export type ImportMode = (typeof IMPORT_MODES)[number];

/** `?mode=`: merge when left out. */
export function parseImportMode(raw: string | null): ImportMode {
  if (raw === null || raw === '') {
    return 'merge';
  }
  return IMPORT_MODES.find(mode => mode === raw) ?? refuse('invalid', 'field-invalid', { field: 'mode' });
}

/** `?dryRun=1` (or `true`). */
export const isDryRun = (raw: string | null): boolean => raw === '1' || raw === 'true';

/** Docs per outcome, over the doc kinds (the event is reported on its own). */
export interface ImportChanges {
  created: number;
  updated: number;
  unchanged: number;
  deleted: number;
}

export type EventChange = 'created' | 'updated' | 'unchanged';

export interface ImportOutcome {
  dryRun: boolean;
  mode: ImportMode;
  summary: ImportSummary;
  warnings: Issue[];
  changes: ImportChanges;
  event: EventChange;
}

const KINDS: readonly DocKind[] = ['guest', 'budget', 'task', 'table', 'group'];
const COLLECTIONS = { guest: 'guests', budget: 'budgets', task: 'tasks', table: 'tables', group: 'groups' } as const;

interface KindPlan {
  kind: DocKind;
  writes: Change[];
  /** Active docs the file does not name (replace only): their tombstones. */
  removals: Change[];
  counts: ImportChanges;
}

interface ImportPlan {
  kinds: KindPlan[];
  event: Change | null;
  eventChange: EventChange;
}

const repoOf = (deps: DocsDeps, kind: DocKind): DocRepo<Doc> => deps.docs[kind];

// ---------------------------------------------------------------------------------------------------------------
// Links of docs the file does not name (merge)
// ---------------------------------------------------------------------------------------------------------------

const withoutKey = <T extends Doc>(doc: T, key: string): T => {
  const copy = { ...fieldsOf(doc) };
  delete copy[key];
  return copy as unknown as T;
};

/** A guest kept from before keeps a couple only if it still points back, and parents that are still valid links. */
function repairGuest(guest: Guest, final: ReadonlyMap<Id, Doc>): Guest {
  let repaired = guest;
  const partner = guest.partnerId === undefined ? undefined : (final.get(guest.partnerId) as Guest | undefined);
  if (guest.partnerId !== undefined && (partner?.partnerId !== guest.id || partner.ageGroup !== 'adult')) {
    repaired = withoutKey(repaired, 'partnerId');
  }
  if (guest.parentIds !== undefined) {
    // `final` holds only guests here: repairs run per kind.
    repaired = { ...repaired, parentIds: validParentIds(repaired, final as ReadonlyMap<Id, Guest>) };
  }
  return repaired;
}

/** A budget kept from before gives way when the file chooses another one in its category. */
function repairBudget(budget: Budget, fileChosen: ReadonlySet<string>): Budget {
  return budget.status === 'chosen' && fileChosen.has(budget.category) ? { ...budget, status: 'received' } : budget;
}

/** A family box kept from before keeps only the lines the other box still shows back with the same kind. */
function repairGroup(group: AffinityGroup, final: ReadonlyMap<Id, Doc>): AffinityGroup {
  const links = group.links.filter(link => {
    const other = final.get(link.groupId) as AffinityGroup | undefined;
    return other?.links.some(back => back.groupId === group.id && back.kind === link.kind) === true;
  });
  return links.length === group.links.length ? group : { ...group, links };
}

function repairOne(kind: DocKind, doc: Doc, final: ReadonlyMap<Id, Doc>, fileChosen: ReadonlySet<string>): Doc {
  switch (kind) {
    case 'guest':
      return repairGuest(doc as Guest, final);
    case 'budget':
      return repairBudget(doc as Budget, fileChosen);
    case 'group':
      return repairGroup(doc as AffinityGroup, final);
    default:
      return doc;
  }
}

function repairs(kind: DocKind, kept: readonly StoredDoc[], fileDocs: readonly Doc[]): Change[] {
  const final = new Map<Id, Doc>([...kept.map(row => row.doc), ...fileDocs].map(doc => [doc.id, doc]));
  const fileChosen = new Set<string>(
    kind === 'budget' ? (fileDocs as Budget[]).filter(doc => doc.status === 'chosen').map(doc => doc.category) : []
  );
  return kept.flatMap(row => {
    const next = repairOne(kind, row.doc, final, fileChosen);
    return sameData(row.doc, next) ? [] : [{ old: row, next }];
  });
}

// ---------------------------------------------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------------------------------------------

async function planKind(
  deps: DocsDeps,
  kind: DocKind,
  items: readonly object[],
  mode: ImportMode,
  context: WriteContext
): Promise<KindPlan> {
  const rows = await repoOf(deps, kind).listAll();
  const byId = new Map(rows.map(row => [row.doc.id, row]));
  const counts: ImportChanges = { created: 0, updated: 0, unchanged: 0, deleted: 0 };
  const writes: Change[] = [];
  const fileDocs: Doc[] = [];
  for (const item of items) {
    const portable = item as { id: Id };
    const old = byId.get(portable.id) ?? null;
    const next = {
      ...item,
      eventId: deps.eventId,
      updatedAt: old?.doc.updatedAt ?? context.at,
      updatedBy: old?.doc.updatedBy ?? context.caller.name,
    } as unknown as Doc;
    fileDocs.push(next);
    if (old && !isDeleted(old.doc) && sameData(old.doc, next)) {
      counts.unchanged++;
      continue;
    }
    counts[old && !isDeleted(old.doc) ? 'updated' : 'created']++;
    writes.push({ old, next });
  }
  const fileIds = new Set(fileDocs.map(doc => doc.id));
  const kept = rows.filter(row => isActive(row.doc) && !fileIds.has(row.doc.id));
  if (mode === 'replace') {
    const removals = kept.map(row => ({ old: row, next: { ...row.doc, deletedAt: context.at } }));
    counts.deleted = removals.length;
    return { kind, writes, removals, counts };
  }
  const repaired = repairs(kind, kept, fileDocs);
  counts.updated += repaired.length;
  return { kind, writes: [...writes, ...repaired], removals: [], counts };
}

async function planEvent(
  deps: DocsDeps,
  data: ImportData,
  mode: ImportMode
): Promise<{ change: Change | null; eventChange: EventChange }> {
  const old = await deps.event.get();
  const fresh = defaultEvent(deps.eventId);
  const base: EventDoc =
    mode === 'merge' ? (old?.doc ?? fresh) : { ...fresh, name: old?.doc.name ?? DEFAULT_EVENT_NAME };
  const next: EventDoc = { ...base, ...data.event, id: EVENT_DOC_ID, eventId: deps.eventId };
  if (old && sameData(old.doc, next)) {
    return { change: null, eventChange: 'unchanged' };
  }
  return { change: { old, next }, eventChange: old ? 'updated' : 'created' };
}

async function planImport(deps: DocsDeps, data: ImportData, mode: ImportMode, context: WriteContext) {
  const kinds = await Promise.all(KINDS.map(kind => planKind(deps, kind, data[COLLECTIONS[kind]], mode, context)));
  const event = await planEvent(deps, data, mode);
  const plan: ImportPlan = { kinds, event: event.change, eventChange: event.eventChange };
  return plan;
}

const totals = (plan: ImportPlan): ImportChanges =>
  plan.kinds.reduce(
    (sum, { counts }) => ({
      created: sum.created + counts.created,
      updated: sum.updated + counts.updated,
      unchanged: sum.unchanged + counts.unchanged,
      deleted: sum.deleted + counts.deleted,
    }),
    { created: 0, updated: 0, unchanged: 0, deleted: 0 }
  );

// ---------------------------------------------------------------------------------------------------------------
// Write
// ---------------------------------------------------------------------------------------------------------------

/** Writes the plan; false when a row moved meanwhile (the plan is made again). Removed docs go to the trash. */
async function writePlan(deps: DocsDeps, plan: ImportPlan, context: WriteContext): Promise<boolean> {
  const entries: StoredTrash[] = [];
  for (const { kind, writes, removals } of plan.kinds) {
    const tombstones = removals.map(change => writtenRow(kind, change, context));
    const rows = [...writes.map(change => writtenRow(kind, change, context)), ...tombstones];
    if (rows.length > 0 && !(await repoOf(deps, kind).write(rows))) {
      return false;
    }
    entries.push(...tombstones.map(row => trashEntry(deps, kind, row.doc as AnyDoc, context)));
  }
  if (plan.event && !(await deps.event.write(writtenRow('event', plan.event, context) as StoredDoc<EventDoc>))) {
    return false;
  }
  if (entries.length > 0) {
    await deps.trash.create(entries);
  }
  return true;
}

/** Imports a parsed file; refused whole (400 `import-invalid` with the issue list) when the file has problems. */
export async function importFile(
  deps: DocsDeps,
  file: unknown,
  mode: ImportMode,
  dryRun: boolean,
  caller: Caller
): Promise<ImportOutcome> {
  const checked = validateImport(file);
  if (!checked.ok || !checked.data || !checked.summary) {
    return refuse('invalid', 'import-invalid', undefined, {
      issues: checked.issues,
      warnings: checked.warnings,
      summary: null,
    });
  }
  const { data, summary, warnings } = checked;
  const docCount = KINDS.reduce((sum, kind) => sum + data[COLLECTIONS[kind]].length, 0);
  if (mode === 'replace' && docCount === 0) {
    refuse('invalid', 'import-replace-empty');
  }
  let first: ImportPlan | null = null;
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const context = writeContext(deps, caller);
    const plan = await planImport(deps, data, mode, context);
    // Counts describe the file against the data as it was first read (a retry sees its own writes as unchanged).
    first ??= plan;
    const outcome: ImportOutcome = {
      dryRun,
      mode,
      summary,
      warnings,
      changes: totals(first),
      event: first.eventChange,
    };
    if (dryRun || (await writePlan(deps, plan, context))) {
      return outcome;
    }
  }
  return refuse('conflict', 'doc-busy');
}

/** The backup file: every active doc in the import format (it validates as an import). */
export async function exportAll(deps: DocsDeps): Promise<ExportFile> {
  const [guests, budgets, tasks, tables, groups, event] = await Promise.all([
    deps.docs.guest.listAll(),
    deps.docs.budget.listAll(),
    deps.docs.task.listAll(),
    deps.docs.table.listAll(),
    deps.docs.group.listAll(),
    deps.event.get(),
  ]);
  return buildExport({
    event: event?.doc ?? defaultEvent(deps.eventId),
    guests: guests.map(row => row.doc),
    budgets: budgets.map(row => row.doc),
    tasks: tasks.map(row => row.doc),
    tables: tables.map(row => row.doc),
    groups: groups.map(row => row.doc),
    exportedAt: isoAt(deps.now()),
  });
}
