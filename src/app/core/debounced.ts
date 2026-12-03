import { computed, effect, signal, untracked } from '@angular/core';

import type { Signal } from '@angular/core';

/** Quiet time before a live region takes a value that changes per keystroke (or while a stepper is held). */
export const LIVE_REGION_DEBOUNCE_MS = 500;

/**
 * `source`, taken only once it has stayed the same for `delayMs`. For live regions fed by typing: VoiceOver reads
 * "46 adults" once instead of "4 adults, 46 adults", and a search count does not talk over the key echo. The first
 * value is taken at once (a region's first text is not announced anyway). Call it in an injection context.
 */
export function debounced<T>(source: () => T, delayMs = LIVE_REGION_DEBOUNCE_MS): Signal<T> {
  const settled = signal<{ readonly value: T } | null>(null);
  effect(onCleanup => {
    const value = source();
    if (untracked(settled) === null) {
      settled.set({ value });
      return;
    }
    const timer = setTimeout(() => settled.set({ value }), delayMs);
    onCleanup(() => clearTimeout(timer));
  });
  // Before the first run, the value as it is now, read lazily: a required input is set by then.
  return computed(() => {
    const current = settled();
    return current === null ? untracked(source) : current.value;
  });
}
