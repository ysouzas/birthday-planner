import { Component, computed, inject, output, signal } from '@angular/core';

import { translateApiError } from '@core/api-error.i18n';
import { COMMON_TEXT } from '@core/common.i18n';
import { GuestsState } from '@core/guests-state';
import { I18n } from '@core/i18n';
import { missingFieldIssues, NEW_GUEST_REQUIRED, sanitizeGuestPatch } from '@shared/guests';
import { AGE_GROUPS } from '@shared/models';

import { GUESTS_TEXT } from './guests.i18n';

import type { AgeGroup, Id } from '@shared/models';

type TextKey = keyof typeof GUESTS_TEXT;

const AGE_OPTION_TEXT: Record<AgeGroup, TextKey> = {
  adult: 'ageOption_adult',
  child: 'ageOption_child',
  infant: 'ageOption_infant',
  staff: 'ageOption_staff',
};

let nextId = 0;

/**
 * "+ Convidado": the two fields a new guest needs (name, age group). It is created pending, with no level, at the end
 * of the list, with a client UUID; the rest is filled in on the guest's own screen.
 */
@Component({
  selector: 'app-guest-new',
  templateUrl: './guest-new.html',
  host: { class: 'card flex flex-col gap-3', role: 'group', '[attr.aria-labelledby]': 'titleId' },
})
export class GuestNew {
  readonly created = output<Id>();
  readonly cancelled = output();

  private readonly i18n = inject(I18n);
  private readonly state = inject(GuestsState);
  protected readonly t = this.i18n.for(GUESTS_TEXT);
  protected readonly common = this.i18n.for(COMMON_TEXT);

  protected readonly uid = `guest-new-${++nextId}`;
  protected readonly titleId = `${this.uid}-title`;
  protected readonly ageGroups = AGE_GROUPS;
  protected readonly error = signal<string | null>(null);
  protected readonly saving = signal(false);
  protected readonly labelClass = 'text-xs font-medium text-muted';
  protected readonly fieldClass =
    'min-h-11 w-full rounded-[10px] border border-line-strong bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-accent aria-invalid:border-bad';
  protected readonly buttonClass =
    'flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60';
  protected readonly invalid = computed(() => (this.error() ? true : null));

  protected ageText(ageGroup: AgeGroup): string {
    return this.t(AGE_OPTION_TEXT[ageGroup]);
  }

  /** The form is never really sent anywhere: the guest goes to the queue. */
  protected async create(event: Event, name: string, ageGroup: string): Promise<void> {
    event.preventDefault();
    if (this.saving()) {
      return;
    }
    const { patch, issues } = sanitizeGuestPatch({ name, ageGroup, rsvp: 'pending' });
    const [issue] = [...issues, ...missingFieldIssues(patch, NEW_GUEST_REQUIRED)];
    if (issue || !patch.name || !patch.ageGroup) {
      const field = this.t(issue?.params?.['field'] === 'ageGroup' ? 'fieldAgeGroup' : 'fieldName');
      this.error.set(
        issue ? translateApiError({ ...issue, params: { ...issue.params, field } }, this.i18n.lang()) : null
      );
      return;
    }
    this.saving.set(true);
    try {
      const id = await this.state.put({
        order: this.state.nextOrder(),
        name: patch.name,
        ageGroup: patch.ageGroup,
        rsvp: 'pending',
        affinityLevels: [],
      });
      this.created.emit(id);
    } finally {
      this.saving.set(false);
    }
  }
}
