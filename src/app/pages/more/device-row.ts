import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';

import { ConfirmRow } from '@components/confirm-row/confirm-row';
import { I18n } from '@core/i18n';
import { relativeTime } from '@core/relative-time';

import { MORE_TEXT } from './more.i18n';

import type { ElementRef } from '@angular/core';
import type { DeviceInfo, Role } from '@shared/auth';

type Pending = 'role' | 'revoke';

/** One approved device: who, role, when it was last seen, and the role change and revoke, each asked first. Dumb. */
@Component({
  selector: 'app-device-row',
  imports: [ConfirmRow],
  templateUrl: './device-row.html',
  host: { class: 'flex flex-col gap-2.5 py-3' },
})
export class DeviceRow {
  readonly device = input.required<DeviceInfo>();
  readonly now = input.required<number>();
  readonly busy = input(false);
  readonly error = input<string | null>(null);
  readonly roleChanged = output<Role>();
  readonly revoked = output();

  private readonly i18n = inject(I18n);
  protected readonly t = this.i18n.for(MORE_TEXT);
  protected readonly confirming = signal<Pending | null>(null);

  /** The role the button switches to. */
  protected readonly otherRole = computed<Role>(() => (this.device().role === 'admin' ? 'user' : 'admin'));
  protected readonly name = computed(() =>
    this.t('deviceName', { name: this.device().name, label: this.device().label })
  );
  /** This device is in use right now; the others by the server's last sighting (written at most hourly). */
  protected readonly seen = computed(() => {
    const device = this.device();
    const at = device.current ? new Date(this.now()).toISOString() : (device.lastSeenAt ?? device.createdAt);
    return this.t('seen', { when: relativeTime(at, this.now(), this.i18n.locale()) });
  });

  protected readonly roleConfirm = computed(() => {
    if (this.otherRole() === 'admin') {
      return this.t('makeAdminConfirm', { name: this.name() });
    }
    return this.device().current ? this.t('makeSelfUserConfirm') : this.t('makeUserConfirm', { name: this.name() });
  });
  protected readonly revokeConfirm = computed(() =>
    this.device().current ? this.t('revokeSelfConfirm') : this.t('revokeConfirm', { name: this.name() })
  );

  private readonly roleButton = viewChild<ElementRef<HTMLButtonElement>>('roleButton');
  private readonly revokeButton = viewChild<ElementRef<HTMLButtonElement>>('revokeButton');

  protected readonly actionClass =
    'flex min-h-11 flex-1 items-center justify-center rounded-lg border px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60';

  protected confirm(): void {
    const pending = this.confirming();
    this.confirming.set(null);
    if (pending === 'role') {
      this.roleChanged.emit(this.otherRole());
    } else if (pending === 'revoke') {
      this.revoked.emit();
    }
  }

  protected cancel(): void {
    const trigger = this.confirming() === 'role' ? this.roleButton() : this.revokeButton();
    this.confirming.set(null);
    trigger?.nativeElement.focus();
  }
}
