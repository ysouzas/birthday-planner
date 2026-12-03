import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { NavigationFocus } from '@core/navigation-focus';

import type { Routes } from '@angular/router';

const routes: Routes = [
  { path: 'guests', children: [] },
  { path: 'guests/:id', children: [] },
  { path: 'tasks', children: [] },
  { path: '', pathMatch: 'full', redirectTo: 'guests' },
];

async function start(url = '/guests') {
  TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
  const focus = TestBed.inject(NavigationFocus);
  const harness = await RouterTestingHarness.create(url);
  const heading = document.createElement('h1');
  focus.register(heading);
  return { focus, harness, heading, router: TestBed.inject(Router) };
}

describe('NavigationFocus', () => {
  it('asks nothing on the first load, redirects included', async () => {
    const { focus, heading } = await start('/');
    expect(focus.claim(heading)).toBe(false);
  });

  it('asks once per screen change, then not again', async () => {
    const { focus, harness, heading } = await start();
    await harness.navigateByUrl('/tasks');
    expect(focus.claim(heading)).toBe(true);
    expect(focus.claim(heading)).toBe(false);
    await harness.navigateByUrl('/guests/guest-a');
    expect(focus.claim(heading)).toBe(true);
  });

  it('ignores query param and fragment changes on the same screen (filters)', async () => {
    const { focus, harness, heading } = await start();
    await harness.navigateByUrl('/guests?filter=children');
    await harness.navigateByUrl('/guests?filter=children#top');
    expect(focus.claim(heading)).toBe(false);
  });

  it('gives the request to the newest heading, and back to the older one once it is gone', async () => {
    const { focus, harness, heading } = await start();
    const detail = document.createElement('h2');
    focus.register(detail);
    await harness.navigateByUrl('/tasks');
    expect(focus.claim(heading)).toBe(false);
    expect(focus.claim(detail)).toBe(true);

    focus.unregister(detail);
    await harness.navigateByUrl('/guests');
    expect(focus.claim(heading)).toBe(true);
  });

  it('takes the current screen as the first one when created after the first navigation', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter(routes)] });
    const harness = await RouterTestingHarness.create('/guests');
    const focus = TestBed.inject(NavigationFocus);
    const heading = document.createElement('h1');
    focus.register(heading);
    await harness.navigateByUrl('/guests?filter=adults');
    expect(focus.claim(heading)).toBe(false);
    await harness.navigateByUrl('/tasks');
    expect(focus.claim(heading)).toBe(true);
  });
});
