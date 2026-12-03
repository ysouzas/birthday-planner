import { computed, inject, Service, signal } from '@angular/core';

import { DOC_KINDS } from '@shared/models';
import { EVENT_DOC_ID } from '@shared/sync';

import { groupLinkEffects } from './group-links';
import { guestLinkEffects } from './guest-links';
import { CURSOR_KINDS, LocalDb } from './local-db';
import { MutationQueue } from './mutation-queue';

import type { DbChange, QueuedOp, Snapshot, StoredDoc } from './local-db';
import type { NewOp, ServerDoc } from './mutation-queue';
import type { AffinityGroup, BaseDoc, DocKind, EventDoc, Guest, Id, IsoDateTime } from '@shared/models';
import type { AnyDoc, DocByKind, MutationAction, MutationOp, MutationTarget, SyncResponse } from '@shared/sync';
import type { Signal } from '@angular/core';

type DocMap = ReadonlyMap<Id, AnyDoc>;
interface SyncMetaTimes {
  cursor: IsoDateTime;
  syncedAt: IsoDateTime;
}
type DocsByKind = Readonly<Record<DocKind, DocMap>>;

/** The copy as the server last answered it: docs per kind (tombstones included) and the event doc. */
interface ServerCopy {
  docs: DocsByKind;
  event: EventDoc | null;
}

/** The fields a person can set: everything but what the server owns. */
export type DocFields<D extends BaseDoc> = Omit<D, keyof BaseDoc>;

/** Set by the server only: never sent in a patch, whatever a caller passes. */
const SERVER_FIELDS: readonly string[] = ['id', 'eventId', 'updatedAt', 'updatedBy', 'deletedAt'];

/** One value per doc kind (a new kind fails to compile here until it is added). */
function perKind<T>(make: (kind: DocKind) => T): Record<DocKind, T> {
  return {
    guest: make('guest'),
    budget: make('budget'),
    task: make('task'),
    table: make('table'),
    group: make('group'),
  };
}

const emptyDocs = (): DocsByKind => perKind(() => new Map<Id, AnyDoc>());

const emptyCopy = (): ServerCopy => ({ docs: emptyDocs(), event: null });

const isDocKind = (target: MutationTarget): target is DocKind => target !== 'event';

/** The newer of two versions of a doc (equal times: the incoming one, it is the server's latest word). */
function newer<D extends BaseDoc>(current: D | null | undefined, incoming: D): boolean {
  return !current || incoming.updatedAt >= current.updatedAt;
}

function clientFields(fields: Record<string, unknown> | undefined): Record<string, unknown> {
  return Object.fromEntries(Object.entries(fields ?? {}).filter(([field]) => !SERVER_FIELDS.includes(field)));
}

/** One queued op on top of the doc it targets: what the screen shows until the server answers. */
function applyOp<D extends BaseDoc>(current: D | undefined, entry: QueuedOp): D | undefined {
  const { op } = entry;
  switch (op.action) {
    case 'put':
      return {
        id: op.docId,
        eventId: current?.eventId ?? '',
        updatedAt: current?.updatedAt ?? '',
        updatedBy: current?.updatedBy ?? '',
        ...op.fields,
      } as unknown as D;
    case 'patch':
      return current && ({ ...current, ...op.fields } as D);
    case 'delete':
      return current && { ...current, deletedAt: entry.at };
  }
}

/**
 * Other docs an op changes on the server too (a couple, links to a deleted guest, both ends of a line between two
 * family boxes), worked out on the view. They land after the op, so an effect may also answer the op's own doc when
 * the server does not store the op's fields as sent (a box's `link`).
 */
type LinkEffects = (view: DocMap, op: MutationOp) => readonly AnyDoc[];

/** Per kind, what the server does to other docs; kinds not listed change only their own doc. */
const LINK_EFFECTS: Partial<Record<DocKind, LinkEffects>> = {
  guest: (view, op) => guestLinkEffects(view as ReadonlyMap<Id, Guest>, op),
  group: (view, op) => groupLinkEffects(view as ReadonlyMap<Id, AffinityGroup>, op),
};

