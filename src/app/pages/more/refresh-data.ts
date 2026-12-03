import { Component, computed, inject, signal } from '@angular/core';

import { ConfirmRow } from '@components/confirm-row/confirm-row';
import { DataRefresh } from '@core/data-refresh';
import { I18n } from '@core/i18n';

import { MORE_TEXT } from './more.i18n';

import type { RefreshOutcome, RefreshStep } from '@core/data-refresh';

type TextKey = keyof typeof MORE_TEXT;

const STEP_TEXT: Record<RefreshStep, TextKey> = {
  sending: 'refreshSending',
  downloading: 'refreshDownloading',
};

/** What the person reads during and after a refresh, in the colour of its status. */
interface RefreshMessage {
  text: string;
  tone: 'text-muted' | 'text-ok' | 'text-warn';
}

/**
 * "Refresh data" in "This device" of More (every device): asks first, then drops this device's copy and downloads
 * everything again (`core/data-refresh`). Disabled offline with the reason next to it; progress and the outcome go to
 * a polite live region.
 */
@Component({
  selector: 'app-refresh-data',
  imports: [ConfirmRow],
  providers: [DataRefresh],
  templateUrl: './refresh-data.html',
  host: { class: 'contents' },
})
export class RefreshData {
  private readonly i18n = inject(I18n);
  protected readonly refresh = inject(DataRefresh);
  protected readonly t = this.i18n.for(MORE_TEXT);

  protected readonly confirming = signal(false);

  protected readonly buttonClass =
    'flex min-h-11 w-full items-center justify-center rounded-lg border border-line-strong bg-surface px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 aria-disabled:opacity-60';

  /** The step while it runs, else how the last refresh ended. */
  protected readonly message = computed<RefreshMessage | null>(() => {
    const step = this.refresh.step();
    if (step) {
      return { text: this.t(STEP_TEXT[step]), tone: 'text-muted' };
    }
    const outcome = this.refresh.outcome();
    return outcome ? { text: this.outcomeText(outcome), tone: outcome === 'done' ? 'text-ok' : 'text-warn' } : null;
  });

  /** While it runs the button keeps the focus (`aria-disabled`, not `disabled`) and a tap does nothing. */
  protected ask(): void {
    if (this.refresh.working()) {
      return;
    }
    this.refresh.clear();
    this.confirming.set(true);
  }

  protected confirm(trigger: HTMLButtonElement): void {
    this.confirming.set(false);
    trigger.focus();
    void this.refresh.refresh();
  }

  /** Back to the button that asked, so keyboard and screen reader users keep their place. */
  protected cancel(trigger: HTMLButtonElement): void {
    this.confirming.set(false);
    trigger.focus();
  }

  private outcomeText(outcome: RefreshOutcome): string {
    switch (outcome) {
      case 'done':
        return this.t('refreshDone');
      case 'pending': {
        const n = this.refresh.leftPending();
        return n === 1 ? this.t('refreshPendingOne') : this.t('refreshPendingMany', { n });
      }
      case 'offline':
        return this.t('refreshOfflineResult');
      case 'failed':
        return this.t('refreshFailed');
    }
  }
}
