import { TestBed } from '@angular/core/testing';

import { GuestBox } from '@pages/guests/guest-box';

import { textOf } from '../helpers/dom';
import { useDeviceLanguage } from '../helpers/language';

function render(name: string | null, showEmpty = false, language = 'pt-BR'): HTMLElement {
  useDeviceLanguage(language);
  const fixture = TestBed.createComponent(GuestBox);
  fixture.componentRef.setInput('name', name);
  fixture.componentRef.setInput('showEmpty', showEmpty);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('GuestBox', () => {
  it('shows the family box as a chip', () => {
    const el = render('Família A');
    expect(textOf(el)).toBe('Família A');
    expect(el.querySelector('[data-testid="guest-box"]')).not.toBeNull();
  });

  it('says "Sem família" only when asked to', () => {
    expect(textOf(render(null))).toBe('');
    expect(textOf(render(null, true))).toBe('Sem família');
  });

  it('speaks English on an English device', () => {
    expect(textOf(render(null, true, 'en-US'))).toBe('No family');
  });
});
