import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { LIVE_REGION_DEBOUNCE_MS } from '@core/debounced';
import { AdultsStepper } from '@pages/budgets/adults-stepper';

import { buttonNamed, plain } from '../helpers/budgets';
import { useDeviceLanguage } from '../helpers/language';

@Component({
  imports: [AdultsStepper],
  template: '<app-adults-stepper [(value)]="adults" [current]="46" />',
})
class Host {
  readonly adults = signal(46);
}

function render(language: string) {
  useDeviceLanguage(language);
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('AdultsStepper', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('steps by one, never below 0, announces the value and goes back to the list', () => {
    const { fixture, el } = render('pt-BR');
    expect(plain(el.querySelector('[aria-live="polite"]')?.textContent)).toBe('46 adultos');
    buttonNamed(el, 'Menos um adulto').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.adults()).toBe(45);
    vi.advanceTimersByTime(LIVE_REGION_DEBOUNCE_MS);
    fixture.detectChanges();
    expect(plain(el.querySelector('[aria-live="polite"]')?.textContent)).toBe('45 adultos');

    buttonNamed(el, 'Voltar à lista atual').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.adults()).toBe(46);

    fixture.componentInstance.adults.set(0);
    fixture.detectChanges();
    expect(buttonNamed(el, 'Menos um adulto').disabled).toBe(true);
  });

  it('announces a typed number once it settles, not each digit', () => {
    const { fixture, el } = render('en-US');
    const input = el.querySelector<HTMLInputElement>('input');
    const live = () => plain(el.querySelector('[aria-live="polite"]')?.textContent);
    const typeAndWait = (value: string, ms: number) => {
      if (input) {
        input.value = value;
        input.dispatchEvent(new Event('input'));
      }
      fixture.detectChanges();
      vi.advanceTimersByTime(ms);
      fixture.detectChanges();
    };
    typeAndWait('5', LIVE_REGION_DEBOUNCE_MS / 2);
    expect(live()).toBe('46 adults');
    typeAndWait('50', LIVE_REGION_DEBOUNCE_MS / 2);
    // "5 adults" was never read.
    expect(live()).toBe('46 adults');
    vi.advanceTimersByTime(LIVE_REGION_DEBOUNCE_MS / 2);
    fixture.detectChanges();
    expect(live()).toBe('50 adults');
  });

  it('every control is named, in English too', () => {
    const { el } = render('en-US');
    expect(buttonNamed(el, 'One adult more')).toBeTruthy();
    expect(el.querySelector('label')?.textContent?.trim()).toBe('Adults');
    expect(el.querySelector('input')?.getAttribute('inputmode')).toBe('numeric');
  });
});
