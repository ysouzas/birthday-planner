import { afterNextRender, Component, computed, inject, Injector, linkedSignal, signal } from '@angular/core';
import { form, FormField } from '@angular/forms/signals';
import { RouterLink } from '@angular/router';

import { PageHeadingDirective } from '@components/page-heading/page-heading';
import { Segmented } from '@components/segmented/segmented';
import { COMMON_TEXT } from '@core/common.i18n';
import { EventState } from '@core/event-state';
import { I18n } from '@core/i18n';
import { Identity } from '@core/identity';
import { Sync } from '@core/sync';
import { HEADCOUNT_BASES, TABLE_LAYOUTS, WILDCARD_MODES } from '@shared/models';

import { changedFields, checkSettings, modelOf, newEventFields } from './settings-form';
import { SETTINGS_TEXT } from './settings.i18n';

import type { SettingsField, SettingsModel } from './settings-form';
import type { SegmentOption } from '@components/segmented/segmented';
import type { HeadcountBasis, TableLayout, WildcardMode } from '@shared/models';

type TextKey = keyof typeof SETTINGS_TEXT;

const WILDCARD_TEXT: Record<WildcardMode, TextKey> = {
  'fill-then-group': 'wildcard_fillThenGroup',
  'group-only': 'wildcard_groupOnly',
  'fill-only': 'wildcard_fillOnly',
};

const FIELD_ERROR: Partial<Record<SettingsField, TextKey>> = {
  name: 'error_name',
  date: 'error_date',
  venueNote: 'error_venueNote',
  plannedBudget: 'error_plannedBudget',
  defaultTableCapacity: 'error_defaultTableCapacity',
  maxTables: 'error_maxTables',
};

/** The fields in the order the screen shows them, to find the first refused one. */
const SCREEN_ORDER: readonly SettingsField[] = [
  'name',
  'date',
  'venueNote',
  'plannedBudget',
  'headcountBasis',
  'tableLayout',
  'defaultTableCapacity',
  'tableCapacityConfirmed',
  'maxTables',
  'wildcardMode',
];

/**
 * "Party settings" (docs/SPEC.md section 10, docs/ui.md "Party settings"): name, date and venue, the spending
 * ceiling, the headcount basis and the table settings, written through the queue like any change (works offline).
 * Checked with the same readers as the API before anything is queued; only changed fields are sent. The old
 * affinity level labels stay in the file, unused, and are not edited. Shown to admins only, but this is not a
 * security boundary: the event is a synced doc any approved device may patch (Tables does, for layout and capacity).
 */
@Component({
  selector: 'app-settings',
  imports: [FormField, PageHeadingDirective, RouterLink, Segmented],
  templateUrl: './settings.html',
  host: { class: 'flex w-full flex-col gap-3 lg:max-w-2xl' },
})
export class Settings {
  private readonly i18n = inject(I18n);
  private readonly eventState = inject(EventState);
  private readonly sync = inject(Sync);
  private readonly injector = inject(Injector);
  protected readonly isAdmin = inject(Identity).isAdmin;
  protected readonly t = this.i18n.for(SETTINGS_TEXT);
  protected readonly common = this.i18n.for(COMMON_TEXT);

  private readonly event = this.eventState.event;
  /** Before the first sync there is no way to know whether the event exists: wait instead of creating one. */
  protected readonly ready = computed(() => this.event() !== null || this.sync.lastSyncedAt() !== null);

  /** Filled once the event is known: a sync while the person types does not wipe the form. */
  protected readonly model = linkedSignal<boolean, SettingsModel>({
    source: () => this.event() !== null,
    computation: () => modelOf(this.event()),
  });
  protected readonly settingsForm = form(this.model);

  /** Fields refused at the last save; cleared field by field as the person fixes them on the next save. */
  protected readonly invalid = signal<ReadonlySet<SettingsField>>(new Set());
  protected readonly status = signal('');
  /** A saved change still in the queue (offline, or before the next sync). */
  protected readonly pending = computed(() => this.eventState.isPending());

  protected readonly basisOptions = computed<SegmentOption<HeadcountBasis>[]>(() =>
    HEADCOUNT_BASES.map(basis => ({ value: basis, label: this.t(`basis_${basis}`) }))
  );
  protected readonly layoutOptions = computed<SegmentOption<TableLayout>[]>(() =>
    TABLE_LAYOUTS.map(layout => ({ value: layout, label: this.t(`layout_${layout}`) }))
  );
  protected readonly wildcardOptions = computed(() =>
    WILDCARD_MODES.map(mode => ({ value: mode, label: this.t(WILDCARD_TEXT[mode]) }))
  );
  protected readonly separate = computed(() => this.model().tableLayout === 'separate');

  protected readonly sectionTitleClass = 'text-[0.9375rem] font-semibold';
  protected readonly labelClass = 'flex flex-col gap-1.5 text-[0.8125rem] font-semibold';
  protected readonly inputClass =
    'min-h-11 w-full rounded-[10px] border border-line-field bg-surface px-3 py-2 font-normal text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent aria-invalid:border-bad';
  /** The venue note grows with its text (Safari 26.2+; older ones keep `rows`). */
  protected readonly notesClass =
    'w-full field-sizing-content min-h-[3lh] max-h-[10lh] rounded-[10px] border border-line-field bg-surface px-3 py-2 font-normal text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent aria-invalid:border-bad';
  protected readonly checkClass =
    'flex min-h-11 items-center gap-3 text-sm focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-accent';
  protected readonly mainClass =
    'flex min-h-12 w-full items-center justify-center rounded-xl bg-accent px-4 text-base font-semibold text-on-accent transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:opacity-80';

  protected errorOf(field: SettingsField): string | null {
    if (!this.invalid().has(field)) {
      return null;
    }
    return this.t(FIELD_ERROR[field] ?? 'error_other');
  }

  /** Save sits at the foot of a long page: focus the first refused field once its error is rendered and linked. */
  private focusFirstInvalid(invalid: ReadonlySet<SettingsField>): void {
    const first = SCREEN_ORDER.find(field => invalid.has(field));
    if (first === undefined) {
      return;
    }
    afterNextRender(() => this.settingsForm[first]().focusBoundControl(), { injector: this.injector });
  }

  protected setBasis(headcountBasis: HeadcountBasis): void {
    this.model.update(model => ({ ...model, headcountBasis }));
  }

  protected setLayout(tableLayout: TableLayout): void {
    this.model.update(model => ({ ...model, tableLayout }));
  }

  protected async save(event: Event): Promise<void> {
    event.preventDefault();
    const check = checkSettings(this.model());
    if (!check.ok) {
      this.invalid.set(check.invalid);
      this.status.set(this.t('errorsFound'));
      this.focusFirstInvalid(check.invalid);
      return;
    }
    this.invalid.set(new Set());
    const current = this.event();
    if (!current) {
      await this.eventState.put(newEventFields(check.fields));
      this.status.set(this.t('saved'));
      return;
    }
    const changes = changedFields(current, check.fields);
    if (Object.keys(changes).length === 0) {
      this.status.set(this.t('nothingChanged'));
      return;
    }
    await this.eventState.patch(changes);
    this.status.set(this.t('saved'));
  }
}
