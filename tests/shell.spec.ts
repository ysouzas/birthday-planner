import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { Identity } from '@core/identity';
import { Shell } from '../src/app/shell/shell';

import { apiError, GRANTED, setUpHttp } from './helpers/http';
import { useDeviceLanguage } from './helpers/language';

/** Empty routed screen used as a navigation target. */
@Component({ template: '' })
class Blank {}

const TABS = ['convidados', 'orcamentos', 'tarefas', 'mesas', 'mais'];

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

  it('every tab is a link, and the open one is marked as the current page', async () => {
    useDeviceLanguage('pt-BR');
    setUpHttp(TABS.map(path => ({ path, component: Blank })));
    TestBed.inject(Identity).signIn(GRANTED);
    const fixture = TestBed.createComponent(Shell);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const links = (path: string): HTMLAnchorElement[] => [
      ...el.querySelectorAll<HTMLAnchorElement>(`a[href="/${path}"]`),
    ];
    expect(TABS.map(path => links(path).length)).toEqual([2, 2, 2, 2, 2]); // sidebar + tab bar

    await TestBed.inject(Router).navigateByUrl('/tarefas');
    await fixture.whenStable();
    fixture.detectChanges();
    const current = [...el.querySelectorAll('a[aria-current="page"]')];
    expect(current).toEqual(links('tarefas'));
    const [side, tab] = links('tarefas');
    expect(side.className).toContain('bg-ink');
    expect(tab.className).toContain('text-accent');
    expect(links('convidados')[1].className).toContain('text-muted');
  });

  it('the sidebar calls Mais "Admin" on an admin device', () => {
    useDeviceLanguage('pt-BR');
    setUpHttp(TABS.map(path => ({ path, component: Blank })));
    TestBed.inject(Identity).signIn({ ...GRANTED, role: 'admin' });
    const fixture = TestBed.createComponent(Shell);
    fixture.detectChanges();
    const labels = [...(fixture.nativeElement as HTMLElement).querySelectorAll('a[href="/mais"]')].map(a =>
      a.textContent?.trim()
    );
    expect(labels).toEqual(['Admin', 'Mais']);
  });
});
