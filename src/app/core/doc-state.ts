import { inject } from '@angular/core';

import { Store } from './store';

import type { DocFields } from './store';
import type { Signal } from '@angular/core';
import type { DocKind, Id } from '@shared/models';
import type { DocByKind } from '@shared/sync';

/** Docs that carry a manual `order` (guests, tasks, tables). */
export const byOrder = (a: { order: number }, b: { order: number }): number => a.order - b.order;

/**
 * The fields a patch changes. An optional field may be sent as null: the server clears it, which undefined cannot
 * do, since JSON drops it.
 */
export type DocPatch<T> = { [F in keyof T]?: undefined extends T[F] ? T[F] | null : T[F] };

/**
 * Reads and writes of one kind of doc over the shared `Store`, base of the per-area state services. Every write
 * goes to the queue first and shows at once; the sync sends it.
 */
export abstract class DocState<K extends DocKind> {
  protected readonly store = inject(Store);
  /** Every live doc of this kind, this device's waiting changes included. */
  readonly all: Signal<readonly DocByKind[K][]>;

  protected constructor(protected readonly kind: K) {
    this.all = this.store.docs(kind);
  }

  /** One live doc (reactive: reads a signal). */
  get(id: Id): DocByKind[K] | undefined {
    return this.store.doc(this.kind, id);
  }

  /** Whether this doc has a change still waiting to be sent. */
  isPending(id: Id): boolean {
    return this.store.isPending(this.kind, id);
  }

  /** Creates (or replaces) a doc with every field; a new one gets a client UUID. Returns its id. */
  async put(fields: DocFields<DocByKind[K]>, id: Id = crypto.randomUUID()): Promise<Id> {
    await this.store.mutate(this.kind, id, 'put', fields);
    return id;
  }

  /** Changes only the given fields; null clears an optional one. */
  async patch(id: Id, fields: DocPatch<DocFields<DocByKind[K]>>): Promise<void> {
    await this.store.mutate(this.kind, id, 'patch', fields);
  }

  /** Soft deletes: the server keeps it in the trash for a while. Returns the opId, for the Undo toast (core/undo.ts). */
  remove(id: Id): Promise<string | undefined> {
    return this.store.mutate(this.kind, id, 'delete');
  }
}
