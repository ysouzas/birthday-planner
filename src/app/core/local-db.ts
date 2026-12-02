import { Service, signal } from '@angular/core';

import { openDB } from 'idb';

import { DOC_KINDS } from '@shared/models';

import type { DBSchema, IDBPDatabase } from 'idb';
import type { AnyDoc, FieldConflict, MutationAction, MutationOp, MutationTarget } from '@shared/sync';
import type { DocKind, EventDoc, Id, IsoDateTime } from '@shared/models';

export const DB_NAME = 'festa';
const DB_VERSION = 1;

/** A server doc of one kind, as the copy keeps it (tombstones included). */
export interface StoredDoc {
  kind: DocKind;
  doc: AnyDoc;
}

/** One change waiting in the queue. `seq` keeps the order; `sent` = it may have reached the server already. */
export interface QueuedOp {
  seq: number;
  op: MutationOp;
  /** Device clock when the person made the change. */
  at: IsoDateTime;
  sent: boolean;
}

export type ConflictChoice = 'mine' | 'theirs';

/** An op the server answered `conflict`: nothing of it was applied, the person picks per clashing field. */
export interface ConflictRecord {
  opId: string;
  target: MutationTarget;
  docId: Id;
  action: MutationAction;
  /** Every field of the op (the clashing ones and the rest, which was not applied either). */
  fields: Record<string, unknown>;
  conflicts: FieldConflict[];
  /** The server doc as it is now (its `updatedAt` is the base of a "keep mine"). */
  serverDoc: AnyDoc | EventDoc | null;
  /** Decisions made so far, per clashing field. */
  choices: Partial<Record<string, ConflictChoice>>;
  at: IsoDateTime;
}

/**
 * The doc kinds this version of the app syncs. Saved next to the cursor: a cursor saved by a version that knew fewer
 * kinds (before family boxes existed, say) would never bring the older docs of the new kind, so it is dropped and the
 * next sync is a full one.
 */
export const CURSOR_KINDS = DOC_KINDS.join(',');

/** Sync bookkeeping kept next to the copy. */
export interface SyncMeta {
  /** The `cursor` of the last sync, passed back as `since`. */
  cursor: IsoDateTime | null;
  /** The doc kinds the cursor covers (`CURSOR_KINDS` of the version that saved it). */
  cursorKinds: string | null;
  /** Device clock of the last good sync, for "Last synced X ago". */
  syncedAt: IsoDateTime | null;
  event: EventDoc | null;
  /** Device id the copy belongs to: another identity never sees it. */
  owner: string | null;
}

/** Everything the copy holds, loaded once when the sync starts. */
export interface Snapshot extends Omit<SyncMeta, 'owner' | 'cursorKinds'> {
  docs: StoredDoc[];
  queue: QueuedOp[];
  conflicts: ConflictRecord[];
}

/** Several writes that must land together, in one transaction. */
export interface DbChange {
  /** Drops every doc first (a full sync replaces the copy). */
  clearDocs?: boolean;
  docs?: StoredDoc[];
  meta?: Partial<SyncMeta>;
  putOps?: QueuedOp[];
  removeOps?: number[];
  putConflicts?: ConflictRecord[];
  removeConflicts?: string[];
}

type MetaKey = keyof SyncMeta;
type StoredOp = Omit<QueuedOp, 'seq'>;

interface FestaDb extends DBSchema {
  docs: { key: string; value: AnyDoc };
  meta: { key: MetaKey; value: SyncMeta[MetaKey] };
  queue: { key: number; value: StoredOp };
  conflicts: { key: string; value: ConflictRecord };
}

const STORES = ['docs', 'meta', 'queue', 'conflicts'] as const;

export const docKey = (kind: DocKind, id: Id): string => `${kind}:${id}`;

const isDocKind = (value: string): value is DocKind => (DOC_KINDS as readonly string[]).includes(value);

function parseDocKey(key: string): DocKind | null {
  const kind = key.slice(0, key.indexOf(':'));
  return isDocKind(kind) ? kind : null;
}

export const emptySnapshot = (): Snapshot => ({
  docs: [],
  queue: [],
  conflicts: [],
  cursor: null,
  syncedAt: null,
  event: null,
});

/**
 * The offline copy in IndexedDB (DB `festa`, the name of the first version: renaming it would lose every device's copy
 * and unsent changes): server docs, sync meta, the mutation queue and open conflicts. Never
 * the token: identity stays in localStorage (`core/identity.ts`).
 *
 * Every call is wrapped: private mode, a full disk or a broken database switches to memory-only mode
 * (`persistent()` false). The app keeps working from memory and the writes simply stop reaching the disk, so a
 * storage failure is never a blank screen.
 */
@Service()
export class LocalDb {
  private readonly persistentState = signal(true);
  /** False once IndexedDB failed: the copy and the queue live only until the app is closed. */
  readonly persistent = this.persistentState.asReadonly();

  private connection: Promise<IDBPDatabase<FestaDb> | null> | null = null;
  /** Next `seq` handed out in memory-only mode, kept above every stored one. */
  private nextSeq = 1;

