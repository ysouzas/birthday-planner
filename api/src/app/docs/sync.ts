/**
 * `GET sync?since=<cursor>` (docs/SPEC.md section 8): what changed after the cursor, tombstones included, or the whole
 * event when the cursor is missing, unreadable, in the future or older than the trash keeps tombstones.
 */
import { TRASH_DAYS } from '../../shared/sync.js';
import { EPOCH, isoAt } from './time.js';

import type { IsoDateTime } from '../../shared/models.js';
import type { AnyDoc, SyncResponse } from '../../shared/sync.js';
import type { DocRepo, DocsDeps } from './ports.js';

const DAY_MS = 24 * 60 * 60_000;
const TRASH_MS = TRASH_DAYS * DAY_MS;
/** Docs per kind in one answer, far above the import limits, so a sync never outgrows its body budget. */
export const MAX_SYNC_DOCS_PER_KIND = 2000;
/** A cursor this far ahead of the server clock was not made by it. */
const MAX_CLOCK_SKEW_MS = 5 * 60_000;

const timeOf = (doc: { updatedAt: string }): number => Date.parse(doc.updatedAt) || 0;

/** The cursor as the server writes timestamps (`toISOString`), or null when a full sync is needed. */
export function incrementalSince(since: string | undefined, now: number): IsoDateTime | null {
  const ms = since ? Date.parse(since) : Number.NaN;
  if (Number.isNaN(ms) || ms < now - TRASH_MS || ms > now + MAX_CLOCK_SKEW_MS) {
    return null;
  }
  return isoAt(ms);
}

interface KindPage<T extends AnyDoc> {
  docs: T[];
  /** Set when the kind had more than fit: the next sync must start at or before this. */
  resumeAt: number | null;
}

const byUpdatedAt = (a: AnyDoc, b: AnyDoc) => timeOf(a) - timeOf(b) || a.id.localeCompare(b.id);

/**
 * The oldest MAX_SYNC_DOCS_PER_KIND changes, then the rest of the instant the cut falls in (an import writes many
 * docs at one instant, and `updatedAt gt cursor` could never resume inside it). When docs are left out, the cursor
 * must not pass them.
 */
function pageOf<T extends AnyDoc>(docs: T[]): KindPage<T> {
  const sorted = [...docs].sort(byUpdatedAt);
  const cutAt = sorted[MAX_SYNC_DOCS_PER_KIND - 1];
  if (!cutAt || sorted.length === MAX_SYNC_DOCS_PER_KIND) {
    return { docs: sorted, resumeAt: null };
  }
  const page = sorted.filter((doc, index) => index < MAX_SYNC_DOCS_PER_KIND || timeOf(doc) === timeOf(cutAt));
  return { docs: page, resumeAt: page.length < sorted.length ? timeOf(cutAt) : null };
}

/** On a full sync, tombstones past the trash window are left out (their trash entry is gone or about to be). */
const isRecent = (doc: AnyDoc, now: number): boolean =>
  doc.deletedAt === undefined || Date.parse(doc.deletedAt) > now - TRASH_MS;

async function readKind<T extends AnyDoc>(
  repo: DocRepo<T>,
  since: IsoDateTime | null,
  now: number
): Promise<KindPage<T>> {
  const rows = since ? await repo.listChangedSince(since) : await repo.listAll();
  return pageOf(rows.map(row => row.doc).filter(doc => since !== null || isRecent(doc, now)));
}

export async function sync(deps: DocsDeps, since: string | undefined): Promise<SyncResponse> {
  const now = deps.now();
  const from = incrementalSince(since, now);
  const [guest, budget, task, table, group, eventRow] = await Promise.all([
    readKind(deps.docs.guest, from, now),
    readKind(deps.docs.budget, from, now),
    readKind(deps.docs.task, from, now),
    readKind(deps.docs.table, from, now),
    readKind(deps.docs.group, from, now),
    deps.event.get(),
  ]);
  const pages: KindPage<AnyDoc>[] = [guest, budget, task, table, group];
  const eventDoc = eventRow?.doc ?? null;
  const event = eventDoc && (from === null || timeOf(eventDoc) > Date.parse(from)) ? eventDoc : null;
  const seen = [...pages.flatMap(page => page.docs), ...(event ? [event] : [])].map(timeOf);
  const resumes = pages.flatMap(page => (page.resumeAt === null ? [] : [page.resumeAt]));
  const fallback = from === null ? Date.parse(EPOCH) : Date.parse(from);
  const cursor = resumes.length > 0 ? Math.min(...resumes) : Math.max(fallback, ...seen);
  return {
    cursor: isoAt(cursor),
    full: from === null,
    event,
    docs: { guest: guest.docs, budget: budget.docs, task: task.docs, table: table.docs, group: group.docs },
  };
}
