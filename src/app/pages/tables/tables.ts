import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { PageHeadingDirective } from '@components/page-heading/page-heading';
import { Announcer } from '@core/announcer';
import { COMMON_TEXT } from '@core/common.i18n';
import { EventState } from '@core/event-state';
import { GroupsState } from '@core/groups-state';
import { GuestsState } from '@core/guests-state';
import { I18n } from '@core/i18n';
import { listText } from '@core/list-format';
import { Identity } from '@core/identity';
import { TablesState } from '@core/tables-state';
import { TABLE_LAYOUTS } from '@shared/models';
import { MAX_TABLE_CAPACITY } from '@shared/seating';

import { GuestChips } from './guest-chips';
import { seatingView } from './seating-view';
import { TABLES_TEXT } from './tables.i18n';

import type { PinChoice, TableOption } from './guest-chips';
import type { SeatTone, TableView } from './seating-view';
import type { Id, TableLayout } from '@shared/models';
import type { SeatingWarning } from '@shared/seating';

type TextKey = keyof typeof TABLES_TEXT;

const LAYOUT_TEXT: Record<TableLayout, TextKey> = { separate: 'layout_separate', rows: 'layout_rows' };
const PILL: Record<SeatTone, string> = { ok: 'pill-ok', warn: 'pill-warn', bad: 'pill-bad' };
const FILL: Record<SeatTone, string> = { ok: 'bg-ok-fill', warn: 'bg-warn-fill', bad: 'bg-bad-fill' };
/** Forced colours drop backgrounds: the fill keeps its shape in the system text colour. */
const FORCED_FILL = 'forced-colors:forced-color-adjust-none forced-colors:bg-[color:CanvasText]';

/** Where a picker is open: the same person can show in a table and in the "no family" list. */
interface Pinning {
  place: string;
  guestId: Id;
}

/**
 * "Tables by affinity" (docs/SPEC.md sections 7.4, 17 and 20; docs/ui.md): the seating is always automatic, derived
 * with `autoSeat` from the guests, their family boxes and lines, the tables and event settings and never stored. An admin sets the layout and the
 * default capacity and confirms the capacity with the venue (event settings: the API refuses them from any other
 * device); anyone creates tables and pins (or unpins) someone by hand. Only those writes reach the queue.
 */
@Component({
  selector: 'app-tables',
  imports: [GuestChips, NgTemplateOutlet, PageHeadingDirective, RouterLink],
  templateUrl: './tables.html',
  host: { class: 'flex w-full flex-col gap-2.5' },
})
export class Tables {
  private readonly i18n = inject(I18n);
  private readonly guests = inject(GuestsState);
  private readonly groups = inject(GroupsState);
  private readonly tables = inject(TablesState);
  private readonly eventState = inject(EventState);
  protected readonly t = this.i18n.for(TABLES_TEXT);
  private readonly common = this.i18n.for(COMMON_TEXT);
  private readonly announcer = inject(Announcer);

  protected readonly event = this.eventState.event;
  /** Event settings are offered to admins only, so a user device never queues a change the API would refuse. */
  protected readonly canEditSettings = inject(Identity).isAdmin;
  protected readonly view = computed(() => {
    const event = this.event();
    return event ? seatingView(this.guests.guests(), this.groups.groups(), this.tables.tables(), event) : null;
  });
  protected readonly options = computed<TableOption[]>(() =>
    (this.view()?.tables ?? []).map(table => ({ id: table.id, label: this.tableLabel(table) }))
  );
  /** Over-capacity shows on its table card; the rest are listed. */
  protected readonly warnings = computed(() =>
    (this.view()?.warnings ?? []).flatMap(warning => this.warningText(warning) ?? [])
  );

  protected readonly pinning = signal<Pinning | null>(null);
  protected readonly capacityError = signal(false);
  protected readonly layouts = TABLE_LAYOUTS.map(layout => ({ value: layout, label: LAYOUT_TEXT[layout] }));
  protected readonly maxCapacity = MAX_TABLE_CAPACITY;

  protected readonly sectionTitleClass =
    'font-display text-[0.8125rem] font-bold tracking-[0.06em] text-muted uppercase';
  protected readonly focusClass = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
  /** Inside the clipped layout group: an outline drawn outside the option would be cut off by the group's edge. */
  protected readonly insetFocusClass =
    'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent';
  protected readonly buttonClass = `flex min-h-11 flex-none items-center justify-center rounded-lg border border-line-strong bg-surface px-3 text-sm font-semibold ${this.focusClass}`;

  protected tableLabel(table: TableView): string {
    if (table.name) {
      return table.name;
    }
    if (table.forHosts) {
      return this.t('hostsTable');
    }
    if (table.forStaff) {
      return this.t('staffTable');
    }
    return this.t('tableName', { n: table.position });
  }

  protected pillClass(table: TableView): string {
    return PILL[table.tone];
  }

  protected fillClass(table: TableView): string {
    return `h-full rounded-full ${FILL[table.tone]} ${FORCED_FILL}`;
  }

