import { TestBed } from '@angular/core/testing';

import { DataExport, localDate } from '@core/data-export';
import { FileSave } from '@core/file-save';

import { seedGuests } from '../helpers/guests';
import { setUpHttp } from '../helpers/http';
import { useDeviceLanguage } from '../helpers/language';
import { useFakeIndexedDb } from '../helpers/sync';

import type { HttpTestingController } from '@angular/common/http/testing';
import type { MockInstance } from 'vitest';

useFakeIndexedDb();

let save: MockInstance<FileSave['save']>;
let backend: HttpTestingController;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 2, 9, 30));
  backend = setUpHttp();
  save = vi.spyOn(TestBed.inject(FileSave), 'save').mockResolvedValue('downloaded');
});

afterEach(() => vi.useRealTimers());

const savedText = (): Promise<string> => (save.mock.calls[0][0] as Blob).text();

describe('localDate', () => {
  it('is the device date as yyyy-MM-dd', () => {
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('DataExport', () => {
  it('fetches the backup and saves it as festa-backup-<date>.json', async () => {
    const exports = TestBed.inject(DataExport);
    const done = exports.backup();
    const file = { app: 'birthday-planner', schemaVersion: 1, guests: [] };
    backend.expectOne({ method: 'GET', url: '/api/export' }).flush(file);
    expect(await done).toEqual({ result: 'downloaded', fileName: 'festa-backup-2026-12-02.json' });
    expect(save.mock.calls[0][1]).toBe('festa-backup-2026-12-02.json');
    expect(JSON.parse(await savedText())).toEqual(file);
  });

  it('builds the guests CSV from the local copy, in the device language', async () => {
    useDeviceLanguage('en-US');
    await seedGuests();
    const done = await TestBed.inject(DataExport).guestsCsv();
    expect(done.fileName).toBe('party-guests-2026-12-02.csv');
    const blob = save.mock.calls[0][0] as Blob;
    expect(blob.type).toBe('text/csv;charset=utf-8');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = await savedText();
    expect(text).toContain('Name;Type;RSVP;Family;Partner;Phone;Dietary needs;Notes');
    expect(text).toContain('Guest A;Adult;Confirmed;Família A;Guest B;;Sem glúten;');
  });
});