function overlay(docs: DocMap, ops: readonly QueuedOp[], effects?: LinkEffects): DocMap {
  if (!ops.length) {
    return docs;
  }
  const view = new Map(docs);
  for (const entry of ops) {
    // Worked out before the op lands: pairing needs the former partners.
    const others = effects?.(view, entry.op) ?? [];
    const doc = applyOp(view.get(entry.op.docId), entry);
    if (doc) {
      view.set(entry.op.docId, doc);
    }
    others.forEach(other => view.set(other.id, other));
  }
  return view;
}

/** Merges changed docs into a kind's map, newer wins (tombstones too, so an old version never comes back). */
function merge(docs: DocMap, incoming: readonly AnyDoc[]): { docs: DocMap; changed: AnyDoc[] } {
  const changed = incoming.filter(doc => newer(docs.get(doc.id), doc));
  if (!changed.length) {
    return { docs, changed };
  }
  const next = new Map(docs);
  changed.forEach(doc => next.set(doc.id, doc));
  return { docs: next, changed };
}

/**
 * The whole event in memory, as signals (docs/SPEC.md section 8). Two layers: the server copy (kept in IndexedDB
 * by `LocalDb`) and, on top of it, every op still waiting in the queue. Screens read the merged view, so a change
 * shows at once (optimistic) and a server answer simply replaces the copy underneath. Dropping an op (refused,
 * conflict) shows the server's version again with no extra work.
 *
 * Lists hide tombstones; numbers are never stored here, screens compute them with `@shared/*` rules.
 */
@Service()
export class Store {
  private readonly db = inject(LocalDb);
  private readonly queue = inject(MutationQueue);
  private readonly server = signal<ServerCopy>(emptyCopy());
  private readonly cursorState = signal<IsoDateTime | null>(null);
  private readonly syncedAtState = signal<IsoDateTime | null>(null);
  private readonly loadedState = signal(false);
  private readonly lists = new Map<DocKind, Signal<readonly AnyDoc[]>>();
  private readonly views = new Map<DocKind, Signal<DocMap>>();

  /** True once the copy on this device is loaded (it may still be empty: never synced). */
  readonly loaded = this.loadedState.asReadonly();
  /** `cursor` of the last sync; null = the next sync is a full one. */
  readonly cursor = this.cursorState.asReadonly();
  /** Device clock of the last good sync. */
  readonly syncedAt = this.syncedAtState.asReadonly();
  /** The event doc with this device's waiting changes on top. */
  readonly event = computed(() => {
    const ops = this.queue.ops().filter(entry => entry.op.target === 'event');
    return (
      ops.reduce<EventDoc | undefined>((doc, entry) => applyOp(doc, entry), this.server().event ?? undefined) ?? null
    );
  });
  /** `<target>:<id>` of every doc with a change still waiting to be sent ("waiting to send"). */
  readonly pending = computed(() => new Set(this.queue.ops().map(entry => `${entry.op.target}:${entry.op.docId}`)));

  /** Every live doc of `kind`, waiting changes included, tombstones hidden. */
  docs<K extends DocKind>(kind: K): Signal<readonly DocByKind[K][]> {
    let list = this.lists.get(kind);
    if (!list) {
      const view = this.view(kind);
      list = computed(() => [...view().values()].filter(doc => !doc.deletedAt));
      this.lists.set(kind, list);
    }
    return list as Signal<readonly DocByKind[K][]>;
  }

  /** One live doc of `kind` (undefined when missing or deleted). Reads a signal: reactive in templates. */
  doc<K extends DocKind>(kind: K, id: Id): DocByKind[K] | undefined {
    const doc = this.view(kind)().get(id);
    return doc && !doc.deletedAt ? (doc as DocByKind[K]) : undefined;
  }

  isPending(target: MutationTarget, id: Id): boolean {
    return this.pending().has(`${target}:${id}`);
  }

  /** Loads the copy read from IndexedDB. */
  restore(snapshot: Snapshot): void {
    const docs = perKind(() => new Map<Id, AnyDoc>());
    snapshot.docs.forEach(({ kind, doc }) => docs[kind].set(doc.id, doc));
    this.server.set({ docs, event: snapshot.event });
    this.cursorState.set(snapshot.cursor);
    this.syncedAtState.set(snapshot.syncedAt);
    this.loadedState.set(true);
  }

