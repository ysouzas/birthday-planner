import { Component, computed, DestroyRef, inject, signal } from '@angular/core';

import { translateApiError } from '@core/api-error.i18n';
import { I18n } from '@core/i18n';
import { Sync } from '@core/sync';

import { ConflictCard } from '../conflict-card/conflict-card';
import { SYNC_BAR_TEXT } from './sync-bar.i18n';

import type { Translate } from '@core/i18n';

/** How often "há X" is refreshed while the bar is on screen. */
export const CLOCK_TICK_MS = 30_000;

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Under this, "agora" / "now" reads better than a count of seconds. */
const JUST_NOW_MS = 45 * SECOND;

/** "há 12 minutos" / "12 minutes ago" in the given locale. */
export function relativeTime(fromMs: number, nowMs: number, locale: string): string {
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const elapsed = Math.max(0, nowMs - fromMs);
  if (elapsed < JUST_NOW_MS) {
    return format.format(0, 'second');
  }
  if (elapsed < HOUR) {
    return format.format(-Math.round(elapsed / MINUTE), 'minute');
  }
  if (elapsed < DAY) {
    return format.format(-Math.round(elapsed / HOUR), 'hour');
  }
  return format.format(-Math.round(elapsed / DAY), 'day');
}

/** "1 alteração aguardando" / "3 alterações aguardando". */
function waitingText(t: Translate<typeof SYNC_BAR_TEXT>, n: number): string {
  if (n === 0) {
    return t('waitingNone');
  }
  return n === 1 ? t('waitingOne') : t('waitingMany', { n });
}

/**
 * The sync indicator at the top of every signed-in screen (mockup board "Offline e conflito"): a status pill, the
 * offline banner with the queued count and the last sync, refused changes, and the conflicts to decide. Status
 * changes are announced politely; the routine "Sincronizando" every poll is not.
 */
@Component({
  selector: 'app-sync-bar',
  imports: [ConflictCard],
  templateUrl: './sync-bar.html',
})
export class SyncBar {
  private readonly i18n = inject(I18n);
  private readonly sync = inject(Sync);
  protected readonly t = this.i18n.for(SYNC_BAR_TEXT);
  private readonly now = signal(Date.now());

  protected readonly status = this.sync.status;
  protected readonly pending = this.sync.pendingCount;
  protected readonly conflicts = this.sync.conflicts;
  protected readonly persistent = this.sync.persistent;
  protected readonly conflictsOpen = signal(false);

  protected readonly pill = computed(() => {
    switch (this.status()) {
      case 'offline':
        return { text: this.t('offline'), tone: 'pill-warn' };
      case 'error':
        return { text: this.t('retrying'), tone: 'pill-warn' };
      case 'syncing':
        return { text: this.t('syncing'), tone: 'pill-info' };
      case 'synced':
        return this.pending() > 0
          ? { text: waitingText(this.t, this.pending()), tone: 'pill-warn' }
          : { text: this.t('synced'), tone: 'pill-ok' };
    }
  });
  /** What a screen reader hears: connection and queue changes, never the routine poll. */
  protected readonly announcement = computed(() => {
    const status = this.status();
    if (status === 'offline' || status === 'error') {
      return `${status === 'offline' ? this.t('offline') : this.t('retrying')}. ${this.waiting()}`;
    }
    return this.pending() > 0 ? this.waiting() : this.t('synced');
  });
  protected readonly troubled = computed(() => this.status() === 'offline' || this.status() === 'error');
  protected readonly waiting = computed(() => waitingText(this.t, this.pending()));
  protected readonly lastSynced = computed(() => {
    const at = this.sync.lastSyncedAt();
    const time = at ? Date.parse(at) : Number.NaN;
    return Number.isNaN(time)
      ? this.t('neverSynced')
      : this.t('lastSynced', { when: relativeTime(time, this.now(), this.i18n.locale()) });
  });
  protected readonly conflictsText = computed(() => {
    const n = this.conflicts().reduce((sum, record) => sum + record.conflicts.length, 0);
    return n === 1 ? this.t('conflictsOne') : this.t('conflictsMany', { n });
  });
  protected readonly refused = computed(() =>
    this.sync.refused().map(item => ({
      opId: item.opId,
      text: this.t('refused', { reason: translateApiError(item.issue, this.i18n.lang()) }),
    }))
  );

  constructor() {
    const tick = setInterval(() => this.now.set(Date.now()), CLOCK_TICK_MS);
    inject(DestroyRef).onDestroy(() => clearInterval(tick));
  }

  protected toggleConflicts(): void {
    this.conflictsOpen.update(open => !open);
  }

  protected dismiss(opId: string): void {
    this.sync.dismissRefused(opId);
  }
}
