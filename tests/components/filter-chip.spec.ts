import { TestBed } from '@angular/core/testing';

import { FilterChip } from '@components/filter-chip/filter-chip';

function render(pressed: boolean) {
  const fixture = TestBed.createComponent(FilterChip);
  fixture.componentRef.setInput('label', 'Nível 1');
  fixture.componentRef.setInput('pressed', pressed);
  fixture.detectChanges();
  const button = (fixture.nativeElement as HTMLElement).querySelector('button');
  if (!button) {
    throw new Error('No button');
  }
  return { fixture, button };
}

describe('FilterChip', () => {
  it('is a 44 px toggle button that says whether it is on', () => {
    const { button } = render(true);
    expect(button.type).toBe('button');
    expect(button.textContent?.trim()).toBe('Nível 1');
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.className).toContain('min-h-11');
  });

  it('reports a press', () => {
    const { fixture, button } = render(false);
    expect(button.getAttribute('aria-pressed')).toBe('false');
    let presses = 0;
    fixture.componentInstance.toggled.subscribe(() => presses++);
    button.click();
    expect(presses).toBe(1);
  });
});
