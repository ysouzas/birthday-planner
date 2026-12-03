import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ConfirmRow } from '@components/confirm-row/confirm-row';
import { PageHeadingDirective } from '@components/page-heading/page-heading';
import { I18n } from '@core/i18n';
import { Identity } from '@core/identity';
import { relativeTime } from '@core/relative-time';
import { EMPTY_ACTION, TrashState } from '@core/trash-state';

import { TRASH_TEXT } from './trash.i18n';

import type { TrashItem } from '@shared/sync';

const DAY_MS = 86_400_000;

/** How the screen shows one entry. */
interface TrashRow {
  undoId: string;
  label: string;
  kind: string;
  deleted: string;
  expires: string;
}

/**
 * "Trash" (docs/SPEC.md section 7.5): what was deleted in the last 7 days, newest first, with who deleted it,
 * when, and when it goes for good. Any device restores; an admin can empty it (asked first). Online only.
 */
@Component({
  selector: 'app-trash',
  imports: [ConfirmRow, PageHeadingDirective, RouterLink],
  templateUrl: './trash.html',
  host: { class: 'flex w-full flex-col gap-3 lg:max-w-2xl' },
})
export class Trash {
  private readonly i18n = inject(I18n);
  protected readonly state = inject(TrashState);
  protected readonly isAdmin = inject(Identity).isAdmin;
  protected readonly t = this.i18n.for(TRASH_TEXT);
  protected readonly emptyAction = EMPTY_ACTION;

  protected readonly confirmingEmpty = signal(false);
  /** The last action that worked, for the live region. */
  protected readonly announcement = signal('');

  protected readonly rows = computed(() => this.state.items().map(item => this.rowOf(item)));
  protected readonly emptyMessage = computed(() => {
    const n = this.state.count();
    return n === 1 ? this.t('emptyConfirmOne') : this.t('emptyConfirm', { n });
  });

  protected readonly buttonClass =
    'flex min-h-11 items-center justify-center rounded-lg border border-line-strong bg-surface px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60';

  constructor() {
    void this.state.load();
  }

  protected errorFor(id: string): string | null {
    const error = this.state.actionError();
    return error?.id === id ? error.message : null;
  }

  protected async restore(row: TrashRow): Promise<void> {
    this.announcement.set('');
    if (await this.state.restore(row.undoId)) {
      this.announcement.set(this.t('restored', { label: row.label }));
    }
  }

  protected async confirmEmpty(): Promise<void> {
    this.confirmingEmpty.set(false);
    this.announcement.set('');
    if (await this.state.empty()) {
      this.announcement.set(this.t('emptied'));
    }
  }

  protected cancelEmpty(trigger: HTMLButtonElement): void {
    this.confirmingEmpty.set(false);
    trigger.focus();
  }

  private rowOf(item: TrashItem): TrashRow {
    const label = item.label.trim() || this.t('noLabel');
    const when = relativeTime(item.deletedAt, this.state.now(), this.i18n.locale());
    return {
      undoId: item.undoId,
      label,
      kind: this.t(`kind_${item.target}`),
      deleted: this.t('deletedBy', { who: item.deletedBy, when }),
      expires: this.expiresText(item.expiresAt),
    };
  }

  /** Whole days left, rounded up: an entry that goes in 30 hours "goes in 2 days". */
  private expiresText(expiresAt: string): string {
    const left = Date.parse(expiresAt) - this.state.now();
    const days = Number.isNaN(left) ? 0 : Math.ceil(left / DAY_MS);
    if (days <= 0) {
      return this.t('expiresToday');
    }
    return days === 1 ? this.t('expiresOne') : this.t('expiresMany', { n: days });
  }
}
