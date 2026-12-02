import { HttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { firstValueFrom } from 'rxjs';

import { Identity } from '@core/identity';
import { isOwnApiUrl } from '@core/token.interceptor';
import { TOKEN_HEADER } from '@shared/auth';

import { apiError, GRANTED, setUpHttp } from '../helpers/http';

import type { HttpTestingController } from '@angular/common/http/testing';

describe('isOwnApiUrl', () => {
  const base = 'https://party.example/';

  it('accepts same-origin /api/ paths, relative or absolute', () => {
    expect(isOwnApiUrl('/api/auth/me', base)).toBe(true);
    expect(isOwnApiUrl('https://party.example/api/sync', base)).toBe(true);
  });

  it('refuses other origins, look-alike paths and protocol-relative tricks', () => {
    expect(isOwnApiUrl('https://other.example/api/auth/me', base)).toBe(false);
    expect(isOwnApiUrl('//other.example/api/auth/me', base)).toBe(false);
    expect(isOwnApiUrl('http://party.example/api/x', base)).toBe(false);
    expect(isOwnApiUrl('/apix/thing', base)).toBe(false);
    expect(isOwnApiUrl('/assets/api/x', base)).toBe(false);
  });
});

describe('tokenInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let identity: Identity;

  beforeEach(() => {
    backend = setUpHttp();
    http = TestBed.inject(HttpClient);
    identity = TestBed.inject(Identity);
  });

  afterEach(() => backend.verify());

  it('adds the device token to our API only', () => {
    identity.signIn(GRANTED);
    void firstValueFrom(http.get('/api/auth/me'));
    void firstValueFrom(http.get('https://third-party.example/api/x'));

    expect(backend.expectOne('/api/auth/me').request.headers.get(TOKEN_HEADER)).toBe(GRANTED.token);
    expect(backend.expectOne('https://third-party.example/api/x').request.headers.has(TOKEN_HEADER)).toBe(false);
  });

  it('sends no header without a token', () => {
    void firstValueFrom(http.get('/api/auth/bootstrap'));
    expect(backend.expectOne('/api/auth/bootstrap').request.headers.has(TOKEN_HEADER)).toBe(false);
  });

  it('on 401 drops the token it sent and goes to the access screen', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    identity.signIn(GRANTED);
    const call = firstValueFrom(http.get('/api/auth/me'));
    backend.expectOne('/api/auth/me').flush(...apiError(401, 'unauthorized'));

    await expect(call).rejects.toMatchObject({ status: 401 });
    expect(identity.signedIn()).toBe(false);
    expect(navigate).toHaveBeenCalledWith('/access');
  });

  it('keeps a newer token that arrived while the refused call was out', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    identity.signIn(GRANTED);
    const call = firstValueFrom(http.get('/api/auth/me'));
    identity.signIn({ ...GRANTED, token: 'newer-token' });
    backend.expectOne('/api/auth/me').flush(...apiError(401, 'unauthorized'));

    await expect(call).rejects.toMatchObject({ status: 401 });
    expect(identity.token()).toBe('newer-token');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('leaves the identity alone on other errors', async () => {
    identity.signIn(GRANTED);
    const call = firstValueFrom(http.get('/api/auth/me'));
    backend.expectOne('/api/auth/me').flush(...apiError(403, 'admin-only'));
    await expect(call).rejects.toMatchObject({ status: 403 });
    expect(identity.signedIn()).toBe(true);
  });
});
