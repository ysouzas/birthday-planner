import { sanitizePatch } from '@shared/guests';
import { DEFAULT_EVENT_SETTINGS, EVENT_FIELD_READERS } from '@shared/import';

import type { DocPatch } from '@core/doc-state';
import type { DocFields } from '@core/store';
import type { EventSettings } from '@shared/import';
import type { EventDoc, HeadcountBasis, TableLayout, WildcardMode } from '@shared/models';

/** The fields this screen edits. Affinity levels are plain numbers: their labels are not edited here. */
export const SETTINGS_FIELDS = [
  'name',
  'date',
  'venueNote',
  'plannedBudget',
  'headcountBasis',
  'tableLayout',
  'wildcardMode',
  'defaultTableCapacity',
  'tableCapacityConfirmed',
  'infantTakesSeat',
  'maxTables',
] as const satisfies readonly (keyof EventSettings)[];
export type SettingsField = (typeof SETTINGS_FIELDS)[number];

/** What the form holds: text as the inputs give it ('' = empty), choices and checkboxes as they are. */
export interface SettingsModel {
  name: string;
  date: string;
  venueNote: string;
  plannedBudget: string;
  headcountBasis: HeadcountBasis;
  tableLayout: TableLayout;
  wildcardMode: WildcardMode;
  defaultTableCapacity: string;
  tableCapacityConfirmed: boolean;
  infantTakesSeat: boolean;
  maxTables: string;
}

/** Name of an event nobody has named yet (the API uses the same placeholder). */
export const DEFAULT_EVENT_NAME = 'Festa de 1 ano';

/** Digits with an optional decimal part after `,` or `.`; no thousands separators. */
const NUMBER_TEXT = /^\d+(?:[.,]\d+)?$/;

/** '' = empty (null); anything that is not a plain number is NaN, which the readers refuse. */
export function parseNumber(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === '') {
    return null;
  }
  return NUMBER_TEXT.test(trimmed) ? Number(trimmed.replace(',', '.')) : Number.NaN;
}

const numberText = (value: number | undefined): string => (value === undefined ? '' : String(value));

/** The form filled from the event (or from the defaults when there is none yet). */
export function modelOf(event: EventDoc | null): SettingsModel {
  const settings = { ...DEFAULT_EVENT_SETTINGS, ...event };
  return {
    name: event?.name ?? DEFAULT_EVENT_NAME,
    date: event?.date ?? '',
    venueNote: event?.venueNote ?? '',
    plannedBudget: numberText(event?.plannedBudget),
    headcountBasis: settings.headcountBasis,
    tableLayout: settings.tableLayout,
    wildcardMode: settings.wildcardMode,
    defaultTableCapacity: String(settings.defaultTableCapacity),
    tableCapacityConfirmed: settings.tableCapacityConfirmed,
    infantTakesSeat: settings.infantTakesSeat,
    maxTables: numberText(event?.maxTables),
  };
}

/** The form as event fields, before checking: empty optional fields as null. */
function candidateOf(model: SettingsModel): Record<SettingsField, unknown> {
  const blankAsNull = (text: string): string | null => (text.trim() === '' ? null : text);
  return {
    name: model.name,
    date: blankAsNull(model.date),
    venueNote: blankAsNull(model.venueNote),
    plannedBudget: parseNumber(model.plannedBudget),
    headcountBasis: model.headcountBasis,
    tableLayout: model.tableLayout,
    wildcardMode: model.wildcardMode,
    defaultTableCapacity: parseNumber(model.defaultTableCapacity),
    tableCapacityConfirmed: model.tableCapacityConfirmed,
    infantTakesSeat: model.infantTakesSeat,
    maxTables: parseNumber(model.maxTables),
  };
}

export type SettingsCheck =
  { ok: true; fields: Partial<EventSettings> } | { ok: false; invalid: ReadonlySet<SettingsField> };

const isSettingsField = (field: unknown): field is SettingsField =>
  typeof field === 'string' && (SETTINGS_FIELDS as readonly string[]).includes(field);

/**
 * Checks the form with the same readers the API uses (`EVENT_FIELD_READERS`): the fields read clean (trimmed,
 * rounded; a cleared optional field as undefined), or the fields that are wrong.
 */
export function checkSettings(model: SettingsModel): SettingsCheck {
  const { patch, issues } = sanitizePatch(candidateOf(model), EVENT_FIELD_READERS);
  if (issues.length > 0) {
    const fields = issues.map(issue => issue.params?.['field']).filter(isSettingsField);
    return { ok: false, invalid: new Set(fields) };
  }
  return { ok: true, fields: patch };
}

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** Only what changed against the event; a cleared optional field as null (the sync merges per field). */
export function changedFields(event: EventDoc, fields: Partial<EventSettings>): DocPatch<DocFields<EventDoc>> {
  const changed = SETTINGS_FIELDS.filter(
    field => Object.hasOwn(fields, field) && !sameValue(fields[field], event[field])
  );
  return Object.fromEntries(changed.map(field => [field, fields[field] ?? null])) as DocPatch<DocFields<EventDoc>>;
}

/** Every field of a new event: the defaults, no level labels, then what the form says. */
export function newEventFields(fields: Partial<EventSettings>): DocFields<EventDoc> {
  const given = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
  return { ...DEFAULT_EVENT_SETTINGS, name: DEFAULT_EVENT_NAME, ...given };
}
