import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { Identity } from '@core/identity';
import { Shell } from '../src/app/shell/shell';

import { apiError, GRANTED, setUpHttp } from './helpers/http';
import { useDeviceLanguage } from './helpers/language';

describe('Shell', () => {
  it('shows who is signed in and refreshes the role from the server', async () => {
    useDeviceLanguage('pt-BR');
    const backend = setUpHttp();
    TestBed.inject(Identity).signIn(GRANTED);
    const fixture = TestBed.createComponent(Shell);
    fixture.detectChanges();
    const footer = (): string =>
      (fixture.nativeElement as HTMLElement).querySelector('[data-testid="signed-in-as"]')?.textContent ?? '';
    expect(footer()).toContain('Guest A');
    expect(footer()).toContain('Usuário');

    backend.expectOne('/api/auth/me').flush({ ...GRANTED, token: undefined, role: 'admin' });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(footer()).toContain('Administrador');
    });
  });

  it('a revoked device is signed out', async () => {
    useDeviceLanguage('en-US');
    const backend = setUpHttp();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const identity = TestBed.inject(Identity);
    identity.signIn(GRANTED);
    TestBed.createComponent(Shell).detectChanges();
    backend.expectOne('/api/auth/me').flush(...apiError(401, 'unauthorized'));
    await vi.waitFor(() => expect(identity.signedIn()).toBe(false));
    expect(navigate).toHaveBeenCalledWith('/access');
  });
});
