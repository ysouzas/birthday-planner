import { DestroyRef, inject, Service, signal } from '@angular/core';

import { Announcer } from './announcer';
import { COMMON_TEXT } from './common.i18n';
import { I18n } from './i18n';

/** How long a toast stays (docs/SPEC.md section 7.5: "Deleted · Undo" for 10 s), counted again after each hold. */
export const TOAST_MS = 10_000;

/** The one button a toast may carry (Undo). */
export interface ToastAction {
  label: string;
  run: () => Promise<void> | void;
}

export interface Toast {
  id: number;
  message: string;
  action: ToastAction | null;
  /** True while the action runs: the button says so and ignores more taps. */
  busy: boolean;
}

/** Why a toast waits: the keyboard focus or the pointer is on it. */
export type ToastHold = 'focus' | 'pointer';

interface Clock {
  timer: ReturnType<typeof setTimeout> | undefined;
  holds: Set<ToastHold>;
}

/**
 * The short notices at the bottom of every signed-in screen (web-platform dialogs-and-overlays "Toast"), shown by the
 * shell's one toast region. A toast never takes the focus: it is read out through the shared `Announcer`, and it
 * goes after `TOAST_MS` unless the focus or the pointer is on it. What it offers (Undo) also exists elsewhere (More ›
 * Trash), so nothing is lost when it goes.
 */
@Service()
export class Toasts {
  private readonly announcer = inject(Announcer);
  private readonly t = inject(I18n).for(COMMON_TEXT);
  private readonly list = signal<readonly Toast[]>([]);
  private readonly clocks = new Map<number, Clock>();
  private nextId = 1;

  /** Oldest first. */
  readonly toasts = this.list.asReadonly();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.clocks.forEach(clock => clearTimeout(clock.timer)));
  }

  /** Shows a notice and reads it out (with "Undo available" when it has an action). Returns its id. */
  show(message: string, action: ToastAction | null = null): number {
    const id = this.nextId++;
    this.list.update(list => [...list, { id, message, action, busy: false }]);
    this.clocks.set(id, { timer: undefined, holds: new Set() });
    this.start(id);
    this.announcer.announce(action ? this.t('toastWithAction', { message, action: action.label }) : message);
    return id;
  }

  dismiss(id: number): void {
    clearTimeout(this.clocks.get(id)?.timer);
    this.clocks.delete(id);
    this.list.update(list => list.filter(toast => toast.id !== id));
  }

  /**
   * Stops (on) or restarts (off) the toast's clock: it never goes while someone is reading or reaching for it, and
   * once let go it gets its whole time again (a toast that vanished the moment the pointer left would be missed).
   */
  hold(id: number, reason: ToastHold, on: boolean): void {
    const clock = this.clocks.get(id);
    if (!clock) {
      return;
    }
    const wasHeld = clock.holds.size > 0;
    if (on) {
      clock.holds.add(reason);
    } else {
      clock.holds.delete(reason);
    }
    if (!wasHeld && on) {
      clearTimeout(clock.timer);
    } else if (wasHeld && clock.holds.size === 0) {
      this.start(id);
    }
  }

  /** Runs the toast's action once, then the toast goes. */
  async act(id: number): Promise<void> {
    const toast = this.list().find(item => item.id === id);
    if (!toast?.action || toast.busy) {
      return;
    }
    // It stays until the action is done, however long the network takes.
    clearTimeout(this.clocks.get(id)?.timer);
    this.list.update(list => list.map(item => (item.id === id ? { ...item, busy: true } : item)));
    try {
      await toast.action.run();
    } finally {
      this.dismiss(id);
    }
  }

  private start(id: number): void {
    const clock = this.clocks.get(id);
    if (!clock) {
      return;
    }
    clearTimeout(clock.timer);
    clock.timer = setTimeout(() => this.dismiss(id), TOAST_MS);
  }
}
