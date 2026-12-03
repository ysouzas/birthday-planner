import { afterNextRender } from '@angular/core';

import type { Injector } from '@angular/core';

/**
 * Where the focus goes when `id` leaves an ordered list (web-platform accessibility "Focus after delete"): the next
 * item, else the previous one, else null (the list is empty: the caller focuses its heading).
 */
export function neighbourOf<T>(ids: readonly T[], id: T): T | null {
  const index = ids.indexOf(id);
  if (index < 0) {
    return null;
  }
  return ids[index + 1] ?? ids[index - 1] ?? null;
}

/** The element under `root` whose `data-<name>` is `value` (ids are UUIDs: compared as text, not put in a selector). */
export function byData(root: HTMLElement, name: string, value: string): HTMLElement | null {
  const key = name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());
  return [...root.querySelectorAll<HTMLElement>(`[data-${name}]`)].find(el => el.dataset[key] === value) ?? null;
}

/**
 * Focuses what `find` returns once the screen has rendered the change (the row asked for exists by then), else what
 * `fallback` returns, so the focus never falls to the top of the page when the focused button goes.
 */
export function focusAfterRender(
  injector: Injector,
  find: () => HTMLElement | null | undefined,
  fallback: () => HTMLElement | null | undefined
): void {
  afterNextRender(() => (find() ?? fallback())?.focus(), { injector });
}
