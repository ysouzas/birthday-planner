import { DestroyRef, inject, Service, signal } from '@angular/core';

/**
 * How long a message waits before it is read: focus usually moves at the same moment (blur to the next field, a
 * closing row), and VoiceOver reads the newly focused control first instead of cutting it off.
 */
export const ANNOUNCE_DELAY_MS = 500;

/**
 * The app's one polite announcer: the root renders `message` in a single, always-present `role="status"` element, so
 * any screen can have a short text read out (a field error on blur) without a live region of its own.
 */
@Service()
export class Announcer {
  private readonly text = signal('');
  private timer: ReturnType<typeof setTimeout> | undefined;

  /** The text of the shared status region. */
  readonly message = this.text.asReadonly();

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  /** Reads `text` out after `delayMs`. Cleared first, so the same text twice is read twice. */
  announce(text: string, delayMs = ANNOUNCE_DELAY_MS): void {
    this.clear();
    this.timer = setTimeout(() => this.text.set(text), delayMs);
  }

  /** Drops the current message and any one still waiting (the field was fixed, or focus already reads it). */
  clear(): void {
    clearTimeout(this.timer);
    this.text.set('');
  }
}
