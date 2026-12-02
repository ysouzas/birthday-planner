import { Component, computed, inject, input, output } from '@angular/core';

import { COMMON_TEXT } from '@core/common.i18n';
import { I18n } from '@core/i18n';

import { TABLES_TEXT } from './tables.i18n';

import type { SeatChip } from './seating-view';
import type { Id } from '@shared/models';

/** A table the person can be pinned to. */
export interface TableOption {
  id: Id;
  label: string;
}

export interface PinChoice {
  guestId: Id;
  tableId: Id;
}

/**
 * People as chips (dashed = still to confirm, "· bebê", "· fixado"). A tap opens the picker under the chips: choose a
 * table to pin the person there, or "Soltar" to give them back to the automatic seating. Dumb: the page writes.
 */
@Component({
  selector: 'app-guest-chips',
  templateUrl: './guest-chips.html',
  host: { class: 'flex flex-col gap-2' },
})
export class GuestChips {
  readonly chips = input.required<readonly SeatChip[]>();
  readonly options = input.required<readonly TableOption[]>();
  /** The chip whose picker is open here, if any. */
  readonly openId = input<Id | null>(null);
  readonly toggled = output<Id>();
  readonly pinned = output<PinChoice>();
  readonly unpinned = output<Id>();
  readonly closed = output();

  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.for(TABLES_TEXT);
  protected readonly common = this.i18n.for(COMMON_TEXT);
  protected readonly openChip = computed(() => this.chips().find(chip => chip.id === this.openId()) ?? null);

  private readonly chipBase =
    'inline-flex min-h-11 items-center gap-1 rounded-full border px-3 text-[13px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
  protected readonly actionClass =
    'flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

  protected chipClass(chip: SeatChip): string {
    return chip.pending
      ? `${this.chipBase} border-dashed border-line-strong`
      : `${this.chipBase} border-line bg-canvas`;
  }

  protected pin(chip: SeatChip, tableId: string): void {
    if (tableId !== '') {
      this.pinned.emit({ guestId: chip.id, tableId });
    }
  }
}
