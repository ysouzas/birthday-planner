import { TestBed } from '@angular/core/testing';

import { AdminState, REQUESTS_POLL_MS } from '@core/admin-state';
import { Identity } from '@core/identity';

import { apiError, GRANTED, setUpHttp } from '../helpers/http';
import { useDeviceLanguage } from '../helpers/language';

import type { HttpTestingController } from '@angular/common/http/testing';

const REQUESTS = '/api/auth/requests';
const DEVICES = '/api/auth/devices';
const realSetTimeout = globalThis.setTimeout;

let backend: HttpTestingController;

/** Lets promises settle with real macrotasks and runs the effects, while the polling timers stay fake. */
async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await new Promise(resolve => realSetTimeout(resolve, 0));
    TestBed.tick();
  }
}

/** The state as the page provides it, on a device with the given role. */
async function create(role: 'admin' | 'user'): Promise<AdminState> {
  TestBed.inject(Identity).signIn({ ...GRANTED, role });
  const state = TestBed.inject(AdminState);
  await settle();
  return state;
}

/** An admin state past its first devices and requests calls. */
async function started(): Promise<AdminState> {
  const state = await create('admin');
  backend.expectOne(DEVICES).flush([]);
  vi.advanceTimersByTime(0);
  backend.expectOne(REQUESTS).flush([]);
  await settle();
  return state;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
  useDeviceLanguage('en-US');
  TestBed.configureTestingModule({ providers: [AdminState] });
  backend = setUpHttp();
});

afterEach(() => {
  backend.verify();
  vi.useRealTimers();
});

describe('AdminState', () => {
  it('calls no admin route on a user device', async () => {
    await create('user');
    vi.advanceTimersByTime(REQUESTS_POLL_MS * 3);
    backend.expectNone(() => true);
  });

  it('keeps going after a failed poll, with the error translated', async () => {
    const state = await create('admin');
    backend.expectOne(DEVICES).flush([]);
    vi.advanceTimersByTime(0);
    backend.expectOne(REQUESTS).flush(null, { status: 0, statusText: 'Unknown Error' });
    await settle();
    expect(state.requestsLoaded()).toBe(true);
    expect(state.requestsError()?.message).toContain('No connection');

    vi.advanceTimersByTime(REQUESTS_POLL_MS);
    backend.expectOne(REQUESTS).flush([]);
    await settle();
    expect(state.requestsError()).toBeNull();
  });

  it('a device demoted elsewhere asks who it is, then stops polling', async () => {
    const identity = TestBed.inject(Identity);
    await create('admin');
    backend.expectOne(DEVICES).flush([]);
    vi.advanceTimersByTime(0);
    backend.expectOne(REQUESTS).flush(...apiError(403, 'admin-only'));
    await settle();
    backend.expectOne('/api/auth/me').flush({ ...GRANTED, token: undefined, role: 'user' });
    await settle();
    expect(identity.isAdmin()).toBe(false);
    vi.advanceTimersByTime(REQUESTS_POLL_MS * 3);
    backend.expectNone(REQUESTS);
  });

  it('runs one action at a time', async () => {
    const state = await started();
    const first = state.approve('r1', 'user');
    expect(state.busy()).toBe('r1');
    expect(await state.reject('r2')).toBe(false);
    backend.expectNone(`${REQUESTS}/r2/reject`);
    backend.expectOne(`${REQUESTS}/r1/approve`).flush(null, { status: 204, statusText: 'No Content' });
    expect(await first).toBe(true);
    expect(state.busy()).toBeNull();
  });

  it('loads the activity log on demand', async () => {
    const state = await started();
    void state.loadActivity();
    expect(state.activityLoading()).toBe(true);
    backend.expectOne(req => req.url === '/api/activity').flush(...apiError(500, 'server-error'));
    await settle();
    expect(state.activityLoading()).toBe(false);
    expect(state.activityError()?.code).toBe('server-error');
  });
});
