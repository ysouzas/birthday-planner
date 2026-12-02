import type { EventDoc, Id, IsoDateTime } from '../../shared/models.js';
import type { AnyDoc, DocByKind, TrashItem } from '../../shared/sync.js';

/** Any document the API stores: one of the kinds, or the event. */
export type Doc = AnyDoc | EventDoc;

/** Who last changed one field, and when (server clock). `deviceId` lets a device's queue supersede itself. */
export interface FieldStamp {
  at: IsoDateTime;
  by: string;
  deviceId?: string;
}

/** Field name → its stamp. A Map, so a field named like an Object prototype key is just a key. */
export type FieldStamps = ReadonlyMap<string, FieldStamp>;

/**
 * A document row: the doc as the app sees it, plus bookkeeping that never leaves the server. Rows imported straight
 * into Table Storage have no stamps (`null`): every field then counts as changed at the doc's `updatedAt`.
 */
export interface StoredDoc<T extends Doc = Doc> {
  doc: T;
  stamps: FieldStamps | null;
  /** The last opIds applied to this doc, oldest first (the replay guard). */
  appliedOps: readonly string[];
  /** ETag of the stored row; undefined for a row not written yet (a create). */
  version?: string;
}

export interface DocRepo<T extends Doc = Doc> {
  get(id: Id): Promise<StoredDoc<T> | null>;
  /** Rows with `updatedAt` after `since` (tombstones included), inside the event's partition. */
  listChangedSince(since: IsoDateTime): Promise<StoredDoc<T>[]>;
  listAll(): Promise<StoredDoc<T>[]>;
  /**
   * Creates the rows without a version and replaces the others only while their version is unchanged, all or
   * nothing (one transaction per 100 rows). False when a row already exists, changed or is gone.
   */
  write(rows: readonly StoredDoc<T>[]): Promise<boolean>;
  /** Hard delete (trash cleanup only). False when it was already gone. */
  delete(id: Id): Promise<boolean>;
}

/** The single event row. */
export interface EventRepo {
  get(): Promise<StoredDoc<EventDoc> | null>;
  write(row: StoredDoc<EventDoc>): Promise<boolean>;
}

/** A trash entry: what the trash shows, the doc as it was deleted, and the links its delete cleared. */
export interface StoredTrash extends TrashItem {
  doc: AnyDoc;
  /** Guests whose `parentIds` lost the deleted guest (given back on restore when still valid). */
  unlinkedIds: Id[];
}

export interface TrashRepo {
  create(entries: readonly StoredTrash[]): Promise<void>;
  get(undoId: string): Promise<StoredTrash | null>;
  list(): Promise<StoredTrash[]>;
  delete(undoId: string): Promise<boolean>;
}

export type DocRepos = { [K in keyof DocByKind]: DocRepo<DocByKind[K]> };

export interface DocsDeps {
  docs: DocRepos;
  event: EventRepo;
  trash: TrashRepo;
  /** The PartitionKey of every row (`EVENT_ID`), written into each doc as `eventId`. */
  eventId: string;
  /** Epoch milliseconds. */
  now(): number;
  newId(): string;
}
