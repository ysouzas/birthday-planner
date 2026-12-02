import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RouterTestingHarness } from '@angular/router/testing';

import { signedInGuard, signedOutGuard } from '@core/access.guard';
import { Identity } from '@core/identity';

import { GRANTED, setUpHttp } from '../helpers/http';

@Component({ selector: 'app-home-stub', template: 'home' })
class HomeStub {}

@Component({ selector: 'app-access-stub', template: 'access' })
class AccessStub {}

async function landOn(url: string): Promise<string> {
  const harness = await RouterTestingHarness.create();
  await harness.navigateByUrl(url);
  return harness.routeNativeElement?.textContent ?? '';
}

describe('access guards', () => {
  beforeEach(() => {
    setUpHttp([
      { path: 'access', canActivate: [signedOutGuard], component: AccessStub },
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
});
