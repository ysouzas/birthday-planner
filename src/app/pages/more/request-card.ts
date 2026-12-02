import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';

import { ConfirmRow } from '@components/confirm-row/confirm-row';
import { I18n } from '@core/i18n';
import { relativeTime } from '@core/relative-time';
import { formatAccessCode } from '@shared/auth';

import { MORE_TEXT } from './more.i18n';

import type { ElementRef } from '@angular/core';
import type { AccessRequestInfo, Role } from '@shared/auth';

/**
 * One waiting access request: who, which device, how long ago, and the code to compare with the person's screen.
 * Approving as admin asks first. Dumb: the page runs the calls.
 */
@Component({
  selector: 'app-request-card',
  imports: [ConfirmRow],
  templateUrl: './request-card.html',
  host: { class: 'flex flex-col gap-2.5 py-3' },
})
export class RequestCard {
  readonly request = input.required<AccessRequestInfo>();
  /** When the list was fetched, for "2 minutes ago". */
  readonly now = input.required<number>();
  /** An admin action is running (on this card or another): the buttons wait. */
  readonly busy = input(false);
  readonly error = input<string | null>(null);
  readonly approved = output<Role>();
  readonly rejected = output();

  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.for(MORE_TEXT);
  protected readonly code = computed(() => formatAccessCode(this.request().code));
  /** Read out one character at a time, not as a word. */
  protected readonly spokenCode = computed(() => this.code().split('').join(' ').replace(' - ', ', '));
  protected readonly ago = computed(() => relativeTime(this.request().createdAt, this.now(), this.i18n.locale()));
  protected readonly confirmingAdmin = signal(false);

  private readonly adminButton = viewChild<ElementRef<HTMLButtonElement>>('adminButton');

  protected readonly actionClass =
    'flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60';

  protected confirmAdmin(): void {
    this.confirmingAdmin.set(false);
    this.approved.emit('admin');
  }

  protected cancelAdmin(): void {
    this.confirmingAdmin.set(false);
    this.adminButton()?.nativeElement.focus();
  }
}
