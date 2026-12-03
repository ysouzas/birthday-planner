import { Component, computed, ElementRef, inject, Injector, signal, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { FilterChip } from '@components/filter-chip/filter-chip';
import { KpiTile } from '@components/kpi-tile/kpi-tile';
import { PageHeadingDirective } from '@components/page-heading/page-heading';
import { StatusPill } from '@components/status-pill/status-pill';
import { debounced } from '@core/debounced';
import { EventState } from '@core/event-state';
import { GroupsState } from '@core/groups-state';
import { GuestsState } from '@core/guests-state';
import { I18n } from '@core/i18n';
import { byData, focusAfterRender, neighbourOf } from '@core/list-focus';
import { listText } from '@core/list-format';
import { Store } from '@core/store';
import { Viewport } from '@core/viewport';
import { boxOfGuests, familyUnits } from '@shared/groups';
import { countsByStatus, effectiveRsvp, families, guestsById, headcount, isChildAge, isStaff } from '@shared/guests';

import { GuestBox } from './guest-box';
import { GuestNew } from './guest-new';
import { GuestPanel } from './guest-panel';
import { GuestRowItem } from './guest-row';
import {
  AGE_TEXT,
  childHint,
  matchesFilters,
  matchesSearch,
  normalize,
  parentNames,
  STATUS_TEXT,
  STATUS_TONE,
} from './guest-view';
import { GUESTS_TEXT } from './guests.i18n';

import type { GuestFilter, GuestRow, RowStatus } from './guest-view';
import type { KpiTone } from '@components/kpi-tile/kpi-tile';
import type { PillTone } from '@components/status-pill/status-pill';
import type { Family, GuestsById } from '@shared/guests';
import type { Guest, Id } from '@shared/models';

type TextKey = keyof typeof GUESTS_TEXT;

/** One household card: adults first, then the children. */
interface FamilyCard {
  key: Id;
  rows: GuestRow[];
}

interface Kpi {
  label: TextKey;
  value: number;
  tone: KpiTone;
  /** The filter it sets; null = everyone. */
  filter: GuestFilter | null;
}

interface Chip {
  label: string;
  filter: GuestFilter | null;
}

/**
 * Guests (docs/SPEC.md sections 7.1 and 10, docs/ui.md "Guests"): totals that filter, the RSVP bar, search,
 * chips, families grouped (adults, then children indented) and the crew apart. Phone: cards; desktop: a wide table.
 * Every number comes from the shared rules over the local copy.
 */
@Component({
  selector: 'app-guests',
  imports: [
    FilterChip,
    GuestBox,
    GuestNew,
    GuestPanel,
    GuestRowItem,
    KpiTile,
    PageHeadingDirective,
    RouterLink,
    StatusPill,
  ],
  templateUrl: './guests.html',
  host: { class: 'flex w-full flex-col gap-3' },
})
export class Guests {
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly store = inject(Store);
  private readonly state = inject(GuestsState);
  private readonly groups = inject(GroupsState);
  private readonly event = inject(EventState).event;
  protected readonly desktop = inject(Viewport).desktop;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  protected readonly t = this.i18n.for(GUESTS_TEXT);

  protected readonly query = signal('');
  protected readonly filters = signal<ReadonlySet<GuestFilter>>(new Set());
  /** Desktop: the guest shown in the side panel. */
  protected readonly selectedId = signal<Id | null>(null);
  protected readonly adding = signal(false);
  private readonly addButton = viewChild<ElementRef<HTMLButtonElement>>('addButton');

  /** Cold start without a copy: a placeholder instead of a misleading "no guests". */
  protected readonly loading = computed(
    () => !this.store.loaded() || (this.store.syncedAt() === null && this.state.guests().length === 0)
  );
  protected readonly empty = computed(() => this.state.guests().length === 0);

  private readonly byId = computed(() => guestsById(this.state.guests()));
  private readonly guests = computed(() => this.state.guests().filter(guest => !isStaff(guest)));
  private readonly crew = computed(() => this.state.guests().filter(isStaff));
  /** Guest id → the name of their family unit's box (guests in no box are left out). */
  private readonly boxNames = computed(() => {
    const boxes = this.groups.byId();
    return new Map(
      [...boxOfGuests(this.state.guests(), boxes)].map(([id, groupId]) => [id, boxes.get(groupId)?.name ?? ''])
    );
  });
  /** Everyone in a family unit with a host: they sit at the hosts table, so they never wait for a box. */
  private readonly hostFamilies = computed(
    () =>
      new Set(
        familyUnits(this.state.guests())
          .filter(members => members.some(member => member.host === true))
          .flatMap(members => members.map(member => member.id))
      )
  );

  protected readonly counts = computed(() => countsByStatus(this.state.guests()));
  private readonly people = computed(() =>
    headcount(this.state.guests(), this.event()?.headcountBasis ?? 'confirmedAndPending')
  );

  protected readonly kpis = computed((): Kpi[] => {
    const guests = this.guests();
    const counts = this.counts();
    return [
      { label: 'kpiGuests', value: guests.length, tone: 'plain', filter: null },
      { label: 'kpiAdults', value: guests.filter(g => !isChildAge(g)).length, tone: 'plain', filter: 'adults' },
      { label: 'kpiChildren', value: guests.filter(isChildAge).length, tone: 'plain', filter: 'children' },
      { label: 'kpiConfirmed', value: counts.confirmed, tone: 'ok', filter: 'confirmed' },
      { label: 'kpiPending', value: counts.pending, tone: 'warn', filter: 'pending' },
      { label: 'kpiDeclined', value: counts.declined, tone: 'bad', filter: 'declined' },
    ];
  });

  protected readonly rsvpBarLabel = computed(() => this.t('rsvpBar', { ...this.counts() }));

  /** "3 babies up to 3 do not pay. 13 children pay the kids menu. 2 crew do not count here." */
  protected readonly headcountNote = computed(() => {
    const { infants, payingChildren, staff } = this.people();
    return [
      this.plural(infants, 'infantsOne', 'infantsMany'),
      this.plural(payingChildren, 'payingOne', 'payingMany'),
      this.plural(staff, 'staffOne', 'staffMany'),
    ]
      .filter(Boolean)
      .join(' ');
  });

  protected readonly chips = computed((): Chip[] => [
    { label: this.t('filterAll'), filter: null },
    { label: this.t('filterAdults'), filter: 'adults' },
    { label: this.t('filterChildren'), filter: 'children' },
    { label: this.t('filterNoFamily'), filter: 'noFamily' },
  ]);

  private readonly visible = computed(() => {
    const byId = this.byId();
    const filters = this.filters();
    const query = normalize(this.query());
    const boxNames = this.boxNames();
    const hostFamilies = this.hostFamilies();
    return (guest: Guest): boolean => {
      const box = boxNames.get(guest.id) ?? null;
      const facts = { rsvp: effectiveRsvp(guest, byId), box, hostFamily: hostFamilies.has(guest.id) };
      return matchesFilters(guest, facts, filters) && matchesSearch(guest, box, query);
    };
  });

  protected readonly cards = computed((): FamilyCard[] =>
    families(this.state.guests()).flatMap(family => {
      const rows = this.familyRows(family);
      return rows.length ? [{ key: rows[0].guest.id, rows }] : [];
    })
  );

  /** The crew, apart: shown with no filter on (they are not guests), and found by the search. */
  protected readonly staffRows = computed((): GuestRow[] => {
    const visible = this.visible();
    return this.filters().size
      ? []
      : this.crew()
          .filter(visible)
          .map(guest => this.staffRow(guest));
  });

  /** Desktop table: families in order, then the crew. */
  protected readonly tableRows = computed(() => [...this.cards().flatMap(card => card.rows), ...this.staffRows()]);

  private readonly shownLabel = computed(() => {
    const n = this.cards().reduce((sum, card) => sum + card.rows.length, 0);
    return this.plural(n, 'shownOne', 'shownMany') || this.t('noMatch');
  });
  /** The count for screen readers, once the search stops changing (not on every keystroke). */
  protected readonly shownAnnouncement = debounced(this.shownLabel);

  protected readonly filtering = computed(() => this.filters().size > 0 || this.query().trim() !== '');

  /** The screen's main action, in the accent. */
  protected readonly addClass =
    'flex min-h-11 items-center justify-center rounded-lg bg-accent px-3.5 text-sm font-semibold text-on-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
  protected readonly sectionTitleClass =
    'font-display text-[0.8125rem] font-bold tracking-[0.06em] text-muted uppercase';

  protected statusTone(status: RowStatus): PillTone {
    return STATUS_TONE[status];
  }

  protected statusText(status: RowStatus): string {
    return this.t(STATUS_TEXT[status]);
  }

  protected ageText(guest: Guest): string {
    return this.t(AGE_TEXT[guest.ageGroup]);
  }

  protected isOn(filter: GuestFilter | null): boolean {
    const filters = this.filters();
    return filter === null ? filters.size === 0 : filters.has(filter);
  }

  /** A total shows only what it counts; pressing it again shows everyone. */
  protected isOnly(filter: GuestFilter | null): boolean {
    const filters = this.filters();
    return filter === null ? filters.size === 0 : filters.size === 1 && filters.has(filter);
  }

  protected selectOnly(filter: GuestFilter | null): void {
    this.filters.set(filter === null || this.isOnly(filter) ? new Set() : new Set([filter]));
  }

  /** Chips add up ("any"); "All" clears them. */
  protected toggle(filter: GuestFilter | null): void {
    if (filter === null) {
      this.filters.set(new Set());
      return;
    }
    const next = new Set(this.filters());
    if (!next.delete(filter)) {
      next.add(filter);
    }
    this.filters.set(next);
  }

  protected readonly panelLabel = computed(() => {
    const id = this.selectedId();
    const guest = id ? this.state.get(id) : undefined;
    return guest ? this.t('panelLabel', { name: guest.name }) : this.t('pickGuest');
  });

  protected select(id: Id | null): void {
    this.selectedId.set(id);
  }

  /** Desktop panel closed: back to the row that opened it. */
  protected closePanel(): void {
    const id = this.selectedId();
    this.selectedId.set(null);
    this.focusRow(id);
  }

  /** Desktop panel's guest deleted (told before the list drops it): the next row, else the previous, else the title. */
  protected guestDeleted(): void {
    const id = this.selectedId();
    const next =
      id === null
        ? null
        : neighbourOf(
            this.tableRows().map(row => row.guest.id),
            id
          );
    this.selectedId.set(null);
    this.focusRow(next);
  }

  private focusRow(id: Id | null): void {
    focusAfterRender(
      this.injector,
      () => (id === null ? null : byData(this.host, 'guest', id)?.querySelector('button')),
      () => this.host.querySelector<HTMLElement>('h1')
    );
  }

  /** The new guest opens at once: in the side panel on desktop, on its own screen on a phone. */
  protected created(id: Id): void {
    this.adding.set(false);
    if (this.desktop()) {
      this.selectedId.set(id);
      return;
    }
    void this.router.navigate(['/guests', id]);
  }

  protected cancelAdd(): void {
    this.adding.set(false);
    this.addButton()?.nativeElement.focus();
  }

  protected clearFilters(): void {
    this.filters.set(new Set());
    this.query.set('');
  }

  protected search(value: string): void {
    this.query.set(value);
  }

  private familyRows(family: Family): GuestRow[] {
    const byId = this.byId();
    const visible = this.visible();
    const headIds = new Set(family.adults.map(adult => adult.id));
    // Their own children; grandchildren and an adult child's partner hang under the family too.
    const childCount = family.children.filter(child => child.parentIds?.some(id => headIds.has(id))).length;
    const rows: GuestRow[] = [];
    family.adults.forEach((adult, index) => {
      if (!visible(adult)) {
        return;
      }
      const partner = family.adults.find(other => other.id !== adult.id);
      const isFirst = index === 0;
      rows.push({
        ...this.baseRow(adult, byId),
        indent: false,
        // The card says it once, on the first adult it shows; the table on every adult.
        line: rows.length === 0 ? this.familyLine(partner, childCount) : '',
        family: this.familyLine(partner, isFirst ? childCount : 0) || this.t('none'),
      });
    });
    for (const child of family.children.filter(visible)) {
      const parents = parentNames(child, byId);
      const parentsText = parents.length ? this.t('parentsOf', { names: this.joinNames(parents) }) : '';
      rows.push({
        ...this.baseRow(child, byId),
        indent: family.adults.length > 0,
        line: child.ageGroup === 'adult' ? this.adultChildLine(child, parentsText, byId) : this.childLine(child, byId),
        family: parentsText || this.adultChildLine(child, '', byId) || this.t('none'),
      });
    }
    return rows;
  }

  /** An adult under a family (an adult child, or their partner): "Casal com Guest B · Pais: Guest A". */
  private adultChildLine(guest: Guest, parentsText: string, byId: GuestsById): string {
    if (guest.ageGroup !== 'adult') {
      return '';
    }
    const partner = guest.partnerId ? byId.get(guest.partnerId) : undefined;
    const couple = partner?.partnerId === guest.id ? this.t('coupleWith', { name: partner.name }) : '';
    return [couple, parentsText].filter(Boolean).join(' · ');
  }

  private baseRow(guest: Guest, byId: GuestsById): Pick<GuestRow, 'guest' | 'status' | 'box' | 'pending'> {
    return {
      guest,
      status: effectiveRsvp(guest, byId),
      box: this.boxNames().get(guest.id) ?? null,
      pending: this.state.isPending(guest.id),
    };
  }

  private staffRow(guest: Guest): GuestRow {
    return {
      guest,
      status: 'staff',
      box: this.boxNames().get(guest.id) ?? null,
      indent: false,
      line: guest.notes ?? '',
      family: this.t('none'),
      pending: this.state.isPending(guest.id),
    };
  }

  /** "Casal com Guest B · 2 filhos", "1 child" or nothing. */
  private familyLine(partner: Guest | undefined, children: number): string {
    return [
      partner ? this.t('coupleWith', { name: partner.name }) : '',
      this.plural(children, 'childrenOne', 'childrenMany'),
    ]
      .filter(Boolean)
      .join(' · ');
  }

  /** "Child · counts only with a parent", "Baby · up to 3", "Child · the parents are not going". */
  private childLine(child: Guest, byId: GuestsById): string {
    const hint = childHint(child, byId);
    const age = this.ageText(child);
    if (hint === 'parentsDeclined' || hint === 'waitsForParent') {
      return `${age} · ${this.t(`hint_${hint}`)}`;
    }
    if (child.ageGroup === 'infant') {
      return `${age} · ${this.t('hint_infant')}`;
    }
    return hint === 'withParent' ? `${age} · ${this.t('hint_withParent')}` : age;
  }

  private joinNames(names: string[]): string {
    return listText(this.i18n.locale(), names);
  }

  /** The text for `n` (singular or plural), or '' when there is none. */
  private plural(n: number, one: TextKey, many: TextKey): string {
    if (n === 0) {
      return '';
    }
    return n === 1 ? this.t(one) : this.t(many, { n });
  }
}
