import { TestBed } from '@angular/core/testing';

import { KpiTile } from '@components/kpi-tile/kpi-tile';

import type { KpiTone } from '@components/kpi-tile/kpi-tile';

function render(inputs: { tone?: KpiTone; pressed?: boolean } = {}) {
  const fixture = TestBed.createComponent(KpiTile);
  fixture.componentRef.setInput('label', 'Confirmados');
  fixture.componentRef.setInput('value', 12);
  Object.entries(inputs).forEach(([name, value]) => fixture.componentRef.setInput(name, value));
  fixture.detectChanges();
  const button = (fixture.nativeElement as HTMLElement).querySelector('button');
  if (!button) {
    throw new Error('No button');
  }
  return { fixture, button, spans: [...button.querySelectorAll('span')] };
}

describe('KpiTile', () => {
  it('shows the label and the number, as a filter button', () => {
    const { button, spans } = render({ tone: 'ok', pressed: true });
    expect(spans[0].textContent).toBe('Confirmados');
    expect(spans[1].textContent).toBe('12');
    expect(spans[1].className).toContain('text-ok');
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });

  it('uses plain ink and is not pressed by default', () => {
    const { button, spans } = render();
    expect(spans[1].className).toContain('text-ink');
    expect(button.getAttribute('aria-pressed')).toBe('false');
  });

  it('keeps the pressed tile outlined in forced colours, where both borders look alike', () => {
    expect(render({ pressed: true }).button.className).toContain('forced-colors:outline-2');
    expect(render().button.className).not.toContain('forced-colors:outline-2');
  });

  it('reports a press', () => {
    const { fixture, button } = render();
    let presses = 0;
    fixture.componentInstance.selected.subscribe(() => presses++);
    button.click();
    expect(presses).toBe(1);
  });
});
