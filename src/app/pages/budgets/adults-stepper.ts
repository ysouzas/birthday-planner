import { Component, inject, input, model } from '@angular/core';

import { debounced } from '@core/debounced';
import { I18n } from '@core/i18n';
import { MAX_PEOPLE } from '@shared/budgets';

import { BUDGETS_TEXT } from './budgets.i18n';

let nextId = 0;

/**
 * Adults for the simulator: − and + around a numeric field (44 px each), the value announced politely once it
 * settles (typing "46" reads "46 adults", not "4 adults" first). It only changes the bound signal: nothing is saved.
 */
@Component({
  selector: 'app-adults-stepper',
  templateUrl: './adults-stepper.html',
  host: { class: 'flex flex-wrap items-center gap-x-3 gap-y-2' },
})
export class AdultsStepper {
  /** The simulated number of adults. */
  readonly value = model.required<number>();
  /** The current list's adults, to go back to. */
  readonly current = input.required<number>();

  protected readonly t = inject(I18n).for(BUDGETS_TEXT);
  protected readonly inputId = `adults-stepper-${++nextId}`;
  protected readonly max = MAX_PEOPLE;
  protected readonly announced = debounced(() => this.t('adultsValue', { n: this.value() }));
  protected readonly stepClass =
    'flex size-11 items-center justify-center rounded-lg border border-line-strong bg-surface text-xl font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40';

  protected step(delta: number): void {
    this.value.set(this.clamp(this.value() + delta));
  }

  /** Typing keeps only digits; an empty field means 0 (left empty while typing). */
  protected typed(event: Event): void {
    const field = event.target as HTMLInputElement;
    const digits = field.value.replace(/\D/g, '');
    const n = this.clamp(digits === '' ? 0 : Number(digits));
    this.value.set(n);
    field.value = digits === '' ? '' : String(n);
  }

  protected reset(): void {
    this.value.set(this.current());
  }

  private clamp(n: number): number {
    return Math.min(this.max, Math.max(0, n));
  }
}
