import { TestBed } from '@angular/core/testing';

import { GuestLevels } from '@pages/guests/guest-levels';

import { textOf } from '../helpers/dom';
import { useDeviceLanguage } from '../helpers/language';

import type { Affinity } from '@shared/guests';

function render(affinity: Affinity, showEmpty = false, language = 'pt-BR'): HTMLElement {
  useDeviceLanguage(language);
  const fixture = TestBed.createComponent(GuestLevels);
  fixture.componentRef.setInput('affinity', affinity);
  fixture.componentRef.setInput('showEmpty', showEmpty);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('GuestLevels', () => {
  it('shows one chip per level', () => {
    expect(textOf(render({ everyone: false, levels: [1, 3] }))).toBe('Nível 1 Nível 3');
  });

  it('shows "Todos (dono da festa)" instead of the chips for a host', () => {
    const el = render({ everyone: true, levels: [1] });
    expect(textOf(el)).toBe('Todos (dono da festa)');
    expect(el.querySelector('[data-testid="levels-all"]')).not.toBeNull();
  });

  it('says "Sem nível" only when asked to', () => {
    expect(textOf(render({ everyone: false, levels: [] }))).toBe('');
    expect(textOf(render({ everyone: false, levels: [] }, true))).toBe('Sem nível');
  });

  it('speaks English on an English device', () => {
    expect(textOf(render({ everyone: true, levels: [] }, false, 'en-US'))).toBe('Everyone (host)');
  });
});
