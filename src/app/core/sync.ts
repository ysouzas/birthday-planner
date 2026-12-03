import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, effect, inject, Service, signal, untracked } from '@angular/core';

import { TimeoutError } from 'rxjs';

import { MAX_MUTATION_OPS } from '@shared/sync';

import { Connectivity } from './connectivity';
import { Identity } from './identity';
import { LocalDb } from './local-db';
import { MutationQueue } from './mutation-queue';
import { Store } from './store';
import { SyncApi } from './sync-api';

import type { ConflictChoice } from './local-db';

export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'error';

/** Pull while the app is on screen; never while hidden. */
export const POLL_MS = 30_000;
/** A change waits this long for the next one before it is sent (typing, several taps). */
export const SEND_DEBOUNCE_MS = 500;
/** Retry after a failed sync: 2 s, doubling, at most 60 s, minus up to 20 % jitter so devices do not align. */
export const RETRY_BASE_MS = 2_000;
export const RETRY_MAX_MS = 60_000;
export const RETRY_JITTER = 0.2;

/** How long to wait before retry number `attempt` (1-based). */
export function retryDelay(attempt: number, random: () => number = Math.random): number {
  const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** (Math.max(attempt, 1) - 1));
  return Math.round(delay * (1 - RETRY_JITTER * random()));
}

/** `offline`: never reached the API. `retry`: reached it, try again later. `unauthorized`: the token is gone. */
type Failure = 'offline' | 'retry' | 'unauthorized';

function classify(error: unknown): Failure {
  if (error instanceof TimeoutError) {
    return 'offline';
  }
  if (!(error instanceof HttpErrorResponse)) {
    return 'retry';
  }
  if (error.status === 0) {
    return 'offline';
  }
  // 404: the sync routes are not deployed yet. 429/5xx: busy or broken. All keep the queue and retry.
  return error.status === 401 ? 'unauthorized' : 'retry';
}

/**
 * Keeps the offline copy and the server in step (docs/SPEC.md section 8, skill festa-sync). One cycle sends the
 * queue first (in order, chunks of `MAX_MUTATION_OPS`), then pulls `GET /api/sync?since=<cursor>` (a full copy the
 * first time). It runs on start, when the network returns, when the app comes back to the screen or gets focus,
 * shortly after every change, and every `POLL_MS` while visible. A failure keeps everything and retries with
 * backoff. A 401 stops sending: the interceptor drops the token, and a sign-out clears this device's copy, queue
 * and conflicts, so the next person on a shared device never sees them.
 */
@Service()
export class Sync {
  private readonly db = inject(LocalDb);
  private readonly store = inject(Store);
  private readonly queue = inject(MutationQueue);
  private readonly api = inject(SyncApi);
  private readonly connectivity = inject(Connectivity);
  private readonly identity = inject(Identity);

  private readonly phase = signal<SyncStatus>('syncing');
  /** Device the running sync belongs to; null when stopped. */
  private owner: string | null = null;
  /** Bumped on every stop: answers of an older session are ignored. */
  private generation = 0;
  private running: Promise<void> | null = null;
  private again = false;
  private blocked = false;
  private attempt = 0;
  /** Set by `reload`: the next pull leaves the cursor out (the whole event), once nothing is waiting to be sent. */
  private fullPull = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private unsubscribe: (() => void)[] = [];

  /** What the sync bar shows. */
  readonly status = computed<SyncStatus>(() => (this.connectivity.online() ? this.phase() : 'offline'));
  readonly pendingCount = this.queue.pendingCount;
  readonly lastSyncedAt = this.store.syncedAt;
  readonly conflicts = this.queue.conflicts;
  readonly refused = this.queue.refused;
  /** False when IndexedDB is unavailable: changes last only until the app is closed. */
  readonly persistent = this.db.persistent;

