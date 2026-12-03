import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ConfirmRow } from '@components/confirm-row/confirm-row';

import { useDeviceLanguage } from '../helpers/language';

@Component({
  imports: [ConfirmRow],
  template: `<app-confirm-row
    message="Revoke Guest A?"
    confirmLabel="Revoke"
    [busy]="busy()"
    (confirmed)="confirmed = confirmed + 1"
    (cancelled)="cancelled = cancelled + 1" />`,
})
class Host {
  readonly busy = signal(false);
  confirmed = 0;
  cancelled = 0;
}

function render() {
  useDeviceLanguage('pt-BR');
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const row = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('app-confirm-row');
  if (!row) {
    throw new Error('No confirm row');
  }
  return { fixture, row, buttons: [...row.querySelectorAll('button')], host: fixture.componentInstance };
}

describe('ConfirmRow', () => {
  it('is a named group that takes focus, with the action and a translated Cancel', async () => {
    const { fixture, row, buttons } = render();
    await fixture.whenStable();
    expect(row.getAttribute('role')).toBe('group');
    const label = row.getAttribute('aria-labelledby') ?? '';
    expect(document.getElementById(label)?.textContent).toBe('Revoke Guest A?');
    expect(buttons.map(b => b.textContent?.trim())).toEqual(['Revoke', 'Cancelar']);
    expect(buttons.every(b => b.type === 'button')).toBe(true);
    expect(document.activeElement).toBe(row);
  });

  it('confirms, cancels, and cancels on Escape', () => {
    const { row, buttons, host } = render();
    buttons[0].click();
    buttons[1].click();
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(host.confirmed).toBe(1);
    expect(host.cancelled).toBe(2);
  });

  it('while busy both buttons stay focusable but say so and ignore taps', () => {
    const { fixture, row, buttons, host } = render();
    host.busy.set(true);
    fixture.detectChanges();
    buttons[0].focus();
    expect(buttons.every(b => b.getAttribute('aria-disabled') === 'true' && !b.disabled)).toBe(true);
    buttons[0].click();
    buttons[1].click();
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(host.confirmed).toBe(0);
    expect(host.cancelled).toBe(0);
    expect(document.activeElement).toBe(buttons[0]);
  });
});
