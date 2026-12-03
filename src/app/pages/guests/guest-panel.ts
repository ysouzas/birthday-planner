import { Component, computed, inject, input, linkedSignal, output } from '@angular/core';

import { ConfirmRow } from '@components/confirm-row/confirm-row';
import { PageHeadingDirective } from '@components/page-heading/page-heading';
import { StatusPill } from '@components/status-pill/status-pill';
import { GuestsState } from '@core/guests-state';
import { I18n } from '@core/i18n';
import { listText } from '@core/list-format';
import { TablesState } from '@core/tables-state';
import { Undo } from '@core/undo';
import { effectiveRsvp, guestsById, isChildAge } from '@shared/guests';

import { GuestForm } from './guest-form';
import { AGE_TEXT, childHint, STATUS_TEXT, STATUS_TONE } from './guest-view';
import { GUESTS_TEXT } from './guests.i18n';

import type { RowStatus } from './guest-view';
import type { Guest, Id, Rsvp } from '@shared/models';

type TextKey = keyof typeof GUESTS_TEXT;

interface RsvpOption {
  value: Rsvp;
  label: TextKey;
  /** Fill of the chosen option, in its status colour. */
  checkedClass: string;
}

const RSVP_OPTIONS: readonly RsvpOption[] = [
  {
    value: 'confirmed',
    label: 'rsvpConfirm',
    checkedClass: 'peer-checked:border-ok peer-checked:bg-ok-bg peer-checked:text-ok',
  },
  {
    value: 'pending',
    label: 'rsvpPending',
    checkedClass: 'peer-checked:border-warn peer-checked:bg-warn-bg peer-checked:text-warn',
  },
  {
    value: 'declined',
    label: 'rsvpDecline',
    checkedClass: 'peer-checked:border-bad peer-checked:bg-bad-bg peer-checked:text-bad',
  },
];

let nextId = 0;

/**
 * One guest, to see and change: the RSVP as a segmented control, then the family links and box, dietary restriction,
 * phone, notes and table. The phone route shows it full screen; the desktop list shows it as a side panel.
 * Every change goes through `GuestsState` (queue first, on screen at once).
 */
@Component({
  selector: 'app-guest-panel',
  imports: [ConfirmRow, GuestForm, PageHeadingDirective, StatusPill],
  templateUrl: './guest-panel.html',
  host: { class: 'flex flex-col gap-4' },
})
export class GuestPanel {
  readonly guestId = input.required<Id>();
  /** 1 on its own screen (phone), 2 beside the list (desktop). */
  readonly headingLevel = input<1 | 2>(2);
  readonly closable = input(false);
  readonly closed = output();
  /** The guest is being deleted: the page leaves it (told first, so the list still shows where it was). */
  readonly deleted = output();

  private readonly i18n = inject(I18n);
  private readonly state = inject(GuestsState);
  private readonly tables = inject(TablesState);
  private readonly undo = inject(Undo);
  protected readonly t = this.i18n.for(GUESTS_TEXT);

  /** Closed again whenever another guest is shown. */
  protected readonly confirmingDelete = linkedSignal({ source: this.guestId, computation: () => false });
  protected readonly uid = `guest-panel-${++nextId}`;
  protected readonly rsvpOptions = RSVP_OPTIONS;
  protected readonly labelClass = 'text-xs text-muted';
  protected readonly optionClass =
    'flex min-h-11 items-center justify-center rounded-lg border border-line-strong bg-surface px-2 text-sm font-semibold peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent';

  private readonly byId = computed(() => guestsById(this.state.guests()));
  protected readonly guest = computed(() => this.state.get(this.guestId()));
  protected readonly pending = computed(() => this.state.isPending(this.guestId()));

  protected readonly status = computed((): RowStatus | null => {
    const guest = this.guest();
    if (!guest) {
      return null;
    }
    return guest.ageGroup === 'staff' ? 'staff' : effectiveRsvp(guest, this.byId());
  });

  /** Why a child's answer does not count as given. */
  protected readonly rsvpNote = computed(() => {
    const guest = this.guest();
    if (!guest || !isChildAge(guest)) {
      return '';
    }
    const hint = childHint(guest, this.byId());
    if (hint === 'parentsDeclined') {
      return this.t('rsvpParentsDeclined');
    }
    return hint === 'waitsForParent' ? this.t('rsvpWaitsForParent') : '';
  });

  protected readonly children = computed(() => {
    const id = this.guestId();
    return this.joinNames(
      this.state
        .guests()
        .filter(guest => guest.parentIds?.includes(id))
        .map(guest => guest.name)
    );
  });

  protected readonly tableText = computed(() => {
    const guest = this.guest();
    const table = guest?.tableId ? this.tables.get(guest.tableId) : undefined;
    return table && guest?.tableLocked ? this.t('tablePinned', { name: table.name }) : this.t('tableAuto');
  });

  protected statusText(status: RowStatus): string {
    return this.t(STATUS_TEXT[status]);
  }

  protected statusTone(status: RowStatus) {
    return STATUS_TONE[status];
  }

  protected ageText(guest: Guest): string {
    return this.t(AGE_TEXT[guest.ageGroup]);
  }

  protected setRsvp(rsvp: Rsvp): void {
    void this.state.setRsvp(this.guestId(), rsvp);
  }

  /**
   * One delete op: the server clears the couple and parent links to this guest (shown at once by the store). Then
   * "Guest A moved to the trash · Undo" (core/undo.ts).
   */
  protected async remove(): Promise<void> {
    this.confirmingDelete.set(false);
    const id = this.guestId();
    const name = this.guest()?.name ?? '';
    this.deleted.emit();
    this.undo.offerDelete(await this.state.remove(id), name);
  }

  /** Back to the button that asked, so keyboard and screen reader users keep their place. */
  protected cancelDelete(trigger: HTMLButtonElement): void {
    this.confirmingDelete.set(false);
    trigger.focus();
  }

  private joinNames(names: string[]): string {
    return listText(this.i18n.locale(), names);
  }
}
