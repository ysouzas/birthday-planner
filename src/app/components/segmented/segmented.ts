import { Component, input, output } from '@angular/core';

/** One choice of a segmented control: the value it stands for and its visible label. */
export interface SegmentOption<V extends string> {
  value: V;
  label: string;
}

const NEXT_KEYS: ReadonlySet<string> = new Set(['ArrowRight', 'ArrowDown']);
const PREVIOUS_KEYS: ReadonlySet<string> = new Set(['ArrowLeft', 'ArrowUp']);

/**
 * A segmented control (docs/ui.md "Segmented control": Merge / Replace, Assigned seats / Free seating): a
 * `radiogroup` with one `radio` per option. Only the chosen option is in the tab order; the arrow keys move and
 * choose, as in a native radio group. The page decides what a choice does.
 */
@Component({
  selector: 'app-segmented',
  templateUrl: './segmented.html',
  host: { class: 'block' },
})
export class Segmented<V extends string> {
  readonly options = input.required<readonly SegmentOption<V>[]>();
  readonly value = input.required<V>();
  /** Id of the visible text that names the group. */
  readonly labelledBy = input.required<string>();
  readonly disabled = input(false);
  readonly changed = output<V>();

  protected readonly baseClass =
    'flex min-h-11 items-center justify-center rounded-lg px-2 text-center text-[0.8125rem] leading-tight focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:opacity-60';
  // Forced colours drop the background, shadow and ring: the outline keeps the choice visible there.
  protected readonly onClass =
    'bg-surface font-semibold text-ink shadow-sm ring-1 ring-line-strong forced-colors:outline-2 forced-colors:-outline-offset-2';
  protected readonly offClass = 'font-medium text-muted';

  protected choose(value: V): void {
    if (value !== this.value()) {
      this.changed.emit(value);
    }
  }

  /** Arrow keys choose the next or previous option and move the focus with it. */
  protected move(event: KeyboardEvent, index: number): void {
    const step = NEXT_KEYS.has(event.key) ? 1 : PREVIOUS_KEYS.has(event.key) ? -1 : 0;
    if (step === 0) {
      return;
    }
    event.preventDefault();
    const options = this.options();
    const next = (index + step + options.length) % options.length;
    const group = (event.currentTarget as HTMLElement | null)?.parentElement;
    group?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
    this.choose(options[next].value);
  }
}
