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

const TABS = ['guests', 'budgets', 'tasks', 'tables', 'more'];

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

    await TestBed.inject(Router).navigateByUrl('/tasks');
    await fixture.whenStable();
    fixture.detectChanges();
    const current = [...el.querySelectorAll('a[aria-current="page"]')];
    expect(current).toEqual(links('tasks'));
    const [side, tab] = links('tasks');
    expect(side.className).toContain('bg-ink');
    expect(tab.className).toContain('text-accent');
    expect(links('guests')[1].className).toContain('text-muted');
  });

  it('the sidebar calls Mais "Admin" on an admin device', () => {
    useDeviceLanguage('pt-BR');
    setUpHttp(TABS.map(path => ({ path, component: Blank })));
    TestBed.inject(Identity).signIn({ ...GRANTED, role: 'admin' });
    const fixture = TestBed.createComponent(Shell);
    fixture.detectChanges();
    const labels = [...(fixture.nativeElement as HTMLElement).querySelectorAll('a[href="/more"]')].map(a =>
      a.textContent?.trim()
    );
    expect(labels).toEqual(['Admin', 'Mais']);
  });

  it('keeps the content and the tab bar clear of the side safe areas in landscape', () => {
    useDeviceLanguage('en-US');
    setUpHttp(TABS.map(path => ({ path, component: Blank })));
    TestBed.inject(Identity).signIn(GRANTED);
    const fixture = TestBed.createComponent(Shell);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const main = el.querySelector('main')?.className ?? '';
    const tabBar = el.querySelectorAll('nav')[1]?.className ?? '';
    expect(main).toContain('pl-[max(env(safe-area-inset-left),1rem)]');
    expect(main).toContain('pr-[max(env(safe-area-inset-right),1rem)]');
    expect(tabBar).toContain('pl-[max(env(safe-area-inset-left),0.25rem)]');
    expect(tabBar).toContain('pr-[max(env(safe-area-inset-right),0.25rem)]');
  });

  it.each([
    ['pt-BR', 'Pular para o conteúdo'],
    ['en-US', 'Skip to content'],
  ])('starts with a skip link that is shown on focus and moves the focus to the screen (%s)', (language, text) => {
    useDeviceLanguage(language);
    setUpHttp(TABS.map(path => ({ path, component: Blank })));
    TestBed.inject(Identity).signIn(GRANTED);
    const fixture = TestBed.createComponent(Shell);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    document.body.append(el);
    const skip = el.querySelector<HTMLAnchorElement>('a, button');
    expect(skip?.dataset['testid']).toBe('skip-link');
    expect(skip?.textContent?.trim()).toBe(text);
    expect(skip?.getAttribute('href')).toBe('#content');
    expect(skip?.className).toContain('not-focus:sr-only');

    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    skip?.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(el.querySelector('main#content'));
    expect(el.querySelector('main')?.getAttribute('tabindex')).toBe('-1');
    el.remove();
  });
});
