import { TestBed } from '@angular/core/testing';

import { TimeoutError } from 'rxjs';

import { Identity } from '@core/identity';
import { MalformedAnswerError, SYNC_TIMEOUT_MS, SyncApi } from '@core/sync-api';
import { TOKEN_HEADER } from '@shared/auth';

import { GRANTED, setUpHttp } from '../helpers/http';
import { syncAnswer, T1 } from '../helpers/sync';

import type { MutationOp } from '@shared/sync';

const OP: MutationOp = { opId: 'op-1', target: 'guest', docId: 'g1', action: 'patch', fields: { rsvp: 'confirmed' } };

describe('SyncApi', () => {
  it('pulls everything without a cursor, with the device token', async () => {
    const http = setUpHttp();
    TestBed.inject(Identity).signIn(GRANTED);
    const answer = TestBed.inject(SyncApi).pull(null);
    const req = http.expectOne('/api/sync');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.keys()).toEqual([]);
    expect(req.request.headers.get(TOKEN_HEADER)).toBe(GRANTED.token);
    req.flush(syncAnswer({ full: true }));
    await expect(answer).resolves.toMatchObject({ full: true });
  });

  it('pulls what changed since the cursor', async () => {
    const http = setUpHttp();
    const answer = TestBed.inject(SyncApi).pull(T1);
    const req = http.expectOne(r => r.url === '/api/sync');
    expect(req.request.params.get('since')).toBe(T1);
    req.flush(syncAnswer());
    await expect(answer).resolves.toMatchObject({ full: false });
  });

  it('sends the poll at low fetch priority, other pulls at the default', async () => {
    const http = setUpHttp();
    const api = TestBed.inject(SyncApi);
    const poll = api.pull(T1, 'low');
    const polled = http.expectOne(r => r.url === '/api/sync');
    expect(polled.request.priority).toBe('low');
    polled.flush(syncAnswer());
    await poll;

    const refresh = api.pull(null);
    const pulled = http.expectOne('/api/sync');
    expect(pulled.request.priority).toBeUndefined();
    pulled.flush(syncAnswer({ full: true }));
    await refresh;
  });

  it('posts one chunk of ops', async () => {
    const http = setUpHttp();
    const answer = TestBed.inject(SyncApi).push([OP]);
    const req = http.expectOne('/api/mutations');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ ops: [OP] });
    req.flush({ results: [{ opId: 'op-1', status: 'applied' }], now: T1 });
    await expect(answer).resolves.toMatchObject({ now: T1 });
  });

  it('rejects an answer that is not the contract', async () => {
    const http = setUpHttp();
    const pull = TestBed.inject(SyncApi).pull(null);
    http.expectOne('/api/sync').flush('<html>');
    await expect(pull).rejects.toBeInstanceOf(MalformedAnswerError);
    const push = TestBed.inject(SyncApi).push([OP]);
    http.expectOne('/api/mutations').flush({ ok: true });
    await expect(push).rejects.toBeInstanceOf(MalformedAnswerError);
  });

  it('gives up on a stalled call', async () => {
    vi.useFakeTimers();
    setUpHttp();
    const pull = TestBed.inject(SyncApi).pull(null);
    const failed = expect(pull).rejects.toBeInstanceOf(TimeoutError);
    await vi.advanceTimersByTimeAsync(SYNC_TIMEOUT_MS);
    await failed;
    vi.useRealTimers();
  });
});
