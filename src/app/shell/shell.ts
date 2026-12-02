import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { COMMON_TEXT } from '@core/common.i18n';
import { I18n } from '@core/i18n';
import { Identity } from '@core/identity';

import { SHELL_TEXT } from './shell.i18n';

interface NavItem {
  label: keyof typeof COMMON_TEXT;
  /** SVG path data, drawn with currentColor. */
  icon: string;
}

/** Frame of every signed-in screen: the page plus the navigation (tab bar on phones, sidebar on desktop). */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet],
  templateUrl: './shell.html',
})
export class Shell {
  private readonly i18n = inject(I18n);
  private readonly session = inject(Identity);
  protected readonly t = this.i18n.for(COMMON_TEXT);
  protected readonly shell = this.i18n.for(SHELL_TEXT);
  /** Who is signed in, shown discreetly at the foot of the desktop sidebar. */
  protected readonly identity = this.session.identity;

  constructor() {
    // Picks up a role changed by an admin; a revoked device gets a 401 and goes to the access screen.
    void this.session.refresh();
  }

  protected readonly tabClass = 'flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 text-[11px]';

  protected readonly items: readonly NavItem[] = [
    {
      label: 'navGuests',
      icon: 'M9 11.2a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.4M3 20v-1a5 5 0 0 1 10 0v1M16 5a3.2 3.2 0 0 1 0 6M21 20v-1a5 5 0 0 0-4-4.9',
    },
    { label: 'navBudgets', icon: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6' },
    { label: 'navTasks', icon: 'M4 6l2 2 3-3M4 14l2 2 3-3M13 7h7M13 15h7' },
    { label: 'navTables', icon: 'M3 10h18M6 10v9M18 10v9M5 6h14' },
    { label: 'navMore', icon: 'M5 12h.01M12 12h.01M19 12h.01' },
  ];
}
