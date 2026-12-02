import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';

import { ApiClient } from '@core/api-client';
import {
  ImportState,
  MAX_IMPORT_BYTES,
  parseImportText,
  readFileText,
  readIssues,
  utf8Bytes,
} from '@core/import-state';
import { Sync } from '@core/sync';
import { apiErrorBody } from '@shared/errors';

import { useDeviceLanguage } from '../helpers/language';

import type { ImportOutcome } from '@core/api-client';

const VALID = JSON.stringify({
  schemaVersion: 1,
  guests: [{ id: 'g01', name: 'Convidado A', ageGroup: 'adult', rsvp: 'pending' }],
});

const outcome = (overrides: Partial<ImportOutcome> = {}): ImportOutcome => ({
  dryRun: true,
  mode: 'merge',
  summary: { guests: 1, staff: 0, budgets: 0, tasks: 0, tables: 0, groups: 0 },
  warnings: [],
  changes: { created: 1, updated: 0, unchanged: 0, deleted: 0 },
  event: 'unchanged',
  ...overrides,
});

function setUp() {
  const api = { importData: vi.fn<ApiClient['importData']>().mockResolvedValue(outcome()) };
  const sync = { syncNow: vi.fn<Sync['syncNow']>().mockResolvedValue() };
  TestBed.configureTestingModule({
    providers: [ImportState, { provide: ApiClient, useValue: api }, { provide: Sync, useValue: sync }],
  });
  return { state: TestBed.inject(ImportState), api, sync };
}

describe('import helpers', () => {
  it('parses JSON with or without a byte order mark, and says null for anything else', () => {
    expect(parseImportText('\uFEFF{"a":1}')).toEqual({ value: { a: 1 } });
    expect(parseImportText('{"a":')).toBeNull();
  });

  it('counts UTF-8 bytes, not characters', () => {
    expect(utf8Bytes('ção')).toBe(5);
  });

  it('reads a picked file as text', async () => {
    expect(await readFileText(new Blob(['{"a":1}']))).toBe('{"a":1}');
  });

  it('keeps only well-formed issues with a known code', () => {
    expect(
      readIssues([
        { code: 'import-duplicate-id', params: { id: 'g01', collection: 'guests' } },
        { code: 'made-up' },
        { code: 'field-invalid', params: { field: { nested: true } } },
        'text',
      ])
    ).toEqual([
      { code: 'import-duplicate-id', params: { id: 'g01', collection: 'guests' } },
      { code: 'field-invalid' },
    ]);
    expect(readIssues('nope')).toEqual([]);
  });
});

describe('ImportState', () => {
  beforeEach(() => useDeviceLanguage('en-US'));

  it('refuses pasted text over the size limit without parsing or calling the API', async () => {
    const { state, api } = setUp();
    await state.usePasted(' '.repeat(MAX_IMPORT_BYTES) + '{}');
    expect(state.problem()).toBe('too-large');
    expect(api.importData).not.toHaveBeenCalled();
  });

  it('refuses a picked file over the size limit before reading it', async () => {
    const { state, api } = setUp();
    const read = vi.spyOn(FileReader.prototype, 'readAsText');
    const file = new File(['{}'], 'big.json');
    Object.defineProperty(file, 'size', { value: MAX_IMPORT_BYTES + 1 });
    await state.chooseFile(file);
    expect(state.problem()).toBe('too-large');
    expect(read).not.toHaveBeenCalled();
    expect(api.importData).not.toHaveBeenCalled();
  });

  it('checks the file on the device first: problems never reach the API', async () => {
    const { state, api } = setUp();
    await state.usePasted(JSON.stringify({ schemaVersion: 2 }));
    expect(state.localIssues()).toEqual([{ code: 'import-schema-version', params: { version: 2 } }]);
    expect(api.importData).not.toHaveBeenCalled();
  });

  it('asks a dry run, then imports the same file for real and syncs', async () => {
    const { state, api, sync } = setUp();
    await state.usePasted(VALID);
    expect(api.importData).toHaveBeenCalledWith(JSON.parse(VALID), 'merge', true);
    expect(state.itemCount()).toBe(1);

    api.importData.mockResolvedValueOnce(outcome({ dryRun: false }));
    expect(await state.confirm()).toBe(true);
    expect(api.importData).toHaveBeenLastCalledWith(JSON.parse(VALID), 'merge', false);
    expect(sync.syncNow).toHaveBeenCalledOnce();
    expect(state.done()?.dryRun).toBe(false);
    expect(state.preview()).toBeNull();
    expect(await state.confirm()).toBe(false); // the file is gone: nothing is imported twice
  });

  it('asks the dry run again when the mode changes', async () => {
    const { state, api } = setUp();
    await state.usePasted(VALID);
    await state.setMode('replace');
    expect(api.importData).toHaveBeenLastCalledWith(JSON.parse(VALID), 'replace', true);
  });

  it('keeps the issues of a 400 import-invalid answer', async () => {
    const { state, api } = setUp();
    const body = {
      ...apiErrorBody('import-invalid'),
      issues: [{ code: 'import-duplicate-id', params: { id: 'g01' } }],
    };
    api.importData.mockRejectedValueOnce(new HttpErrorResponse({ status: 400, error: body }));
    await state.usePasted(VALID);
    expect(state.failure()?.code).toBe('import-invalid');
    expect(state.serverIssues()).toEqual([{ code: 'import-duplicate-id', params: { id: 'g01' } }]);
  });
});
