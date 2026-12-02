import { Component, computed, inject, input, signal } from '@angular/core';

import { translateApiError } from '@core/api-error.i18n';
import { GuestsState } from '@core/guests-state';
import { I18n } from '@core/i18n';
import {
  effectiveLevels,
  guestLinkIssues,
  guestsById,
  canHaveParents,
  isChildAge,
  levelOptions,
  MAX_PARENTS,
  sanitizeGuestPatch,
} from '@shared/guests';
import { AGE_GROUPS } from '@shared/models';

import { parentNames, telHref } from './guest-view';
import { GUESTS_TEXT } from './guests.i18n';

import type { DocPatch } from '@core/doc-state';
import type { DocFields } from '@core/store';
import type { Issue } from '@shared/errors';
import type { AgeGroup, Guest, Id } from '@shared/models';

type TextKey = keyof typeof GUESTS_TEXT;
type GuestEdit = DocPatch<DocFields<Guest>>;

/** Free text fields, saved when the person leaves them. */
export type TextField = 'name' | 'phone' | 'dietary' | 'notes';
type OptionalTextField = Exclude<TextField, 'name'>;
type FieldKey = TextField | 'ageGroup' | 'partner' | 'parents' | 'levels';

const FIELD_LABEL: Record<FieldKey, TextKey> = {
  name: 'fieldName',
  phone: 'fieldPhone',
  dietary: 'fieldDietary',
  notes: 'fieldNotes',
  ageGroup: 'fieldAgeGroup',
  partner: 'fieldPartner',
  parents: 'fieldParents',
  levels: 'fieldLevels',
};

/** Blank clears an optional text (null on the wire: JSON drops undefined). */
const CLEARED: Record<OptionalTextField, GuestEdit> = {
  phone: { phone: null },
  dietary: { dietary: null },
  notes: { notes: null },
};

const AGE_OPTION_TEXT: Record<AgeGroup, TextKey> = {
  adult: 'ageOption_adult',
  child: 'ageOption_child',
  infant: 'ageOption_infant',
  staff: 'ageOption_staff',
};

let nextId = 0;

/**
 * The editable fields of one guest. Each field is saved when the person leaves or changes it, as one patch with only
 * that field (offline too). Values are checked with the shared rules first; refusals show under the field, in the
 * device language, from the shared issue codes.
 */
@Component({
  selector: 'app-guest-form',
  templateUrl: './guest-form.html',
  host: { class: 'flex flex-col gap-3.5' },
})
export class GuestForm {
  readonly guest = input.required<Guest>();

  private readonly i18n = inject(I18n);
  private readonly state = inject(GuestsState);
  protected readonly t = this.i18n.for(GUESTS_TEXT);

  protected readonly uid = `guest-form-${++nextId}`;
  protected readonly ageGroups = AGE_GROUPS;
  protected readonly parentSlots = Array.from({ length: MAX_PARENTS }, (_slot, index) => index);
  protected readonly labelClass = 'text-xs font-medium text-muted';
  protected readonly fieldClass =
    'min-h-11 w-full rounded-[10px] border border-line-strong bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-accent aria-invalid:border-bad';
  protected readonly errors = signal<Partial<Record<FieldKey, string>>>({});

  private readonly byId = computed(() => guestsById(this.state.guests()));
  private readonly adults = computed(() => this.state.guests().filter(guest => guest.ageGroup === 'adult'));
  protected readonly isAdult = computed(() => this.guest().ageGroup === 'adult');
  protected readonly isInfant = computed(() => this.guest().ageGroup === 'infant');
  protected readonly isChild = computed(() => isChildAge(this.guest()));
  protected readonly partnerOptions = computed(() => this.adults().filter(adult => adult.id !== this.guest().id));
  /** Anyone but the crew may sit with their parents (spec 17). */
  protected readonly hasParentsField = computed(() => canHaveParents(this.guest()));
  /** Other adults who are neither the partner nor one of this guest's own children. */
  protected readonly parentOptions = computed(() => {
    const guest = this.guest();
    return this.partnerOptions().filter(
      adult => adult.id !== guest.partnerId && !(adult.parentIds ?? []).includes(guest.id)
    );
  });
  /** "Nível 1".."Nível N", and always the next one, so a new level is created by ticking it. */
  protected readonly levels = computed(() =>
    levelOptions(this.state.guests()).map(level => ({ level, label: this.t('level', { n: level }) }))
  );
  protected readonly phoneHref = computed(() => telHref(this.guest().phone));