  constructor() {
    effect(() => {
      const deviceId = this.identity.identity()?.deviceId ?? null;
      untracked(() => this.followIdentity(deviceId));
    });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  /** Loads this identity's copy and starts syncing. Called once the device is signed in; repeated calls are no-ops. */
  async start(): Promise<void> {
    const deviceId = this.identity.identity()?.deviceId;
    if (!deviceId || this.owner !== null) {
      return;
    }
    this.owner = deviceId;
    const generation = this.generation;
    const snapshot = await this.db.open(deviceId);
    if (generation !== this.generation) {
      return;
    }
    this.store.restore(snapshot);
    this.queue.restore(snapshot);
    this.unsubscribe = [
      this.connectivity.onResume(() => this.resume()),
      this.connectivity.onHide(() => this.onHidden()),
      this.queue.onEnqueue(() => this.onEnqueue()),
    ];
    await this.run();
  }

  /** Sends and pulls now (pull-to-refresh, a "Sincronizar" button). */
  syncNow(): Promise<void> {
    this.attempt = 0;
    return this.run();
  }

  /**
   * "Refresh data": sends the queue, then downloads the whole event again (no cursor). The full answer replaces
   * the copy in one transaction and leaves the queue and the conflicts alone, so the old copy is dropped only once
   * the new one is here: offline or after a failure it stays as it was. Nothing is downloaded while a change is
   * still waiting. True once the full copy landed.
   */
  async reload(): Promise<boolean> {
    const generation = this.generation;
    this.fullPull = true;
    try {
      // A cycle under way may have pulled with the cursor already: wait for it, then run one of our own.
      await this.running;
      this.attempt = 0;
      await this.run();
      return generation === this.generation && !this.fullPull;
    } finally {
      this.fullPull = false;
    }
  }

  /** Decides one clashing field of a conflict ("Keep mine" / "Use the other version"). */
  resolveConflict(opId: string, field: string, choice: ConflictChoice): Promise<void> {
    return this.queue.resolve(opId, field, choice);
  }

  dismissRefused(opId: string): void {
    this.queue.dismissRefused(opId);
  }

  private followIdentity(deviceId: string | null): void {
    if (this.owner === null || deviceId === this.owner) {
      return;
    }
    // Signed out (or another identity took over in another tab): nothing of the previous person stays.
    this.stop();
    this.store.reset();
    this.queue.reset();
    void this.db.clear().then(() => (deviceId ? this.start() : undefined));
  }

  private stop(): void {
    this.generation++;
    this.owner = null;
    this.blocked = false;
    this.again = false;
    this.attempt = 0;
    this.fullPull = false;
    this.running = null;
    this.phase.set('syncing');
    this.clearTimer();
    this.unsubscribe.forEach(unsubscribe => unsubscribe());
    this.unsubscribe = [];
  }

  private resume(): void {
    if (!this.running) {
      void this.run();
    }
  }

  private onHidden(): void {
    this.clearTimer();
    // Last chance before iOS suspends the app: send what is waiting, but never poll in the background.
    if (this.queue.pendingCount() > 0 && !this.running) {
      void this.run();
    }
  }

  private onEnqueue(): void {
    if (this.running) {
      this.again = true;
    } else if (this.attempt === 0) {
      this.schedule(SEND_DEBOUNCE_MS);
    }
  }

  /** `poll`: started by the 30 s timer, so its pull goes at low priority. */
  private run(poll = false): Promise<void> {
    if (this.owner === null || this.blocked) {
      return Promise.resolve();
    }
    if (this.running) {
      return this.running;
    }
    this.clearTimer();
    if (!this.connectivity.online()) {
      return Promise.resolve(); // the `online` event resumes
    }
    const generation = this.generation;
    this.phase.set('syncing');
    const cycle = this.cycle(generation, poll).finally(() => {
      if (generation === this.generation) {
        this.running = null;
        this.next();
      }
    });
    this.running = cycle;
    return cycle;
  }

  private async cycle(generation: number, poll: boolean): Promise<void> {
    try {
      await this.push(generation);
      await this.pull(generation, poll);
      if (generation === this.generation) {
        this.attempt = 0;
        this.phase.set('synced');
      }
    } catch (error) {
      if (generation === this.generation) {
        this.fail(classify(error));
      }
    }
  }

  /** Sends the queue in order, one chunk at a time, until it is empty or the server stops answering ops. */
  private async push(generation: number): Promise<void> {
    for (;;) {
      const chunk = await this.queue.take(MAX_MUTATION_OPS);
      if (!chunk.length || generation !== this.generation) {
        return;
      }
      const response = await this.api.push(chunk.map(entry => entry.op));
      if (generation !== this.generation) {
        return;
      }
      const { docs, settled } = await this.queue.settle(response.results);
      if (generation !== this.generation) {
        return;
      }
      await this.store.accept(docs);
      if (settled === 0) {
        return; // answers for none of the ops sent: try again on the next cycle, not in a loop
      }
    }
  }

  private async pull(generation: number, poll: boolean): Promise<void> {
    // The whole event only with an empty queue: a change that did not reach the server keeps the copy it was made on.
    const full = this.fullPull && this.queue.pendingCount() === 0;
    const since = full ? null : this.store.cursor();
    // Nobody waits for the timer's poll: it yields to what a tap fetches. First load, Refresh data and retries do not.
    const response = await (poll && !full ? this.api.pull(since, 'low') : this.api.pull(since));
    if (generation === this.generation) {
      await this.store.applySync(response, new Date().toISOString());
      if (full && response.full) {
        this.fullPull = false;
      }
    }
  }

  private fail(failure: Failure): void {
    if (failure === 'unauthorized') {
      this.blocked = true; // nothing more is sent with a token the server no longer knows
      this.phase.set('error');
      return;
    }
    this.attempt++;
    this.phase.set(failure === 'offline' ? 'offline' : 'error');
  }

  /** After a cycle: again at once for changes made meanwhile, else retry with backoff or poll, only while visible. */
  private next(): void {
    if (this.blocked) {
      return;
    }
    const again = this.again;
    this.again = false;
    // A change made during a good cycle goes at once; after a failure it waits for the retry like the rest.
    if (again && this.attempt === 0) {
      void this.run();
      return;
    }
    if (this.connectivity.visible()) {
      if (this.attempt > 0) {
        this.schedule(retryDelay(this.attempt));
      } else {
        this.schedule(POLL_MS, true);
      }
    }
  }

  /** Runs a cycle after `ms`; `poll` marks the 30 s poll (retries and sends keep the default priority). */
  private schedule(ms: number, poll = false): void {
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run(poll);
    }, ms);
  }

  private clearTimer(): void {
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
  }
}