  protected occupancy(table: TableView): string {
    const params = { taken: table.seatsTaken, capacity: table.capacity };
    return table.tone === 'warn' ? this.t('occupancyPending', params) : this.t('occupancy', params);
  }

  protected overText(over: number): string {
    return over === 1 ? this.t('overOne') : this.t('overMany', { n: over });
  }

  protected count(n: number, one: TextKey, many: TextKey): string {
    return n === 1 ? this.t(one) : this.t(many, { n });
  }

  // Pinning --------------------------------------------------------------------------------------------------------

  protected openIn(place: string): Id | null {
    const pinning = this.pinning();
    return pinning?.place === place ? pinning.guestId : null;
  }

  protected toggle(place: string, guestId: Id): void {
    const open = this.pinning();
    this.pinning.set(open?.place === place && open.guestId === guestId ? null : { place, guestId });
  }

  protected closePicker(): void {
    this.pinning.set(null);
  }

  /** Pins to a stored table; a table the algorithm opened is stored first, so the pin has something to point at. */
  protected async pin({ guestId, tableId }: PinChoice): Promise<void> {
    const table = this.view()?.tables.find(candidate => candidate.id === tableId);
    if (!table) {
      return;
    }
    const target = table.stored ? table.id : await this.storeOpened(table);
    await this.guests.patch(guestId, { tableId: target, tableLocked: true });
    this.closePicker();
  }

  /** Back to the automatic seating: the pin is the only thing stored, so both fields are cleared. */
  protected async unpin(guestId: Id): Promise<void> {
    await this.guests.patch(guestId, { tableId: null, tableLocked: null });
    this.closePicker();
  }

  /** An empty stored table with the default capacity: the seating fills it on its own. */
  protected async createTable(): Promise<void> {
    const event = this.event();
    if (!event) {
      return;
    }
    const n = this.tables.tables().length + 1;
    await this.storeTable(this.t('tableName', { n }), event.defaultTableCapacity);
  }

  protected unlinkedText(table: TableView): string {
    const names = table.chips.filter(chip => chip.unlinked).map(chip => chip.id);
    return this.t('unlinkedNote', { names: this.names(names) });
  }

  protected hasUnlinked(table: TableView): boolean {
    return table.chips.some(chip => chip.unlinked);
  }

  // Event settings -------------------------------------------------------------------------------------------------

  protected setLayout(tableLayout: TableLayout): void {
    if (this.canEditSettings() && this.event()?.tableLayout !== tableLayout) {
      void this.eventState.patch({ tableLayout });
    }
  }

  protected confirmCapacity(): void {
    if (this.canEditSettings()) {
      void this.eventState.patch({ tableCapacityConfirmed: true });
    }
  }

  /** Whole seats from 1 to the maximum; anything else puts the current value back and says why. */
  protected setCapacity(input: HTMLInputElement): void {
    if (!this.canEditSettings()) {
      return;
    }
    const current = this.event()?.defaultTableCapacity;
    const value = Number(input.value);
    const valid = input.value.trim() !== '' && Number.isInteger(value) && value >= 1 && value <= MAX_TABLE_CAPACITY;
    this.capacityError.set(!valid);
    if (!valid) {
      input.value = String(current ?? '');
      // Read a moment after the change, once focus has moved on.
      const message = this.t('capacityInvalid', { max: MAX_TABLE_CAPACITY });
      this.announcer.announce(this.common('fieldError', { field: this.t('capacityLabel'), message }));
      return;
    }
    if (value !== current) {
      void this.eventState.patch({ defaultTableCapacity: value });
    }
  }

  private async storeTable(
    name: string,
    capacity: number,
    marks: Pick<TableView, 'forHosts' | 'forStaff'> = { forHosts: false, forStaff: false }
  ): Promise<Id> {
    const order = Math.max(0, ...this.tables.tables().map(table => table.order)) + 1;
    return this.tables.put({
      name,
      capacity,
      order,
      ...(marks.forHosts && { forHosts: true }),
      ...(marks.forStaff && { forStaff: true }),
    });
  }

  /** A table the algorithm opened, stored as it is shown (the hosts and staff tables keep their mark). */
  private storeOpened(table: TableView): Promise<Id> {
    return this.storeTable(this.tableLabel(table), table.capacity, table);
  }

  private warningText(warning: SeatingWarning): string | null {
    switch (warning.code) {
      case 'overCapacity':
        return null;
      case 'groupLargerThanTable':
        return this.t('warn_groupLargerThanTable', {
          names: this.names(warning.guestIds),
          seats: warning.seats,
          capacity: warning.capacity,
        });
      case 'maxTablesReached':
        return this.t('warn_maxTablesReached', { names: this.names(warning.guestIds), max: warning.maxTables });
      case 'noRoomForWildcard':
        return this.t('warn_noRoomForWildcard', { names: this.names(warning.guestIds) });
      case 'pinnedTableMissing':
        return this.t('warn_pinnedTableMissing', { name: this.names([warning.guestId]) });
    }
  }

  private names(ids: readonly Id[]): string {
    const names = ids.flatMap(id => this.guests.get(id)?.name ?? []);
    return listText(this.i18n.locale(), names);
  }
}
