import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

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

  it('hosts the routed screen and sets the title in the device language', async () => {
    useDeviceLanguage('en-US');
    const fixture = await render();
    expect(fixture.nativeElement.querySelector('router-outlet')).not.toBeNull();
    expect(TestBed.inject(Title).getTitle()).toBe('1st birthday');
  });

  it('shows no update screen without a new version', async () => {
    const fixture = await render();
    expect(fixture.nativeElement.querySelector('[role=alertdialog]')).toBeNull();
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
  });
});
