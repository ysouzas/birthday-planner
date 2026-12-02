import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';

import { adminGuard, signedInGuard, signedOutGuard } from '@core/access.guard';
import { Identity } from '@core/identity';

import { GRANTED, setUpHttp } from '../helpers/http';

@Component({ selector: 'app-home-stub', template: 'home' })
class HomeStub {}

@Component({ selector: 'app-access-stub', template: 'access' })
class AccessStub {}

@Component({ selector: 'app-more-stub', template: 'more' })
class MoreStub {}

@Component({ selector: 'app-admin-stub', template: 'admin' })
class AdminStub {}

async function landOn(url: string): Promise<string> {
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  return harness.routeNativeElement?.textContent ?? '';
}

describe('access guards', () => {
  beforeEach(() => {
    setUpHttp([
      { path: 'access', canActivate: [signedOutGuard], component: AccessStub },
      { path: 'mais', component: MoreStub },
      { path: 'mais/importar', canActivate: [adminGuard], component: AdminStub },
      { path: '', canActivate: [signedInGuard], component: HomeStub },
    ]);
  });

  it('sends a device without access to the access screen', async () => {
    expect(await landOn('/')).toBe('access');
  });

  it('lets a signed-in device in', async () => {
    TestBed.inject(Identity).signIn(GRANTED);
    expect(await landOn('/')).toBe('home');
  });

  it('sends a signed-in device away from the access screen', async () => {
    TestBed.inject(Identity).signIn(GRANTED);
    expect(await landOn('/access')).toBe('home');
  });

  it('sends a user device away from an admin screen, back to Mais', async () => {
    TestBed.inject(Identity).signIn(GRANTED);
    expect(await landOn('/mais/importar')).toBe('more');
  });

  it('opens an admin screen on an admin device', async () => {
    TestBed.inject(Identity).signIn({ ...GRANTED, role: 'admin' });
    expect(await landOn('/mais/importar')).toBe('admin');
  });
});
