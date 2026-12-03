import { Component, ElementRef, inject } from '@angular/core';

import { COMMON_TEXT } from '@core/common.i18n';
import { I18n } from '@core/i18n';
import { Toasts } from '@core/toasts';

/**
 * The shell's one toast region (web-platform dialogs-and-overlays "Toast"): always in the page, above the phone tab
 * bar and bottom-right on desktop. Toasts never take the focus; when the one holding it goes, the focus moves to the
 * next toast, else back to where it was before it came in, so it never falls to the top of the page.
 */
@Component({
  selector: 'app-toast-region',
  templateUrl: './toast-region.html',
})
export class ToastRegion {
  protected readonly toasts = inject(Toasts);
  protected readonly t = inject(I18n).for(COMMON_TEXT);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** What had the focus before it came into the region. */
  private returnTo: HTMLElement | null = null;

  protected readonly buttonClass =
    'flex min-h-11 items-center justify-center rounded-lg text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-disabled:opacity-60';

  protected focusIn(id: number, event: FocusEvent): void {
    const from = event.relatedTarget;
    if (from instanceof HTMLElement && !this.host.contains(from)) {
      this.returnTo = from;
    }
    this.toasts.hold(id, 'focus', true);
  }

  protected focusOut(id: number): void {
    this.toasts.hold(id, 'focus', false);
  }

  protected close(id: number, item: HTMLElement): void {
    const focused = item.contains(document.activeElement);
    this.toasts.dismiss(id);
    if (focused) {
      this.refocus(item);
    }
  }

  protected async act(id: number, item: HTMLElement): Promise<void> {
    const focused = item.contains(document.activeElement);
    await this.toasts.act(id);
    // The button is gone (or going): move the focus only if it was there and nothing else took it meanwhile.
    if (focused && (item.contains(document.activeElement) || document.activeElement === document.body)) {
      this.refocus(item);
    }
  }

  private refocus(leaving: HTMLElement): void {
    const next = [...this.host.querySelectorAll<HTMLElement>('[data-toast]')].find(item => item !== leaving);
    const target = next?.querySelector<HTMLElement>('button') ?? this.returnTo;
    if (target?.isConnected) {
      target.focus();
      return;
    }
    document.getElementById('content')?.focus();
  }
}
