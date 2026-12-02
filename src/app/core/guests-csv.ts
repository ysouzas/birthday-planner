import { effectiveRsvp, guestsById } from '@shared/guests';

import type { AgeGroup, Guest, Rsvp } from '@shared/models';

/** Excel reads `;` as the column separator in pt/European locales, and finds UTF-8 by the byte order mark. */
export const CSV_SEPARATOR = ';';
export const CSV_BOM = '\uFEFF';
const CSV_LINE_END = '\r\n';
/** Inside one cell: several levels. */
const LIST_SEPARATOR = ', ';

/**
 * A cell starting with one of these is a formula in Excel, LibreOffice and Sheets (CSV injection, OWASP): a guest
 * named `=HYPERLINK(...)` must stay text. Tab and CR count too: some apps trim them and then read the formula.
 */
const FORMULA_START = /^[=+\-@\t\r]/;
/** Cells with these are quoted, with quotes doubled. */
const NEEDS_QUOTES = /[";\r\n]|^\s|\s$/;

/** What the columns and values are called in the device language (`core/guests-csv.i18n.ts`). */
export interface GuestsCsvText {
  headers: {
    name: string;
    type: string;
    rsvp: string;
    levels: string;
    partner: string;
    phone: string;
    dietary: string;
    notes: string;
  };
  ageGroup: Record<AgeGroup, string>;
  rsvp: Record<Rsvp, string>;
  /** A level without a label: "Nível 2". */
  level: (level: number) => string;
}

/** One cell, safe to open in a spreadsheet: a formula start is neutralised with `'`, then quoted when needed. */
export function csvCell(value: string): string {
  const text = FORMULA_START.test(value) ? `'${value}` : value;
  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

const csvRow = (cells: readonly string[]): string => cells.map(csvCell).join(CSV_SEPARATOR);

/**
 * The guest list as CSV for Excel: one row per guest (staff included, typed as such) in list order, with the
 * effective RSVP (a child follows its parents), the level labels and the partner's name. Starts with the BOM, `;`
 * between columns, CRLF between rows.
 */
export function guestsCsv(guests: readonly Guest[], affinityLabels: readonly string[], text: GuestsCsvText): string {
  const byId = guestsById(guests);
  const levelName = (level: number): string => affinityLabels[level - 1]?.trim() || text.level(level);
  const header = csvRow(Object.values(text.headers));
  const rows = guests.map(guest =>
    csvRow([
      guest.name,
      text.ageGroup[guest.ageGroup],
      text.rsvp[effectiveRsvp(guest, byId)],
      guest.affinityLevels.map(levelName).join(LIST_SEPARATOR),
      (guest.partnerId && byId.get(guest.partnerId)?.name) ?? '',
      guest.phone ?? '',
      guest.dietary ?? '',
      guest.notes ?? '',
    ])
  );
  return CSV_BOM + [header, ...rows].join(CSV_LINE_END) + CSV_LINE_END;
}