  /** Opens the copy of `owner` (a device id). A copy left by another identity is wiped before anything is read. */
  async open(owner: string): Promise<Snapshot> {
    const db = await this.connect();
    if (!db) {
      return emptySnapshot();
    }
    try {
      if ((await db.get('meta', 'owner')) !== owner) {
        await this.wipe(db);
        await db.put('meta', owner, 'owner');
        return emptySnapshot();
      }
      return await this.read(db);
    } catch (error) {
      this.degrade(error);
      return emptySnapshot();
    }
  }

  /** Writes several changes in one transaction. */
  async apply(change: DbChange): Promise<void> {
    const db = await this.connect();
    if (!db) {
      return;
    }
    try {
      const tx = db.transaction(STORES, 'readwrite');
      const writes: Promise<unknown>[] = [];
      if (change.clearDocs) {
        writes.push(tx.objectStore('docs').clear());
      }
      for (const { kind, doc } of change.docs ?? []) {
        writes.push(tx.objectStore('docs').put(doc, docKey(kind, doc.id)));
      }
      for (const [key, value] of Object.entries(change.meta ?? {})) {
        writes.push(tx.objectStore('meta').put(value, key as MetaKey));
      }
      for (const { seq, ...stored } of change.putOps ?? []) {
        writes.push(tx.objectStore('queue').put(stored, seq));
      }
      for (const seq of change.removeOps ?? []) {
        writes.push(tx.objectStore('queue').delete(seq));
      }
      for (const record of change.putConflicts ?? []) {
        writes.push(tx.objectStore('conflicts').put(record, record.opId));
      }
      for (const opId of change.removeConflicts ?? []) {
        writes.push(tx.objectStore('conflicts').delete(opId));
      }
      await Promise.all([...writes, tx.done]);
    } catch (error) {
      this.degrade(error);
    }
  }

  /** Appends an op to the queue and returns its `seq` (the order of replay). */
  async addOp(entry: StoredOp): Promise<number> {
    const db = await this.connect();
    if (db) {
      try {
        const seq = await db.add('queue', entry);
        this.nextSeq = Math.max(this.nextSeq, seq + 1);
        return seq;
      } catch (error) {
        this.degrade(error);
      }
    }
    return this.nextSeq++;
  }

  /** Forgets everything on this device: docs, meta, queue and conflicts (sign-out, another identity). */
  async clear(): Promise<void> {
    const db = await this.connect();
    if (!db) {
      return;
    }
    try {
      await this.wipe(db);
    } catch (error) {
      this.degrade(error);
    }
  }

  private connect(): Promise<IDBPDatabase<FestaDb> | null> {
    this.connection ??= this.openDatabase();
    return this.connection;
  }

  private async openDatabase(): Promise<IDBPDatabase<FestaDb> | null> {
    if (typeof indexedDB === 'undefined') {
      this.degrade(new Error('IndexedDB is not available'));
      return null;
    }
    try {
      return await openDB<FestaDb>(DB_NAME, DB_VERSION, {
        upgrade(db) {
          db.createObjectStore('docs');
          db.createObjectStore('meta');
          db.createObjectStore('queue', { autoIncrement: true });
          db.createObjectStore('conflicts');
        },
        // A newer version of the app opened in another tab: step aside so its upgrade can run.
        blocking: () => this.close(),
      });
    } catch (error) {
      this.degrade(error);
      return null;
    }
  }

  private async read(db: IDBPDatabase<FestaDb>): Promise<Snapshot> {
    const tx = db.transaction(STORES, 'readonly');
    const docs: StoredDoc[] = [];
    for await (const cursor of tx.objectStore('docs')) {
      const kind = parseDocKey(cursor.key);
      if (kind) {
        docs.push({ kind, doc: cursor.value });
      }
    }
    const queue: QueuedOp[] = [];
    for await (const cursor of tx.objectStore('queue')) {
      queue.push({ seq: cursor.key, ...cursor.value });
    }
    const conflicts = await tx.objectStore('conflicts').getAll();
    const meta = tx.objectStore('meta');
    const [cursor, cursorKinds, syncedAt, event] = await Promise.all([
      meta.get('cursor'),
      meta.get('cursorKinds'),
      meta.get('syncedAt'),
      meta.get('event'),
    ]);
    await tx.done;
    this.nextSeq = Math.max(this.nextSeq, ...queue.map(entry => entry.seq + 1));
    return {
      docs,
      queue,
      conflicts,
      // A cursor from a version that synced fewer kinds is dropped: the next sync brings the whole event.
      cursor: typeof cursor === 'string' && cursorKinds === CURSOR_KINDS ? cursor : null,
      syncedAt: typeof syncedAt === 'string' ? syncedAt : null,
      event: typeof event === 'object' && event !== null ? event : null,
    };
  }

  private async wipe(db: IDBPDatabase<FestaDb>): Promise<void> {
    const tx = db.transaction(STORES, 'readwrite');
    await Promise.all([...STORES.map(store => tx.objectStore(store).clear()), tx.done]);
  }

  private close(): void {
    void this.connection?.then(db => db?.close());
    this.connection = Promise.resolve(null);
  }

  private degrade(error: unknown): void {
    if (this.persistentState()) {
      console.warn('Offline copy unavailable, keeping changes in memory only', error);
    }
    this.persistentState.set(false);
    this.close();
  }
}
