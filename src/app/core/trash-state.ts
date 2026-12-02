import { HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Service, signal } from '@angular/core';

import { readApiErrorBody } from '@shared/errors';

import { ApiClient } from './api-client';
import { describeApiError } from './api-error.i18n';
import { I18n } from './i18n';
import { Sync } from './sync';

import type { ApiFailure } from './api-error.i18n';
import type { TrashItem } from '@shared/sync';

/** Id of the busy action while the whole trash is emptied (a restore uses the entry's undoId). */
export const EMPTY_ACTION = 'empty';

/** A failed action, tied to the entry it was about (or to `empty`). */
export interface TrashFailure extends ApiFailure {
  id: string;
}

const isGone = (error: unknown): boolean =>
  error instanceof HttpErrorResponse && readApiErrorBody(error.error)?.code === 'trash-not-found';

/**
 * The trash (docs/SPEC.md section 7.5): what was deleted in the last 7 days and can come back. Any device lists and
 * restores; only an admin empties it (the API checks). Online only: the list is fetched, never kept offline. A
 * restore syncs at once, so the doc shows again on every screen.
 */
@Service()
export class TrashState {
  private readonly api = inject(ApiClient);
  private readonly sync = inject(Sync);
  private readonly i18n = inject(I18n);

  private readonly itemsState = signal<readonly TrashItem[]>([]);
  private readonly loadedState = signal(false);
  private readonly loadingState = signal(false);
  private readonly loadFailure = signal<unknown>(null);
  private readonly busyState = signal<string | null>(null);
  private readonly actionFailure = signal<{ id: string; error: unknown } | null>(null);
  private readonly nowState = signal(Date.now());

  readonly items = this.itemsState.asReadonly();
  /** False until the first answer (or failure): the screen shows "loading", not "empty". */
  readonly loaded = this.loadedState.asReadonly();
  readonly count = computed(() => this.itemsState().length);
  readonly loadError = computed(() => this.describe(this.loadFailure()));
  /** The undoId being restored, or EMPTY_ACTION; one action at a time. */
  readonly busy = this.busyState.asReadonly();
  readonly actionError = computed<TrashFailure | null>(() => {
    const failure = this.actionFailure();
    return failure ? { id: failure.id, ...describeApiError(failure.error, this.i18n.lang()) } : null;
  });
  /** When the list was fetched: "some em N dias" is measured from here. */
  readonly now = this.nowState.asReadonly();

  async load(): Promise<void> {
    if (this.loadingState()) {
      return;
    }
    this.loadingState.set(true);
    try {
      this.itemsState.set(await this.api.trash());
      this.loadFailure.set(null);
    } catch (e) {
      this.loadFailure.set(e);
    } finally {
      this.loadingState.set(false);
      this.loadedState.set(true);
      this.nowState.set(Date.now());
    }
  }

  /** Brings one entry back and syncs. Already gone (expired, restored elsewhere): the list is fetched again. */
  async restore(undoId: string): Promise<boolean> {
    const done = await this.act(undoId, async () => {
      await this.api.restoreTrash(undoId);
      this.itemsState.update(items => items.filter(item => item.undoId !== undoId));
      void this.sync.syncNow();
    });
    if (!done && isGone(this.actionFailure()?.error)) {
      void this.load();
    }
    return done;
  }

  /** Admin only: nothing stays restorable. */
  async empty(): Promise<boolean> {
    return this.act(EMPTY_ACTION, async () => {
      await this.api.emptyTrash();
      this.itemsState.set([]);
    });
  }

  private async act(id: string, run: () => Promise<void>): Promise<boolean> {
    if (this.busyState() !== null) {
      return false;
    }
    this.busyState.set(id);
    this.actionFailure.set(null);
    try {
      await run();
      return true;
    } catch (e) {
      this.actionFailure.set({ id, error: e });
      return false;
    } finally {
      this.busyState.set(null);
    }
  }

  private describe(error: unknown): ApiFailure | null {
    return error === null ? null : describeApiError(error, this.i18n.lang());
  }
}
