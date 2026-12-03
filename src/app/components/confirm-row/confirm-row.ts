import { afterNextRender, Component, ElementRef, inject, input, output } from '@angular/core';

import { COMMON_TEXT } from '@core/common.i18n';
import { I18n } from '@core/i18n';

/** Colour of the confirm button: `bad` for what removes or disconnects, `ok` for what grants. */
export type ConfirmTone = 'ok' | 'bad';

let nextId = 0;

/**
 * An inline "are you sure?" under the action that asked for it: the consequence in one sentence, the action again and
 * Cancel. It takes focus when it opens, so a screen reader reads the consequence first; Escape cancels. The page puts
 * the focus back on the button that opened it. While busy the buttons stay focusable (`aria-disabled`) and ignore
 * taps: disabling the focused one would drop the focus to the top of the page.
 */
@Component({
  selector: 'app-confirm-row',
  templateUrl: './confirm-row.html',
  host: {
    role: 'group',
    tabindex: '-1',
    class:
      'flex flex-col gap-2.5 rounded-[10px] bg-canvas px-3 py-3 outline-none focus-visible:outline-2 focus-visible:outline-accent',
    '[attr.aria-labelledby]': 'messageId',
    '(keydown.escape)': 'cancel()',
  },
})
export class ConfirmRow {
  readonly message = input.required<string>();
  readonly confirmLabel = input.required<string>();
  readonly tone = input<ConfirmTone>('bad');
  readonly busy = input(false);
  readonly confirmed = output();
  readonly cancelled = output();

  protected readonly common = inject(I18n).for(COMMON_TEXT);
  protected readonly messageId = `confirm-row-${++nextId}`;
  protected readonly buttonClass =
    'flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-disabled:opacity-60';

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef);
    afterNextRender(() => host.nativeElement.focus());
  }

  protected confirm(): void {
    if (!this.busy()) {
      this.confirmed.emit();
    }
  }

  protected cancel(): void {
    if (!this.busy()) {
      this.cancelled.emit();
    }
  }
}
