/**
 * Sync contract between the app's offline copy and the API (docs/SPEC.md section 8, skills festa-api and festa-sync).
 *
 * - The app keeps the whole event in IndexedDB and asks `GET /api/sync?since=<cursor>` for what changed. The first
 *   call (no `since`) gets everything. Soft-deleted docs come back as tombstones (`deletedAt` set) so every device
 *   drops them.
 * - Every write goes through `POST /api/mutations`: an ordered list of ops, each with a client `opId` (UUID) so a
 *   replay after a lost answer is a no-op. A patch carries only the fields the person changed, plus the
 *   `baseUpdatedAt` of the copy it was made on: different fields changed by two people merge; the same field changed
 *   to two values is a conflict, answered per op (never a whole-request failure).
 * - `updatedAt` / `updatedBy` / `deletedAt` / `eventId` are always set by the server, never taken from a patch.
 *
 * This file imports only from shared/: it is compiled by both the API and the app (`@shared/sync`).
 */
import type { Issue } from './errors.js';
import type { AffinityGroup, Budget, DocKind, EventDoc, Guest, Id, IsoDateTime, PartyTable, Task } from './models.js';

/** The document type behind each kind. */
export interface DocByKind {
  guest: Guest;
  budget: Budget;
  task: Task;
  table: PartyTable;
  group: AffinityGroup;
}
export type AnyDoc = DocByKind[DocKind];

/** What a mutation can target: one of the doc kinds, or the single event doc (`docId` = `EVENT_DOC_ID`). */
export type MutationTarget = DocKind | 'event';
export const EVENT_DOC_ID = 'event';

/** `GET /api/sync?since=<cursor>` answer. */
export interface SyncResponse {
  /** Pass back as `since` next time. Server clock (ISO), the largest `updatedAt` seen, or `since` when nothing changed. */
  cursor: IsoDateTime;
  /** True when `since` was missing or too old: the app replaces its copy instead of merging. */
  full: boolean;
  /** The event doc when it changed after `since` (always on a full sync); null otherwise. */
  event: EventDoc | null;
  /** Docs changed after `since`, tombstones included, per kind. */
  docs: { [K in DocKind]: DocByKind[K][] };
}

/** Upper bound of ops in one `POST /api/mutations` call (the app sends its queue in chunks). */
export const MAX_MUTATION_OPS = 200;

/** Create by client id (`put`: resending never duplicates), change some fields (`patch`), or soft delete (`delete`). */
export const MUTATION_ACTIONS = ['put', 'patch', 'delete'] as const;
export type MutationAction = (typeof MUTATION_ACTIONS)[number];

/** One queued change. */
export interface MutationOp {
  /** Client UUID; an op already applied is answered `applied` again without writing. */
  opId: string;
  target: MutationTarget;
  docId: Id;
  action: MutationAction;
  /** `put`: the new doc's fields; `patch`: only the changed fields. Absent for `delete`. */
  fields?: Record<string, unknown>;
  /** `updatedAt` of the copy the change was made on (absent for `put` of a new doc). */
  baseUpdatedAt?: IsoDateTime;
}

/** `POST /api/mutations` body. */
export interface MutationsInput {
  ops: MutationOp[];
}

export const MUTATION_STATUSES = ['applied', 'conflict', 'refused'] as const;
export type MutationStatus = (typeof MUTATION_STATUSES)[number];

/** A field two people changed to different values; the app asks which one to keep. */
export interface FieldConflict {
  field: string;
  mine: unknown;
  server: unknown;
  /** Who made the server value, and when. */
  serverBy: string;
  serverAt: IsoDateTime;
}

/** Per-op answer, in the same order as the ops. */
export interface MutationResult {
  opId: string;
  status: MutationStatus;
  /** `applied`: the doc as stored now (a tombstone after delete). `conflict`: the server doc, unchanged. */
  doc?: AnyDoc | EventDoc;
  /** `conflict`: the clashing fields. Fields of the same patch that did not clash were NOT applied either. */
  conflicts?: FieldConflict[];
  /** `delete` applied: id for `POST /api/trash/{undoId}/restore` (kept 7 days). */
  undoId?: string;
  /** `refused`: why (validation, not found, admin only...). Retrying the same op will not help. */
  error?: Issue;
}

/** `POST /api/mutations` answer. */
export interface MutationsResponse {
  results: MutationResult[];
  /** Server clock after the writes; the app still syncs to pick up other people's changes. */
  now: IsoDateTime;
}

/** One soft-deleted doc in the trash (`GET /api/trash`). */
export interface TrashItem {
  undoId: string;
  target: MutationTarget;
  docId: Id;
  /** A short label to show (guest or vendor name, task title...). */
  label: string;
  deletedAt: IsoDateTime;
  deletedBy: string;
  expiresAt: IsoDateTime;
}

/** Days a deleted doc stays restorable. */
export const TRASH_DAYS = 7;
