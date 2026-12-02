import { TestBed } from '@angular/core/testing';

import { Progress } from '@pages/progress/progress';

import { useDeviceLanguage } from '../helpers/language';

function render(language: string): HTMLElement {
  useDeviceLanguage(language);
  const fixture = TestBed.createComponent(Progress);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('Progress', () => {
  it('shows Portuguese on a Portuguese device', () => {
    const el = render('pt-PT');
    expect(el.querySelector('h1')?.textContent).toContain('Festa de 1 ano');
    expect(el.textContent).toContain('Em construção');
  });

  it('shows English on any other device', () => {
    const el = render('en-US');
    expect(el.querySelector('h1')?.textContent).toContain('1st birthday');
    expect(el.textContent).toContain('In progress');
  });

  it('counts the finished steps', () => {
    const el = render('en-US');
    expect(el.querySelector('#progress-title')?.textContent).toMatch(/10 of 11 steps/);
  });
});
