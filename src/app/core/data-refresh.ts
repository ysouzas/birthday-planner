import { computed, inject, Service, signal } from '@angular/core';

import { Connectivity } from './connectivity';
import { Sync } from './sync';

/** Where a running refresh is: sending this device's changes, or downloading the whole event. */
export type RefreshStep = 'sending' | 'downloading';

/**
 * How the last refresh ended. `done`: the copy was replaced. `pending`: changes are still waiting, nothing was
 * dropped. `offline`: no connection, nothing was dropped. `failed`: the server did not answer, nothing was dropped.
 */
export type RefreshOutcome = 'done' | 'pending' | 'offline' | 'failed';

/**
 * "Atualizar dados" (docs/SPEC.md section 8): drops this device's copy of the event and downloads it all again,
 * keeping the identity (no new approval). Pending changes are never lost: they are sent first, and while any is still
 * waiting nothing is dropped. Online only. The copy is replaced in one go once the full answer arrives
 * (`Sync.reload`), so the state services, which read the `Store`, show the fresh data by themselves.
 *
 * Provided by the screen that offers it, so its last outcome is not shown again on a later visit.
 */
@Service({ autoProvided: false })
export class DataRefresh {
  private readonly sync = inject(Sync);
  private readonly connectivity = inject(Connectivity);

  private readonly workingState = signal(false);
  private readonly outcomeState = signal<RefreshOutcome | null>(null);
  private readonly leftState = signal(0);

  /** False while the device has no connection: the action is disabled and says why. */
  readonly online = this.connectivity.online;
  readonly working = this.workingState.asReadonly();
  /** What the running refresh is doing; null when none runs. */
  readonly step = computed<RefreshStep | null>(() => {
    if (!this.workingState()) {
      return null;
    }
    return this.sync.pendingCount() > 0 ? 'sending' : 'downloading';
  });
  readonly outcome = this.outcomeState.asReadonly();
  /** Changes still waiting when the last refresh stopped (`pending`). */
  readonly leftPending = this.leftState.asReadonly();

  /** Runs the refresh once; a second call while one runs is ignored. */
  async refresh(): Promise<RefreshOutcome | null> {
    if (this.workingState()) {
      return null;
    }
    this.outcomeState.set(null);
    if (!this.connectivity.online()) {
      return this.finish('offline');
    }
    this.workingState.set(true);
    try {
      const landed = await this.sync.reload();
      return this.finish(landed ? 'done' : this.whyNot());
    } finally {
      this.workingState.set(false);
    }
  }

  /** Forgets the last outcome (the person asks again). */
  clear(): void {
    this.outcomeState.set(null);
  }

  private whyNot(): RefreshOutcome {
    if (this.sync.pendingCount() > 0) {
      return 'pending';
    }
    return this.connectivity.online() ? 'failed' : 'offline';
  }

  private finish(outcome: RefreshOutcome): RefreshOutcome {
    this.leftState.set(this.sync.pendingCount());
    this.outcomeState.set(outcome);
    return outcome;
  }
}
