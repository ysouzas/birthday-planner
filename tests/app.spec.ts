import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { Announcer } from '@core/announcer';
import { RELOAD } from '@core/app-update';

import { App } from '../src/app/app';
import { useDeviceLanguage } from './helpers/language';
import { fakeSwUpdate, versionReady } from './helpers/sw-update';

describe('App', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  async function render() {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    return fixture;
  }

  it('hosts the routed screen', async () => {
    const fixture = await render();
    expect(fixture.nativeElement.querySelector('router-outlet')).not.toBeNull();
  });

  it('always renders the one polite announcer and shows its message', async () => {
    const fixture = await render();
    const region = fixture.nativeElement.querySelector('[data-testid=announcer]') as HTMLElement;
    expect(region.getAttribute('role')).toBe('status');
    expect(region.textContent?.trim()).toBe('');

    TestBed.inject(Announcer).announce('Missing or invalid value: Name', 0);
    await new Promise(resolve => setTimeout(resolve, 0));
    await fixture.whenStable();
    expect(region.textContent?.trim()).toBe('Missing or invalid value: Name');
  });

  it('shows no update screen without a new version, and leaves the routed screen usable', async () => {
    const fixture = await render();
    expect(fixture.nativeElement.querySelector('[role=alertdialog]')).toBeNull();
    const routed = fixture.nativeElement.querySelector('[data-testid=routed]') as HTMLElement;
    expect(routed.inert).toBe(false);
    expect(routed.className).toBe('contents');
  });

  it.each([
    ['pt-BR', 'Atualizando a Festa de 1 ano'],
    ['en-US', 'Updating 1st birthday'],
  ])('covers the app with the update screen while a new version installs (%s)', async (language, title) => {
    useDeviceLanguage(language);
    const { sw, providers } = fakeSwUpdate();
    sw.activateUpdate.mockReturnValue(new Promise(() => undefined));
    TestBed.configureTestingModule({ providers: [...providers, { provide: RELOAD, useValue: vi.fn() }] });
    const fixture = await render();
    expect(sw.checkForUpdate).toHaveBeenCalled();

    sw.versionUpdates.next(versionReady());
    await fixture.whenStable();
    const dialog = fixture.nativeElement.querySelector('[role=alertdialog]') as HTMLElement;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.querySelector('#update-title')?.textContent?.trim()).toBe(title);
    expect(dialog.querySelector('#update-text')?.textContent?.trim()).not.toBe('');
    // The screen it covers is out of reach, and its title takes the focus so it is read out at once.
    expect((fixture.nativeElement.querySelector('[data-testid=routed]') as HTMLElement).inert).toBe(true);
    const heading = dialog.querySelector<HTMLElement>('#update-title');
    expect(heading?.getAttribute('tabindex')).toBe('-1');
    expect(document.activeElement).toBe(heading);
    // Reduced motion slows the spinner down instead of stopping it: the screen must still look busy.
    const spinner = dialog.querySelector('svg')?.getAttribute('class') ?? '';
    expect(spinner).toContain('animate-spin');
    expect(spinner).toContain('motion-reduce:[animation-duration:8s]');
    expect(spinner).not.toContain('animate-none');
  });
});
