import { afterRenderEffect, Component, computed, effect, inject, input, output, viewChild } from '@angular/core';

import { Announcer } from '@core/announcer';
import { I18n } from '@core/i18n';
import { ACCESS_REQUEST_MINUTES, formatAccessCode } from '@shared/auth';

import { ACCESS_TEXT } from './access.i18n';

import type { ElementRef } from '@angular/core';
import type { WaitOutcome } from '@core/access-flow';
import type { PendingRequest } from '@core/identity';

type TextKey = keyof typeof ACCESS_TEXT;

const OUTCOME_TEXT: Record<WaitOutcome, { title: TextKey; text: TextKey }> = {
  rejected: { title: 'rejectedTitle', text: 'rejectedText' },
  expired: { title: 'expiredTitle', text: 'expiredText' },
  consumed: { title: 'consumedTitle', text: 'consumedText' },
};

/** The code to show while an admin approves it, or why the request ended. Dumb: the access page drives it. */
@Component({
  selector: 'app-access-wait',
  templateUrl: './access-wait.html',
  host: { class: 'flex flex-1 flex-col gap-4' },
})
export class AccessWait {
  readonly request = input.required<PendingRequest | null>();
  readonly outcome = input.required<WaitOutcome | null>();
  readonly retrying = input(false);
  readonly cancelled = output();
  readonly askedAgain = output();

  protected readonly t = inject(I18n).for(ACCESS_TEXT);
  protected readonly minutes = ACCESS_REQUEST_MINUTES;
  protected readonly code = computed(() => formatAccessCode(this.request()?.code ?? ''));
  /** Read out one character at a time ("A B C D, E F G H"), not as a word. */
  protected readonly spokenCode = computed(() => this.code().split('').join(' ').replace(' - ', ', '));

  /** Title and text of an ended request. */
  protected readonly ended = computed(() => {
    const outcome = this.outcome();
    return outcome ? OUTCOME_TEXT[outcome] : null;
  });

  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  constructor() {
    // The button that led here is gone: focus the title (code or outcome) so screen readers start there.
    afterRenderEffect(() => this.heading()?.nativeElement.focus());
    // The ended view replaces the whole screen: a region that appears with its text is not read reliably, so the
    // reason goes through the shared announcer, after the title the focus reads.
    const announcer = inject(Announcer);
    effect(() => {
      const end = this.ended();
      if (end) {
        announcer.announce(this.t(end.text));
      }
    });
  }
}
