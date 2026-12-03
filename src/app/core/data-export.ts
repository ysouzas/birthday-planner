import { inject, Service } from '@angular/core';

import { AGE_GROUPS, RSVPS } from '@shared/models';

import { ApiClient } from './api-client';
import { FileSave } from './file-save';
import { guestsCsv } from './guests-csv';
import { GUESTS_CSV_TEXT } from './guests-csv.i18n';
import { GroupsState } from './groups-state';
import { GuestsState } from './guests-state';
import { I18n } from './i18n';

import type { SaveResult } from './file-save';
import type { GuestsCsvText } from './guests-csv';

const JSON_INDENT = 2;
const DATE_PAD = 2;

/** The device's local date as yyyy-MM-dd, for file names. */
export function localDate(at: Date = new Date()): string {
  const pad = (n: number): string => String(n).padStart(DATE_PAD, '0');
  return `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
}

/** What a finished export answers: how it was handed over and the file name, for the message on screen. */
export interface ExportDone {
  result: SaveResult;
  fileName: string;
}

/** A file that is ready on the device and waits for the tap that hands it over. */
export interface PreparedFile {
  blob: Blob;
  fileName: string;
}

/**
 * The two exports of More › Data: the backup (`GET /api/export`, admin only, online) in the import format, and the
 * guest list as CSV for Excel, built on the device from the local copy (works offline).
 * iOS opens the share sheet only when `navigator.share` runs in the tap itself with no network call before it, so the
 * backup takes two taps: `prepareBackup` fetches it, then `save` hands it over from its own click.
 */
@Service()
export class DataExport {
  private readonly api = inject(ApiClient);
  private readonly guests = inject(GuestsState);
  private readonly groups = inject(GroupsState);
  private readonly files = inject(FileSave);
  private readonly i18n = inject(I18n);

  /** Fetches the backup as `party-backup-YYYY-MM-DD.json`, ready for `save`. Failures stay `HttpErrorResponse`. */
  async prepareBackup(): Promise<PreparedFile> {
    const file = await this.api.exportData();
    const fileName = `party-backup-${localDate()}.json`;
    const blob = new Blob([JSON.stringify(file, null, JSON_INDENT)], { type: 'application/json' });
    return { blob, fileName };
  }

  /** Hands a prepared file over. Call it straight from a click with nothing awaited first: the share sheet needs that tap. */
  async save({ blob, fileName }: PreparedFile): Promise<ExportDone> {
    return { result: await this.files.save(blob, fileName), fileName };
  }

  /** The guest list as it is on this device now. */
  async guestsCsv(): Promise<ExportDone> {
    const t = this.i18n.for(GUESTS_CSV_TEXT);
    const text: GuestsCsvText = {
      headers: {
        name: t('name'),
        type: t('type'),
        rsvp: t('rsvp'),
        family: t('family'),
        partner: t('partner'),
        phone: t('phone'),
        dietary: t('dietary'),
        notes: t('notes'),
      },
      ageGroup: Object.fromEntries(AGE_GROUPS.map(age => [age, t(`ageGroup_${age}`)])) as GuestsCsvText['ageGroup'],
      rsvp: Object.fromEntries(RSVPS.map(rsvp => [rsvp, t(`rsvp_${rsvp}`)])) as GuestsCsvText['rsvp'],
    };
    const csv = guestsCsv(this.guests.guests(), this.groups.groups(), text);
    const fileName = t('fileName', { date: localDate() });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    return this.save({ blob, fileName });
  }
}
