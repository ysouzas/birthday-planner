import { Component, computed, inject, input, signal } from '@angular/core';

import { Announcer } from '@core/announcer';
import { translateApiError } from '@core/api-error.i18n';
import { COMMON_TEXT } from '@core/common.i18n';
import { GroupsState } from '@core/groups-state';
import { GuestsState } from '@core/guests-state';
import { I18n } from '@core/i18n';
import { listText } from '@core/list-format';
import { boxOfGuests, familyOf, hostBoxIds } from '@shared/groups';
import { guestLinkIssues, guestsById, canHaveParents, MAX_PARENTS, sanitizeGuestPatch } from '@shared/guests';
import { AGE_GROUPS } from '@shared/models';

import { telHref } from './guest-view';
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
type FieldKey = TextField | 'ageGroup' | 'partner' | 'parents' | 'group';

const FIELD_LABEL: Record<FieldKey, TextKey> = {
  name: 'fieldName',
  phone: 'fieldPhone',
  dietary: 'fieldDietary',
  notes: 'fieldNotes',
  ageGroup: 'fieldAgeGroup',
  partner: 'fieldPartner',
  parents: 'fieldParents',
  group: 'fieldGroup',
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
 * device language, from the shared issue codes, and are read out once by the shared announcer.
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
  private readonly groupsState = inject(GroupsState);
  private readonly announcer = inject(Announcer);
  protected readonly t = this.i18n.for(GUESTS_TEXT);
  private readonly common = this.i18n.for(COMMON_TEXT);

  protected readonly uid = `guest-form-${++nextId}`;
  protected readonly ageGroups = AGE_GROUPS;
  protected readonly parentSlots = Array.from({ length: MAX_PARENTS }, (_slot, index) => index);
  protected readonly labelClass = 'text-xs font-medium text-muted';
  protected readonly fieldClass =
    'min-h-11 w-full rounded-[10px] border border-line-strong bg-surface px-3 text-ink focus-visible:outline-2 focus-visible:outline-accent aria-invalid:border-bad';
  /** Notes grow with their text (Safari 26.2+; older ones keep `rows`). */
  protected readonly notesClass =
    'w-full field-sizing-content min-h-[3lh] max-h-[10lh] rounded-[10px] border border-line-strong bg-surface px-3 py-2.5 text-ink focus-visible:outline-2 focus-visible:outline-accent aria-invalid:border-bad';
  protected readonly errors = signal<Partial<Record<FieldKey, string>>>({});

  private readonly byId = computed(() => guestsById(this.state.guests()));
  private readonly adults = computed(() => this.state.guests().filter(guest => guest.ageGroup === 'adult'));
  protected readonly isAdult = computed(() => this.guest().ageGroup === 'adult');
  protected readonly isInfant = computed(() => this.guest().ageGroup === 'infant');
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
  protected readonly phoneHref = computed(() => telHref(this.guest().phone));

  /** Every family box, in the Affinity order (the crew may be in one too). */
  protected readonly groups = this.groupsState.groups;
  private readonly boxOf = computed(() => boxOfGuests(this.state.guests(), this.groupsState.byId()));
  /** The box of the guest's family unit (the first member in one), or '' for none. */
  protected readonly groupId = computed(() => this.boxOf().get(this.guest().id) ?? '');
  /** The others the box applies to (the family unit: couple, children, adult children), as a list; '' for none. */
  protected readonly familyText = computed(() => {
    const id = this.guest().id;
    const names = familyOf(id, this.state.guests())
      .filter(member => member.id !== id)
      .map(member => member.name);
    return listText(this.i18n.locale(), names);
  });
  /** "Family B (friends) and Family C (acquaintances)", every family for the hosts' box, or none. */
  protected readonly linksText = computed(() => {
    const box = this.groupsState.byId().get(this.groupId());
    if (!box) {
      return null;
    }
    if (hostBoxIds(this.state.guests(), this.boxOf()).has(box.id)) {
      return this.t('groupLinksAll');
    }
    const links = box.links.flatMap(link => {
      const other = this.groupsState.byId().get(link.groupId);
      return other ? [this.t('groupLink', { name: other.name, kind: this.t(`kind_${link.kind}`) })] : [];
    });
    return links.length > 0
      ? this.t('groupLinks', { links: listText(this.i18n.locale(), links) })
      : this.t('groupLinksNone');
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
    void this.saveParents(guest.id, parentIds);
  }

  /** The whole family unit moves to the box (or to none): one patch per member. */
  protected saveGroup(groupId: string): void {
    const { issues } = sanitizeGuestPatch({ groupId: groupId || null });
    if (this.refused('group', issues)) {
      return;
    }
    void this.state.setGroup(this.guest().id, groupId || null);
  }

  /** A new parent may bring the guest into a family with a box: everyone goes to that box. */
  private async saveParents(guestId: Id, parentIds: Id[]): Promise<void> {
    await this.state.patch(guestId, { parentIds });
    await this.state.alignGroup(guestId);
  }

  protected setNeedsSeat(on: boolean): void {
    void this.state.setNeedsSeat(this.guest().id, on);
  }

  protected setHost(on: boolean): void {
    void this.state.setHost(this.guest().id, on);
  }

  /** Shows the first issue under the field and reads it out (true), or clears its message (false). */
  private refused(field: FieldKey, issues: readonly Issue[]): boolean {
    const [issue] = issues;
    const message = issue ? this.describe(issue, field) : null;
    this.setError(field, message);
    if (issue && message !== null) {
      this.announce(issue, field, message);
    }
    return Boolean(issue);
  }

  /** Read a moment after the change, once focus has moved on; a message that names no field gets its label first. */
  private announce(issue: Issue, field: FieldKey, message: string): void {
    const namesField = issue.params?.['field'] !== undefined;
    this.announcer.announce(
      namesField ? message : this.common('fieldError', { field: this.t(FIELD_LABEL[field]), message })
    );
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
