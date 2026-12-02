import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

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
  it('steps by one, never below 0, announces the value and goes back to the list', () => {
    const { fixture, el } = render('pt-BR');
    buttonNamed(el, 'Menos um adulto').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.adults()).toBe(45);
    expect(plain(el.querySelector('[aria-live="polite"]')?.textContent)).toBe('45 adultos');

    buttonNamed(el, 'Voltar à lista atual').click();
    fixture.detectChanges();
    expect(fixture.componentInstance.adults()).toBe(46);

    fixture.componentInstance.adults.set(0);
    fixture.detectChanges();
    expect(buttonNamed(el, 'Menos um adulto').disabled).toBe(true);
  });

  it('every control is named, in English too', () => {
    const { el } = render('en-US');
    expect(buttonNamed(el, 'One adult more')).toBeTruthy();
    expect(el.querySelector('label')?.textContent?.trim()).toBe('Adults');
    expect(el.querySelector('input')?.getAttribute('inputmode')).toBe('numeric');
  });
});