  /** A child with parents on the list has no levels of its own: it follows them (spec 17). */
  protected readonly followsParents = computed(
    () => this.isChild() && parentNames(this.guest(), this.byId()).length > 0
  );
  protected readonly isHost = computed(() => this.guest().host === true);
  /** "Nível 1 · Nível 2", "Todos" when a parent is a host, or "Sem nível". */
  protected readonly parentsLevelsText = computed(() => {
    const { everyone, levels } = effectiveLevels(this.guest(), this.byId());
    if (everyone) {
      return this.t('levelsEveryone');
    }
    return levels.map(n => this.t('level', { n })).join(' · ') || this.t('filterNoLevel');
  });
  /** The partner who shares the levels and the host mark, when the couple points both ways. */
  protected readonly partnerName = computed(() => {
    const guest = this.guest();
    const partner = guest.partnerId ? this.byId().get(guest.partnerId) : undefined;
    return partner?.partnerId === guest.id ? partner.name : null;
  });

  protected id(field: string): string {
    return `${this.uid}-${field}`;
  }

  protected error(field: FieldKey): string | undefined {
    return this.errors()[field];
  }

  protected ageText(ageGroup: AgeGroup): string {
    return this.t(AGE_OPTION_TEXT[ageGroup]);
  }

  protected parentAt(slot: number): Id {
    return this.guest().parentIds?.[slot] ?? '';
  }

  protected saveText(field: TextField, raw: string): void {
    const value = raw.trim();
    if (value === (this.guest()[field] ?? '')) {
      this.setError(field, null);
      return;
    }
    const { patch, issues } = sanitizeGuestPatch({ [field]: value === '' ? null : value });
    if (this.refused(field, issues)) {
      return;
    }
    void this.state.patch(this.guest().id, field !== 'name' && value === '' ? CLEARED[field] : patch);
  }

  protected saveAgeGroup(value: string): void {
    const { patch, issues } = sanitizeGuestPatch({ ageGroup: value });
    if (this.refused('ageGroup', issues) || !patch.ageGroup) {
      return;
    }
    void this.state.changeAgeGroup(this.guest().id, patch.ageGroup);
  }

  protected async savePartner(partnerId: string): Promise<void> {
    const guest = this.guest();
    if (!partnerId) {
      this.setError('partner', null);
      await this.state.clearPartner(guest.id);
      return;
    }
    this.refused('partner', await this.state.setPartner(guest.id, partnerId));
  }

  protected saveParent(slot: number, parentId: string): void {
    const guest = this.guest();
    const chosen = this.parentSlots.map(index => (index === slot ? parentId : this.parentAt(index)));
    const parentIds = [...new Set(chosen.filter(Boolean))];
    const issues = guestLinkIssues({ ...guest, parentIds }, this.byId());
    if (this.refused('parents', issues)) {
      return;
    }
    void this.state.patch(guest.id, { parentIds });
  }

  protected toggleLevel(level: number, on: boolean): void {
    const current = this.guest().affinityLevels.filter(other => other !== level);
    const { patch, issues } = sanitizeGuestPatch({ affinityLevels: on ? [...current, level] : current });
    if (this.refused('levels', issues) || !patch.affinityLevels) {
      return;
    }
    // A couple shares its levels: the partner gets the same patch.
    void this.state.setLevels(this.guest().id, patch.affinityLevels);
  }

  protected setNeedsSeat(on: boolean): void {
    void this.state.setNeedsSeat(this.guest().id, on);
  }

  protected setHost(on: boolean): void {
    void this.state.setHost(this.guest().id, on);
  }

  /** Shows the first issue under the field (true) or clears its message (false). */
  private refused(field: FieldKey, issues: readonly Issue[]): boolean {
    const [issue] = issues;
    this.setError(field, issue ? this.describe(issue, field) : null);
    return Boolean(issue);
  }

  /** The shared issue, translated, naming the field as the form labels it. */
  private describe(issue: Issue, field: FieldKey): string {
    const params = { ...issue.params, field: this.t(FIELD_LABEL[field]) };
    return translateApiError({ ...issue, params }, this.i18n.lang());
  }

  private setError(field: FieldKey, message: string | null): void {
    this.errors.update(errors => {
      const { [field]: _old, ...rest } = errors;
      return message === null ? rest : { ...rest, [field]: message };
    });
  }
}
