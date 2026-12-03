import { Component, computed, input, output } from '@angular/core';

/** Colour of the number: a status (ok / warn / bad) or plain ink. */
export type KpiTone = 'ok' | 'warn' | 'bad' | 'plain';

const VALUE_CLASS: Record<KpiTone, string> = {
  ok: 'text-ok',
  warn: 'text-warn',
  bad: 'text-bad',
  plain: 'text-ink',
};

/**
 * A stat tile: a label and a big number. It is a filter button (`aria-pressed`): pressing it asks the page to show
 * only what the number counts.
 */
@Component({
  selector: 'app-kpi-tile',
  templateUrl: './kpi-tile.html',
  host: { class: 'contents' },
})
export class KpiTile {
  readonly label = input.required<string>();
  readonly value = input.required<number | string>();
  readonly tone = input<KpiTone>('plain');
  readonly pressed = input(false);
  readonly selected = output();

  protected readonly valueClass = computed(
    () => `font-display block text-2xl leading-tight font-bold lg:text-[1.625rem] ${VALUE_CLASS[this.tone()]}`
  );
  protected readonly baseClass =
    'flex min-h-11 flex-col items-start rounded-[10px] border bg-surface px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent lg:px-3.5';
}
