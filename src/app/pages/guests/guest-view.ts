import { effectiveRsvp, isChildAge } from '@shared/guests';

import type { GUESTS_TEXT } from './guests.i18n';
import type { PillTone } from '@components/status-pill/status-pill';
import type { GuestsById } from '@shared/guests';
import type { AgeGroup, Guest, Rsvp } from '@shared/models';

/**
 * What the list can be narrowed to. Several chips combine with "any" (docs/ui.md "Chips"); no filter = everyone.
 * The totals on top set a single one.
 */
export type GuestFilter = 'adults' | 'children' | 'confirmed' | 'pending' | 'declined' | 'noFamily';

/** Why a child's line says what it says, read from the shared effective RSVP (spec 7.1). */
export type ChildHint = 'parentsDeclined' | 'waitsForParent' | 'withParent' | 'alone';

/** Lowercase without accents, so a search typed without accents still finds names and notes written with them. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/** What a guest is filtered by: the effective RSVP (children follow their parents) and the family box. */
export interface GuestFacts {
  rsvp: Rsvp;
  /** The name of the box the guest's family unit is in; null = none. */
  box: string | null;
  /** In a family unit with a host: sits at the hosts table, never "No family". */
  hostFamily: boolean;
}

function matchesFilter(guest: Guest, { rsvp, box, hostFamily }: GuestFacts, filter: GuestFilter): boolean {
  switch (filter) {
    case 'adults':
      return guest.ageGroup === 'adult';
    case 'children':
      return isChildAge(guest);
    case 'confirmed':
    case 'pending':
    case 'declined':
      return rsvp === filter;
    // The hosts' family sits at its own table: it never waits for a box (spec 17).
    case 'noFamily':
      return box === null && !hostFamily;
  }
}

/** True when no filter is on, or the guest matches any of them. */
export function matchesFilters(guest: Guest, facts: GuestFacts, filters: ReadonlySet<GuestFilter>): boolean {
  return filters.size === 0 || [...filters].some(filter => matchesFilter(guest, facts, filter));
}

/** Search over name, dietary restriction, notes and the family box name (spec 7.1). `query` is already normalized. */
export function matchesSearch(guest: Guest, box: string | null, query: string): boolean {
  if (!query) {
    return true;
  }
  const haystack = [guest.name, guest.dietary ?? '', guest.notes ?? '', box ?? ''];
  return haystack.some(text => normalize(text).includes(query));
}

/** The note under a child's name: parents declining or not confirmed yet win over the usual hint. */
export function childHint(guest: Guest, byId: GuestsById): ChildHint {
  const rsvp = effectiveRsvp(guest, byId);
  if (rsvp === 'declined' && guest.rsvp !== 'declined') {
    return 'parentsDeclined';
  }
  if (rsvp === 'pending' && guest.rsvp === 'confirmed') {
    return 'waitsForParent';
  }
  return (guest.parentIds ?? []).some(id => byId.has(id)) ? 'withParent' : 'alone';
}

/** The parents of a child who are still on the list, by name. */
export function parentNames(guest: Guest, byId: GuestsById): string[] {
  return (guest.parentIds ?? []).flatMap(id => byId.get(id)?.name ?? []);
}

type TextKey = keyof typeof GUESTS_TEXT;

/** The pill of a row: the effective RSVP, or "Staff" for the crew. */
export type RowStatus = Rsvp | 'staff';

/** One person on the list, ready to show. */
export interface GuestRow {
  guest: Guest;
  status: RowStatus;
  /** The family box name, shared by the whole family unit; null = none. */
  box: string | null;
  /** A child shown under its family's adults. */
  indent: boolean;
  /** Phone card subline: "Couple with Guest B · 2 children", "Child · counts only with a parent". */
  line: string;
  /** Desktop "Family" column. */
  family: string;
  pending: boolean;
}

export const STATUS_TONE: Record<RowStatus, PillTone> = {
  confirmed: 'ok',
  pending: 'warn',
  declined: 'bad',
  staff: 'neutral',
};

export const STATUS_TEXT: Record<RowStatus, TextKey> = {
  confirmed: 'rsvp_confirmed',
  pending: 'rsvp_pending',
  declined: 'rsvp_declined',
  staff: 'rsvp_staff',
};

export const AGE_TEXT: Record<AgeGroup, TextKey> = {
  adult: 'ageGroup_adult',
  child: 'ageGroup_child',
  infant: 'ageGroup_infant',
  staff: 'ageGroup_staff',
};

/** Family box chip, as the old level chip on the mockups (info tone, small radius). */
export const BOX_CLASS = 'rounded-md bg-info-bg px-1.5 py-0.5 text-[0.6875rem] font-medium text-info';

/** What a phone may look like: digits with spaces, dots, dashes or brackets, and an optional leading +. */
const PHONE_PATTERN = /^\+?[\d\s().-]+$/;
const MIN_PHONE_DIGITS = 6;
const MAX_PHONE_DIGITS = 15;

/**
 * A `tel:` link for a phone that looks like one, or null. Only digits and the leading + reach the link, so
 * nothing typed in the field can turn it into another kind of URL.
 */
export function telHref(phone: string | undefined): string | null {
  const value = phone?.trim() ?? '';
  if (!PHONE_PATTERN.test(value)) {
    return null;
  }
  const digits = value.replace(/\D/g, '');
  if (digits.length < MIN_PHONE_DIGITS || digits.length > MAX_PHONE_DIGITS) {
    return null;
  }
  return `tel:${value.startsWith('+') ? '+' : ''}${digits}`;
}
