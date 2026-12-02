import { TestBed } from '@angular/core/testing';

import { StatusPill } from '@components/status-pill/status-pill';

import type { PillTone } from '@components/status-pill/status-pill';

function render(tone?: PillTone): HTMLElement {
  const fixture = TestBed.createComponent(StatusPill);
  fixture.componentRef.setInput('label', 'Confirmado');
  if (tone) {
    fixture.componentRef.setInput('tone', tone);
  }
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('StatusPill', () => {
  it('shows the word with the pill of its tone', () => {
    const pill = render('ok');
    expect(pill.textContent).toBe('Confirmado');
    expect(pill.className).toBe('pill-ok');
  });

  it.each(['warn', 'bad', 'info', 'neutral'] as const)('maps %s to its pill utility', tone => {
    expect(render(tone).className).toBe(`pill-${tone}`);
  });

  it('is neutral by default', () => {
    expect(render().className).toBe('pill-neutral');
  });
});
