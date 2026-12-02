import { effectiveRsvp, isChildAge } from '@shared/guests';

import type { GUESTS_TEXT } from './guests.i18n';
import type { PillTone } from '@components/status-pill/status-pill';
import type { Affinity, GuestsById } from '@shared/guests';
import type { AgeGroup, Guest, Rsvp } from '@shared/models';

/**
 * What the list can be narrowed to. Several chips combine with "any" (docs/ui.md "Chips"); no filter = everyone.
 * The totals on top set a single one.
 */
export type GuestFilter = 'adults' | 'children' | 'confirmed' | 'pending' | 'declined' | 'noLevel' | `level-${number}`;

export const levelFilter = (level: number): GuestFilter => `level-${level}`;

/** Why a child's line says what it says, read from the shared effective RSVP (spec 7.1). */
export type ChildHint = 'parentsDeclined' | 'waitsForParent' | 'withParent' | 'alone';

/** Lowercase without accents, so "nivel" finds "Nível" and "sem gluten" finds "sem glúten". */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/** What a guest is filtered by: the effective RSVP and the effective levels (children follow their parents). */
export interface GuestFacts {
  rsvp: Rsvp;
  affinity: Affinity;
}

function matchesFilter(guest: Guest, { rsvp, affinity }: GuestFacts, filter: GuestFilter): boolean {
  switch (filter) {
    case 'adults':
      return guest.ageGroup === 'adult';
    case 'children':
      return isChildAge(guest);
    case 'confirmed':
    case 'pending':
    case 'declined':
      return rsvp === filter;
    // A host is close to everyone: every level chip finds them and they are never "Sem nível" (spec 17).
    case 'noLevel':
      return !affinity.everyone && affinity.levels.length === 0;
    default:
      return affinity.everyone || affinity.levels.some(level => levelFilter(level) === filter);
  }
}

/** True when no filter is on, or the guest matches any of them. */
export function matchesFilters(guest: Guest, facts: GuestFacts, filters: ReadonlySet<GuestFilter>): boolean {
  return filters.size === 0 || [...filters].some(filter => matchesFilter(guest, facts, filter));
}

/**
 * Search over name, dietary restriction, notes and level names (spec 7.1). `query` is already normalized;
 * `levels` are the levels the guest is found by, and `levelNames` answers every name a level goes by ("Nível 1",
 * its label).
 */
export function matchesSearch(
  guest: Guest,
  levels: readonly number[],
  query: string,
  levelNames: (level: number) => string[]
): boolean {
  if (!query) {
    return true;
  }
  const haystack = [guest.name, guest.dietary ?? '', guest.notes ?? '', ...levels.flatMap(levelNames)];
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

/** The levels a guest is found by: all of them for a host (or a host's child), otherwise their effective ones. */
export function searchLevels(affinity: Affinity, known: readonly number[]): readonly number[] {
  return affinity.everyone ? known : affinity.levels;
}

/** Every level used by a guest or named on the event, ascending. */
export function knownLevels(guests: readonly Guest[], labels: readonly string[]): number[] {
  const levels = new Set<number>(labels.map((_label, index) => index + 1));
  guests.forEach(guest => guest.affinityLevels.forEach(level => levels.add(level)));
  return [...levels].sort((a, b) => a - b);
}

type TextKey = keyof typeof GUESTS_TEXT;

/** The pill of a row: the effective RSVP, or "Equipe" for the crew. */
export type RowStatus = Rsvp | 'staff';

/** One person on the list, ready to show. */
export interface GuestRow {
  guest: Guest;
  status: RowStatus;
  /** The levels shown: a child's come from its parents, a host's are everyone. */
  affinity: Affinity;
  /** A child shown under its family's adults. */
  indent: boolean;
  /** Phone card subline: "Casal com Guest B · 2 filhos", "Criança · só vale com um dos pais". */
  line: string;
  /** Desktop "Família" column. */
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

/** Affinity level chip, as on the mockups (info tone, small radius). */
export const LEVEL_CLASS = 'rounded-md bg-info-bg px-1.5 py-0.5 text-[11px] font-medium text-info';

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
