import { NgTemplateOutlet } from '@angular/common';
import { Component, inject, viewChild } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { SyncBar } from '@components/sync-bar/sync-bar';
import { ToastRegion } from '@components/toast-region/toast-region';
import { COMMON_TEXT } from '@core/common.i18n';
import { I18n } from '@core/i18n';
import { Identity } from '@core/identity';
import { Sync } from '@core/sync';

import { SHELL_TEXT } from './shell.i18n';

import type { ElementRef } from '@angular/core';

type NavLabel = keyof typeof COMMON_TEXT;

interface NavItem {
  label: NavLabel;
  /** The desktop sidebar's name for it on an admin device ("Admin" instead of "More"). */
  adminLabel?: NavLabel;
  /** SVG path data, drawn with currentColor. */
  icon: string;
  /** Route of the screen; an item without one is shown but is not a link. */
  path?: string;
}

/** Frame of every signed-in screen: the page plus the navigation (tab bar on phones, sidebar on desktop). */
@Component({
  selector: 'app-shell',
  imports: [NgTemplateOutlet, RouterLink, RouterLinkActive, RouterOutlet, SyncBar, ToastRegion],
  templateUrl: './shell.html',
})
export class Shell {
  private readonly i18n = inject(I18n);
  private readonly session = inject(Identity);
  protected readonly t = this.i18n.for(COMMON_TEXT);
  protected readonly shell = this.i18n.for(SHELL_TEXT);
  /** Who is signed in, shown discreetly at the foot of the desktop sidebar. */
  protected readonly identity = this.session.identity;
  private readonly content = viewChild.required<ElementRef<HTMLElement>>('content');

  constructor() {
    // Picks up a role changed by an admin; a revoked device gets a 401 and goes to the access screen.
    void this.session.refresh();
    // The shell renders only for a signed-in device: keep its offline copy in step with the server.
    void inject(Sync).start();
  }

  protected readonly focusClass =
    'focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent';
  protected readonly tabClass = `flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg text-[0.6875rem] ${this.focusClass}`;
  protected readonly sideClass = `flex min-h-11 items-center rounded-lg px-3 py-2.5 text-sm ${this.focusClass}`;

  protected readonly items: readonly NavItem[] = [
    {
      label: 'navGuests',
      path: '/guests',
      icon: 'M9 11.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4M3 20v-1a5 5 0 0 1 10 0v1M16 5a3.2 3.2 0 0 1 0 6M21 20v-1a5 5 0 0 0-4-4.9',
    },
    { label: 'navBudgets', path: '/budgets', icon: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6' },
    { label: 'navTasks', path: '/tasks', icon: 'M4 6l2 2 3-3M4 14l2 2 3-3M13 7h7M13 15h7' },
    { label: 'navTables', path: '/tables', icon: 'M3 10h18M6 10v9M18 10v9M5 6h14' },
    { label: 'navMore', adminLabel: 'navAdmin', path: '/more', icon: 'M5 12h.01M12 12h.01M19 12h.01' },
  ];

  /**
   * The skip link moves the focus itself (`main` is `tabindex="-1"`): the browser's own jump to `#content` would
   * also put a fragment in the routed URL, and Safari does not always move the Tab start point to a target that cannot
   * take focus.
   */
  protected skipToContent(event: Event): void {
    event.preventDefault();
    this.content().nativeElement.focus();
  }

  protected sideLabel(item: NavItem): NavLabel {
    return this.session.isAdmin() && item.adminLabel ? item.adminLabel : item.label;
  }
}
