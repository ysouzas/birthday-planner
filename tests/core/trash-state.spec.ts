import { TestBed } from '@angular/core/testing';

import { ApiClient } from '@core/api-client';
import { Sync } from '@core/sync';
import { EMPTY_ACTION, TrashState } from '@core/trash-state';

import { useDeviceLanguage } from '../helpers/language';

import type { TrashItem } from '@shared/sync';

const ITEM: TrashItem = {
  undoId: 'u1',
  target: 'table',
  docId: 'm1',
  label: 'Mesa 1',
  deletedAt: '2030-06-01T10:00:00.000Z',
  deletedBy: 'Guest A',
  expiresAt: '2030-06-08T10:00:00.000Z',
};

function setUp() {
  const api = {
    trash: vi.fn<ApiClient['trash']>().mockResolvedValue([ITEM, { ...ITEM, undoId: 'u2' }]),
    restoreTrash: vi.fn<ApiClient['restoreTrash']>().mockResolvedValue({ target: 'table', doc: ITEM as never }),
    emptyTrash: vi.fn<ApiClient['emptyTrash']>().mockResolvedValue({ deleted: 2 }),
  };
  const sync = { syncNow: vi.fn<Sync['syncNow']>().mockResolvedValue() };
  TestBed.configureTestingModule({
    providers: [
      { provide: ApiClient, useValue: api },
      { provide: Sync, useValue: sync },
    ],
  });
  return { state: TestBed.inject(TrashState), api, sync };
}

describe('TrashState', () => {
  beforeEach(() => useDeviceLanguage('en-US'));

  it('loads the list and counts it', async () => {
    const { state } = setUp();
    expect(state.loaded()).toBe(false);
    await state.load();
    expect(state.loaded()).toBe(true);
    expect(state.count()).toBe(2);
  });

  it('restores one entry, drops it and syncs', async () => {
    const { state, api, sync } = setUp();
    await state.load();
    expect(await state.restore('u1')).toBe(true);
    expect(api.restoreTrash).toHaveBeenCalledWith('u1');
    expect(state.items().map(item => item.undoId)).toEqual(['u2']);
    expect(sync.syncNow).toHaveBeenCalledOnce();
  });

  it('empties everything; a failure is kept for the screen, tied to the action', async () => {
    const { state, api } = setUp();
    await state.load();
    api.emptyTrash.mockRejectedValueOnce(new Error('down'));
    expect(await state.empty()).toBe(false);
    expect(state.actionError()?.id).toBe(EMPTY_ACTION);
    expect(state.count()).toBe(2);
    expect(await state.empty()).toBe(true);
    expect(state.count()).toBe(0);
  });
});
