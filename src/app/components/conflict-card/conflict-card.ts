import { Component, computed, inject, input } from '@angular/core';

import { I18n } from '@core/i18n';
import { listText } from '@core/list-format';
import { Sync } from '@core/sync';

import { CONFLICT_TEXT, FIELD_TEXT, VALUE_TEXT } from './conflict-card.i18n';

import type { ConflictChoice, ConflictRecord } from '@core/local-db';
import type { FieldConflict } from '@shared/sync';

const isKeyOf = <T extends object>(table: T, key: string): key is Extract<keyof T, string> => Object.hasOwn(table, key);

const OPTION = 'rounded-[10px] border px-2.5 py-2.5 text-[0.8125rem]';

/** The short name people know a doc by, from whichever of these fields it has. */
const LABEL_FIELDS = ['name', 'vendor', 'title'] as const;

/**
 * One field two people changed to different values (mockup board "Offline e conflito"): the doc and field, this
 * device's value next to the server's (who and when), and the choice. "Keep mine" sends mine again on top of
 * the server's version; "Use the other version" drops it.
 */
@Component({
  selector: 'app-conflict-card',
  templateUrl: './conflict-card.html',
})
export class ConflictCard {
  private readonly i18n = inject(I18n);
  private readonly sync = inject(Sync);
  protected readonly t = this.i18n.for(CONFLICT_TEXT);
  private readonly fieldText = this.i18n.for(FIELD_TEXT);
  private readonly valueText = this.i18n.for(VALUE_TEXT);

  readonly record = input.required<ConflictRecord>();
  readonly conflict = input.required<FieldConflict>();

  protected readonly titleId = computed(() => `conflict-${this.record().opId}-${this.conflict().field}`);
  protected readonly docLabel = computed(() => {
    const doc: object | null = this.record().serverDoc;
    const named = LABEL_FIELDS.map(field => (doc ? Reflect.get(doc, field) : undefined)).find(
      (value): value is string => typeof value === 'string' && value !== ''
    );
    return named ?? this.t(this.record().target);
  });
  protected readonly fieldLabel = computed(() => {
    const { field } = this.conflict();
    return isKeyOf(FIELD_TEXT, field) ? this.fieldText(field) : field;
  });
  protected readonly mine = computed(() => this.format(this.conflict().mine));
  protected readonly theirs = computed(() => this.format(this.conflict().server));
  protected readonly when = computed(() => {
    const at = new Date(this.conflict().serverAt);
    return Number.isNaN(at.getTime())
      ? ''
      : new Intl.DateTimeFormat(this.i18n.locale(), { dateStyle: 'short', timeStyle: 'short' }).format(at);
  });
  /** Mine stays highlighted until "Use the other version" is picked, as in the mockup. */
  protected readonly choice = computed(() => this.record().choices[this.conflict().field]);
  protected readonly selectedOption = `${OPTION} border-ink ring-1 ring-ink ring-inset forced-colors:outline-2 forced-colors:-outline-offset-2`;
  protected readonly idleOption = `${OPTION} border-line-strong`;

  protected choose(choice: ConflictChoice): void {
    void this.sync.resolveConflict(this.record().opId, this.conflict().field, choice);
  }

  /** A field value as text: enums translated, lists joined, nothing shown as "(empty)". */
  private format(value: unknown): string {
    if (value === null || value === undefined || value === '') {
      return this.t('empty');
    }
    if (typeof value === 'boolean') {
      return value ? this.t('yes') : this.t('no');
    }
    if (typeof value === 'number') {
      return new Intl.NumberFormat(this.i18n.locale()).format(value);
    }
    if (Array.isArray(value)) {
      return value.length
        ? listText(
            this.i18n.locale(),
            value.map(item => this.format(item))
          )
        : this.t('empty');
    }
    if (typeof value === 'string') {
      const key = `${this.conflict().field}.${value}`;
      return isKeyOf(VALUE_TEXT, key) ? this.valueText(key) : value;
    }
    return JSON.stringify(value);
  }
}
