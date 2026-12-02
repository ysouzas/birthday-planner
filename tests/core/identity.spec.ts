import { TestBed } from '@angular/core/testing';

import { ACCESS_REQUEST_KEY, Identity, IDENTITY_KEY } from '@core/identity';

import { GRANTED } from '../helpers/http';

import type { PendingRequest } from '@core/identity';

const PENDING: PendingRequest = {
  requestId: 'r1',
  code: 'ABCDEFGH',
  expiresAt: '2030-01-01T00:00:00Z',
  requestSecret: 'secret',
  name: 'Guest A',
  deviceLabel: 'iPhone',
};

const stored = (key: string): unknown => JSON.parse(localStorage.getItem(key) ?? 'null');

describe('Identity', () => {
  it('starts signed out with nothing stored', () => {
    const identity = TestBed.inject(Identity);
    expect(identity.signedIn()).toBe(false);
    expect(identity.identity()).toBeNull();
    expect(identity.token()).toBe('');
    expect(identity.isAdmin()).toBe(false);
  });

  it('keeps the granted identity and token, and drops the pending request', () => {
    const identity = TestBed.inject(Identity);
    identity.setPending(PENDING);
    identity.signIn({ ...GRANTED, role: 'admin' });

    expect(identity.signedIn()).toBe(true);
    expect(identity.isAdmin()).toBe(true);
    expect(identity.identity()).toEqual({ name: 'Guest A', deviceId: 'device-1', label: 'iPhone', role: 'admin' });
    expect(stored(IDENTITY_KEY)).toEqual({ ...GRANTED, role: 'admin' });
    expect(identity.pending()).toBeNull();
    expect(localStorage.getItem(ACCESS_REQUEST_KEY)).toBeNull();
  });

  it('restores a stored identity and a pending request on a new page load', () => {
    localStorage.setItem(IDENTITY_KEY, JSON.stringify(GRANTED));
    localStorage.setItem(ACCESS_REQUEST_KEY, JSON.stringify(PENDING));
    const identity = TestBed.inject(Identity);
    expect(identity.token()).toBe(GRANTED.token);
    expect(identity.pending()).toEqual(PENDING);
  });

  it('ignores a malformed stored value instead of half signing in', () => {
    localStorage.setItem(IDENTITY_KEY, JSON.stringify({ ...GRANTED, role: 'owner' }));
    localStorage.setItem(ACCESS_REQUEST_KEY, '{not json');
    const identity = TestBed.inject(Identity);
    expect(identity.signedIn()).toBe(false);
    expect(identity.pending()).toBeNull();
  });

  it('signs out: token and identity are gone from memory and storage', () => {
    const identity = TestBed.inject(Identity);
    identity.signIn(GRANTED);
    identity.signOut();
    expect(identity.signedIn()).toBe(false);
    expect(localStorage.getItem(IDENTITY_KEY)).toBeNull();
  });

  it('drops a token only while it is still the current one', () => {
    const identity = TestBed.inject(Identity);
    identity.signIn(GRANTED);
    expect(identity.dropToken('an-older-token')).toBe(false);
    expect(identity.signedIn()).toBe(true);
    expect(identity.dropToken(GRANTED.token)).toBe(true);
    expect(identity.signedIn()).toBe(false);
  });

  it('updates name and role from the server for the same device only', () => {
    const identity = TestBed.inject(Identity);
    identity.signIn(GRANTED);
    identity.update({ name: 'Guest B', deviceId: 'other', label: 'Mac', role: 'admin' });
    expect(identity.isAdmin()).toBe(false);
    identity.update({ name: 'Guest B', deviceId: 'device-1', label: 'Mac', role: 'admin' });
    expect(identity.identity()?.name).toBe('Guest B');
    expect(identity.isAdmin()).toBe(true);
    expect(identity.token()).toBe(GRANTED.token);
  });

  it('keeps working in memory when storage throws', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    const identity = TestBed.inject(Identity);
    identity.signIn(GRANTED);
    expect(identity.signedIn()).toBe(true);
  });

  it('follows sign-in from another tab', () => {
    const identity = TestBed.inject(Identity);
    localStorage.setItem(IDENTITY_KEY, JSON.stringify(GRANTED));
    window.dispatchEvent(new StorageEvent('storage', { key: IDENTITY_KEY }));
    expect(identity.signedIn()).toBe(true);
  });
});
