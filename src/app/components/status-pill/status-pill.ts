import { Component, computed, input } from '@angular/core';

/** Status colours (docs/ui.md "Pills"): ok, warn and bad carry meaning; info and neutral do not. */
export type PillTone = 'ok' | 'warn' | 'bad' | 'info' | 'neutral';

const TONE_CLASS: Record<PillTone, string> = {
  ok: 'pill-ok',
  warn: 'pill-warn',
  bad: 'pill-bad',
  info: 'pill-info',
  neutral: 'pill-neutral',
};

/** A status word in a pill ("Confirmado", "Pendente"): the word always says it, the colour only helps. */
@Component({
  selector: 'app-status-pill',
  template: '{{ label() }}',
  host: { '[class]': 'toneClass()' },
})
export class StatusPill {
  readonly label = input.required<string>();
  readonly tone = input<PillTone>('neutral');

  protected readonly toneClass = computed(() => TONE_CLASS[this.tone()]);
}
