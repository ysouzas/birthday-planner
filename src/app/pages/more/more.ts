import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { ConfirmRow } from '@components/confirm-row/confirm-row';
import { PageHeadingDirective } from '@components/page-heading/page-heading';
import { ACTIVITY_LIMIT, AdminState } from '@core/admin-state';
import { AppUpdate } from '@core/app-update';
import { I18n } from '@core/i18n';
import { Identity } from '@core/identity';
import { relativeTime } from '@core/relative-time';
import { TrashState } from '@core/trash-state';
import { ACCESS_ROUTE } from '@core/token.interceptor';

import { DataTools } from './data-tools';
import { DeviceRow } from './device-row';
import { MORE_TEXT } from './more.i18n';
import { RefreshData } from './refresh-data';
import { RequestCard } from './request-card';

import type { UpdateCheck } from '@core/app-update';
import type { ActivityEntry, Role } from '@shared/auth';

type TextKey = keyof typeof MORE_TEXT;

/** Answers from this status up are refusals (shown in the bad tone). */
const FIRST_ERROR_STATUS = 400;

const UPDATE_TEXT: Record<UpdateCheck, TextKey> = {
  latest: 'update_latest',
  found: 'update_found',
  failed: 'update_failed',
  off: 'update_off',
};

const isTextKey = (key: string): key is TextKey => Object.hasOwn(MORE_TEXT, key);

/**
 * "More" (docs/SPEC.md section 10, docs/ui.md "More › Admin"): for an admin, access requests to approve, data tools,
 * approved devices and the activity log; for everyone, the app progress and this device (check for updates, refresh
 * the data, sign out). Showing the admin parts only to admins is convenience: every admin call is checked by the API.
 */
@Component({
  selector: 'app-more',
  imports: [ConfirmRow, DataTools, DeviceRow, PageHeadingDirective, RefreshData, RequestCard, RouterLink],
  providers: [AdminState],
  templateUrl: './more.html',
  host: { class: 'flex w-full flex-col gap-2.5 lg:max-w-2xl' },
})
export class More {
  private readonly i18n = inject(I18n);
  private readonly identity = inject(Identity);
  private readonly appUpdate = inject(AppUpdate);
  private readonly router = inject(Router);
  protected readonly admin = inject(AdminState);
  protected readonly trash = inject(TrashState);
  protected readonly t = this.i18n.for(MORE_TEXT);

  protected readonly me = this.identity.identity;
  protected readonly isAdmin = this.identity.isAdmin;
  protected readonly activityLimit = ACTIVITY_LIMIT;

  /** Told to screen readers when requests come and go. */
  protected readonly requestsAnnouncement = computed(() => {
    if (!this.admin.requestsLoaded()) {
      return '';
    }
    const n = this.admin.requests().length;
    if (n === 0) {
      return this.t('requestsEmpty');
    }
    return n === 1 ? this.t('requestsOne') : this.t('requestsMany', { n });
  });

  protected readonly activityOpen = signal(false);
  protected readonly checking = signal(false);
  protected readonly updateResult = signal<UpdateCheck | null>(null);
  protected readonly confirmingSignOut = signal(false);

  /** Read by screen readers instead of the bare number in the pill. */
  protected readonly trashCountLabel = computed(() => {
    const n = this.trash.count();
    return n === 1 ? this.t('trashCountOne') : this.t('trashCountMany', { n });
  });

  /** A row of a card list that opens another screen. */
  protected readonly rowClass =
    'flex min-h-11 w-full items-center justify-between gap-3 rounded-lg py-2.5 text-left focus-visible:outline-2 focus-visible:outline-accent';
  protected readonly chevronClass =
    'size-4 flex-none fill-none stroke-current stroke-2 text-muted [stroke-linecap:round] [stroke-linejoin:round]';
  protected readonly sectionTitleClass =
    'font-display text-[0.8125rem] font-bold tracking-[0.06em] text-muted uppercase';
  protected readonly buttonClass =
    'flex min-h-11 w-full items-center justify-center rounded-lg border border-line-strong bg-surface px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60 aria-disabled:opacity-60';

  constructor() {
    // Any device: the count on the Trash row.
    void this.trash.load();
  }

  /** The error of the last action on this request or device, if it failed. */
  protected errorFor(id: string): string | null {
    const error = this.admin.actionError();
    return error?.id === id ? error.message : null;
  }

  protected approve(requestId: string, role: Role): void {
    void this.admin.approve(requestId, role);
  }

  protected reject(requestId: string): void {
    void this.admin.reject(requestId);
  }

  protected changeRole(deviceId: string, role: Role): void {
    void this.admin.changeRole(deviceId, role);
  }

  protected revoke(deviceId: string): void {
    void this.admin.revoke(deviceId);
  }

  protected toggleActivity(): void {
    const open = !this.activityOpen();
    this.activityOpen.set(open);
    if (open) {
      void this.admin.loadActivity();
    }
  }

  protected actionLabel(entry: ActivityEntry): string {
    const key = `action_${entry.action}`;
    return isTextKey(key) ? this.t(key) : `${entry.method} ${entry.path}`;
  }

  protected who(entry: ActivityEntry): string {
    if (!entry.name) {
      return this.t('activityUnknownWho');
    }
    return entry.label ? this.t('deviceName', { name: entry.name, label: entry.label }) : entry.name;
  }

  protected when(at: string): string {
    return relativeTime(at, this.admin.now(), this.i18n.locale());
  }

  protected refused(entry: ActivityEntry): boolean {
    return entry.status >= FIRST_ERROR_STATUS;
  }

  protected updateText(result: UpdateCheck): string {
    return this.t(UPDATE_TEXT[result]);
  }

  protected async checkUpdate(): Promise<void> {
    if (this.checking()) {
      return;
    }
    this.checking.set(true);
    this.updateResult.set(null);
    try {
      this.updateResult.set(await this.appUpdate.check());
    } finally {
      this.checking.set(false);
    }
  }

  /** Forgets the token on this device; to come back it asks for access again. */
  protected signOut(): void {
    this.confirmingSignOut.set(false);
    this.identity.signOut();
    void this.router.navigateByUrl(ACCESS_ROUTE);
  }

  /** Back to the button that asked, so keyboard and screen reader users keep their place. */
  protected cancelSignOut(trigger: HTMLButtonElement): void {
    this.confirmingSignOut.set(false);
    trigger.focus();
  }
}
