import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ToastRegion } from '@components/toast-region/toast-region';
import { TOAST_MS, Toasts } from '@core/toasts';

import { useDeviceLanguage } from '../helpers/language';

@Component({
  imports: [ToastRegion],
  template: `<button type="button" data-testid="outside">Delete</button><app-toast-region />`,
})
class Host {}

function render(language = 'en-US') {
  useDeviceLanguage(language);
  const fixture = TestBed.createComponent(Host);
  fixture.autoDetectChanges();
  const root = fixture.nativeElement as HTMLElement;
  const toasts = TestBed.inject(Toasts);
  const region = (): HTMLElement => {
    const el = root.querySelector<HTMLElement>('[data-testid="toast-region"]');
    if (!el) {
      throw new Error('No toast region');
    }
    return el;
  };
  const items = (): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('[data-toast]')];
  const button = (item: HTMLElement | undefined, id: string): HTMLButtonElement => {
    const el = item?.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
    if (!el) {
      throw new Error(`No ${id}`);
    }
    return el;
  };
  return { fixture, root, toasts, region, items, button };
}

describe('ToastRegion', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is in the page before any toast, named in the device language', () => {
    const { region, items } = render('pt-BR');
    expect(region().getAttribute('role')).toBe('region');
    expect(region().getAttribute('aria-label')).toBe('Notificações');
    expect(items()).toHaveLength(0);
  });

  it('shows the message, the action and a named close button, and never takes the focus', async () => {
    const { fixture, root, toasts, items, button } = render();
    const outside = root.querySelector<HTMLButtonElement>('[data-testid="outside"]');
    outside?.focus();
    toasts.show('Guest A moved to the trash', { label: 'Undo', run: () => undefined });
    await fixture.whenStable();

    const [item] = items();
    expect(item?.textContent).toContain('Guest A moved to the trash');
    expect(button(item, 'toast-action').textContent.trim()).toBe('Undo');
    expect(button(item, 'toast-close').getAttribute('aria-label')).toBe('Close notification');
    expect(document.activeElement).toBe(outside);
  });

  it('closing the focused toast gives the focus back to where it was', async () => {
    const { fixture, root, toasts, items, button } = render();
    const outside = root.querySelector<HTMLButtonElement>('[data-testid="outside"]');
    outside?.focus();
    toasts.show('Guest A moved to the trash');
    await fixture.whenStable();

    const close = button(items()[0], 'toast-close');
    close.focus();
    close.click();
    await fixture.whenStable();
    expect(toasts.toasts()).toHaveLength(0);
    expect(document.activeElement).toBe(outside);
  });

  it('closing the focused toast moves the focus to the next one', async () => {
    const { fixture, toasts, items, button } = render();
    toasts.show('Guest A moved to the trash');
    toasts.show('Guest B moved to the trash');
    await fixture.whenStable();

    const [first, second] = items();
    const close = button(first, 'toast-close');
    close.focus();
    close.click();
    expect(document.activeElement).toBe(second?.querySelector('button'));
  });

  it('runs the action from its button and is marked busy meanwhile', async () => {
    const { fixture, toasts, items, button } = render();
    let finish: () => void = () => undefined;
    const run = vi.fn(() => new Promise<void>(resolve => (finish = resolve)));
    toasts.show('Task A moved to the trash', { label: 'Undo', run });
    await fixture.whenStable();

    const action = button(items()[0], 'toast-action');
    action.click();
    await fixture.whenStable();
    expect(run).toHaveBeenCalledTimes(1);
    expect(action.getAttribute('aria-disabled')).toBe('true');
    expect(action.textContent.trim()).toBe('Working…');

    finish();
    await vi.waitFor(() => expect(toasts.toasts()).toHaveLength(0));
  });

  it('a pointer over the toast holds it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { fixture, toasts, items } = render();
    toasts.show('Guest A moved to the trash');
    fixture.detectChanges();

    items()[0]?.dispatchEvent(new Event('pointerenter'));
    vi.advanceTimersByTime(TOAST_MS * 2);
    expect(toasts.toasts()).toHaveLength(1);

    items()[0]?.dispatchEvent(new Event('pointerleave'));
    vi.advanceTimersByTime(TOAST_MS);
    expect(toasts.toasts()).toHaveLength(0);
  });
});
