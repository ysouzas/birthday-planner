import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter, TitleStrategy } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { I18nTitleStrategy } from '@core/i18n-title';

import { routes } from '../../src/app/app.routes';
import { useDeviceLanguage } from '../helpers/language';

import type { TitleKey } from '@core/i18n-title';
import type { Routes } from '@angular/router';

const testRoutes: Routes = [
  { path: 'guests', title: 'navGuests' satisfies TitleKey, children: [] },
  {
    path: 'budgets',
    title: 'navBudgets' satisfies TitleKey,
    children: [
      { path: '', children: [] },
      { path: 'new', title: 'screenNewBudget' satisfies TitleKey, children: [] },
    ],
  },
  { path: 'plain', children: [] },
  { path: 'unknown', title: 'notAKey', children: [] },
];

async function open(url: string): Promise<RouterTestingHarness> {
  TestBed.configureTestingModule({
    providers: [provideRouter(testRoutes), { provide: TitleStrategy, useClass: I18nTitleStrategy }],
  });
  const harness = await RouterTestingHarness.create(url);
  TestBed.tick();
  return harness;
}

const title = (): string => TestBed.inject(Title).getTitle();

describe('I18nTitleStrategy', () => {
  it.each([
    ['en-US', '/guests', 'Guests · 1st birthday'],
    ['pt-BR', '/guests', 'Convidados · Festa de 1 ano'],
    ['en-US', '/budgets', 'Budgets · 1st birthday'],
    ['en-US', '/budgets/new', 'New budget · 1st birthday'],
    ['en-US', '/plain', '1st birthday'],
    ['en-US', '/unknown', '1st birthday'],
  ])('titles %s %s as "%s", the screen first', async (language, url, expected) => {
    useDeviceLanguage(language);
    await open(url);
    expect(title()).toBe(expected);
  });

  it('follows each navigation', async () => {
    useDeviceLanguage('en-US');
    const harness = await open('/guests');
    await harness.navigateByUrl('/budgets/new');
    TestBed.tick();
    expect(title()).toBe('New budget · 1st birthday');
  });

  it('titles the screen again when the device language changes', async () => {
    useDeviceLanguage('en-US');
    await open('/guests');
    useDeviceLanguage('pt-BR');
    window.dispatchEvent(new Event('languagechange'));
    TestBed.tick();
    expect(title()).toBe('Convidados · Festa de 1 ano');
  });

  it('gives every screen of the app its own title (the shell frame has none)', () => {
    const screens = (list: Routes): Routes =>
      list.flatMap(route => [
        ...(route.loadComponent && route.path !== '' ? [route] : []),
        ...screens(route.children ?? []),
      ]);
    const keys = screens(routes).map(route => route.title);
    expect(keys).not.toContain(undefined);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
