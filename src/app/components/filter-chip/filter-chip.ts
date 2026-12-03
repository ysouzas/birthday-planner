import { Component, input, output } from '@angular/core';

/**
 * A toggle chip for a filter ("All", "Adults", "Level 1"): a real button with `aria-pressed`, at least 44 px tall.
 * The page decides what a press does.
 */
@Component({
  selector: 'app-filter-chip',
  templateUrl: './filter-chip.html',
  host: { class: 'contents' },
})
export class FilterChip {
  readonly label = input.required<string>();
  readonly pressed = input(false);
  readonly toggled = output();

  protected readonly baseClass =
    'inline-flex min-h-11 items-center rounded-full border px-3.5 text-[0.8125rem] font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
  // Forced colours paint both borders alike and drop the fill: the outline keeps the pressed chip visible there.
  protected readonly onClass = 'border-ink bg-ink text-canvas forced-colors:outline-2 forced-colors:-outline-offset-2';
  protected readonly offClass = 'border-line-strong bg-surface text-neutral-pill';
}