  /** Forgets the copy in memory (sign-out); the disk is cleared by `LocalDb.clear`. */
  reset(): void {
    this.server.set(emptyCopy());
    this.cursorState.set(null);
    this.syncedAtState.set(null);
    this.loadedState.set(false);
  }

  /**
   * Records a change: into the queue (persisted) and so at once on screen. `put` creates or replaces a doc with
   * every field, `patch` sends only the given fields, `delete` soft deletes. The base is the server version this
   * device has, so the server can merge other people's changes to other fields. Returns the opId that carries it
   * (a delete's Undo needs it).
   */
  async mutate(
    target: MutationTarget,
    docId: Id,
    action: MutationAction,
    fields?: object
  ): Promise<string | undefined> {
    const current = isDocKind(target) ? this.server().docs[target].get(docId) : this.server().event;
    const baseUpdatedAt = current?.updatedAt;
    const op: NewOp = {
      target,
      docId: isDocKind(target) ? docId : EVENT_DOC_ID,
      action,
      ...(action !== 'delete' && { fields: clientFields(fields as Record<string, unknown> | undefined) }),
      ...(baseUpdatedAt && { baseUpdatedAt }),
    };
    return this.queue.enqueue(op);
  }

  /** Stores the server docs that mutation answers carried. */
  async accept(docs: readonly ServerDoc[]): Promise<void> {
    if (!docs.length) {
      return;
    }
    const copy = this.server();
    const byKind = new Map<DocKind, AnyDoc[]>();
    let event = copy.event;
    for (const { target, doc } of docs) {
      if (isDocKind(target)) {
        byKind.set(target, [...(byKind.get(target) ?? []), doc as AnyDoc]);
      } else if (newer(event, doc as EventDoc)) {
        event = doc as EventDoc;
      }
    }
    const merged = this.mergeAll(copy.docs, kind => byKind.get(kind) ?? []);
    await this.write(
      { docs: merged.docs, event },
      { docs: merged.changed, ...(event !== copy.event && { meta: { event } }) }
    );
  }

  /**
   * Applies a `GET /api/sync` answer. Incremental: merged, newer wins, tombstones kept. Full: the copy is replaced
   * (tombstones dropped, nothing to hide them from). Waiting ops stay on top either way.
   */
  async applySync(response: SyncResponse, syncedAt: IsoDateTime): Promise<void> {
    const copy = this.server();
    const meta = { cursor: response.cursor, cursorKinds: CURSOR_KINDS, syncedAt };
    if (response.full) {
      const docs = perKind<DocMap>(
        kind => new Map(response.docs[kind].filter(doc => !doc.deletedAt).map(doc => [doc.id, doc]))
      );
      const stored = DOC_KINDS.flatMap(kind => [...docs[kind].values()].map(doc => ({ kind, doc })));
      await this.write(
        { docs, event: response.event },
        { clearDocs: true, docs: stored, meta: { ...meta, event: response.event } },
        meta
      );
      return;
    }
    const event = response.event && newer(copy.event, response.event) ? response.event : copy.event;
    const merged = this.mergeAll(copy.docs, kind => response.docs[kind]);
    await this.write({ docs: merged.docs, event }, { docs: merged.changed, meta: { ...meta, event } }, meta);
  }

  private view(kind: DocKind): Signal<DocMap> {
    let view = this.views.get(kind);
    if (!view) {
      view = computed(() =>
        overlay(
          this.server().docs[kind],
          this.queue.ops().filter(e => e.op.target === kind),
          LINK_EFFECTS[kind]
        )
      );
      this.views.set(kind, view);
    }
    return view;
  }

  private mergeAll(docs: DocsByKind, incoming: (kind: DocKind) => readonly AnyDoc[]) {
    const changed: StoredDoc[] = [];
    const next = perKind(kind => {
      const result = merge(docs[kind], incoming(kind));
      changed.push(...result.changed.map(doc => ({ kind, doc })));
      return result.docs;
    });
    return { docs: next, changed };
  }

  /** Shows the new copy at once, then persists it. */
  private async write(copy: ServerCopy, change: DbChange, meta?: SyncMetaTimes) {
    this.server.set(copy);
    if (meta) {
      this.cursorState.set(meta.cursor);
      this.syncedAtState.set(meta.syncedAt);
    }
    await this.db.apply(change);
  }
}
