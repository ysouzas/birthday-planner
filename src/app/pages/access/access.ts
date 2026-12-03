import { afterNextRender, Component, computed, inject, Injector, signal } from '@angular/core';
import { form, FormField, maxLength, submit, validate } from '@angular/forms/signals';

import { PageHeadingDirective } from '@components/page-heading/page-heading';
import { AccessFlow } from '@core/access-flow';
import { Announcer } from '@core/announcer';
import { describeApiError } from '@core/api-error.i18n';
import { COMMON_TEXT } from '@core/common.i18n';
import { deviceLabel } from '@core/device-label';
import { I18n } from '@core/i18n';
import { InstallHint } from '@core/install-hint';
import { cleanName, MAX_DEVICE_LABEL, MAX_PERSON_NAME } from '@shared/auth';

import { AccessWait } from './access-wait';
import { ACCESS_TEXT } from './access.i18n';

import type { ApiErrorCode } from '@shared/errors';

type FieldName = 'name' | 'deviceLabel' | 'adminKey';

/** API codes that belong to one field: shown under it instead of above the button. */
const FIELD_OF_CODE: Partial<Record<ApiErrorCode, FieldName>> = {
  'name-required': 'name',
  'device-label-required': 'deviceLabel',
  'invalid-admin-key': 'adminKey',
};

const REQUIRED_TEXT: Record<FieldName, keyof typeof ACCESS_TEXT> = {
  name: 'nameRequired',
  deviceLabel: 'deviceRequired',
  adminKey: 'adminKeyRequired',
};

const LABEL_TEXT: Record<FieldName, keyof typeof ACCESS_TEXT> = {
  name: 'nameLabel',
  deviceLabel: 'deviceLabel',
  adminKey: 'adminKeyLabel',
};

const blank = (value: string): boolean => cleanName(value) === '';

/**
 * Access screen of a device without a token (docs/SPEC.md sections 6 and 10): ask for access and show the code
 * while an admin approves it, or, while there is no admin yet, sign in as the first admin with the admin key.
 */
@Component({
  selector: 'app-access',
  imports: [AccessWait, FormField, PageHeadingDirective],
  providers: [AccessFlow],
  templateUrl: './access.html',
})
export class Access {
  protected readonly flow = inject(AccessFlow);
  private readonly i18n = inject(I18n);
  private readonly announcer = inject(Announcer);
  private readonly injector = inject(Injector);
  protected readonly t = this.i18n.for(ACCESS_TEXT);
  protected readonly common = this.i18n.for(COMMON_TEXT);

  /** "I am the administrator": the form also asks for the admin key and signs in at once. */
  protected readonly adminMode = signal(false);
  protected readonly busy = signal(false);
  /** The last API failure, translated, and the field it belongs to (none: shown above the button). */
  protected readonly failure = signal<{ field?: FieldName; message: string } | null>(null);
  /** iPhone in Safari, not installed: install first, since the Home Screen app has its own storage. */
  protected readonly installHint = inject(InstallHint);
  protected readonly maxName = MAX_PERSON_NAME;
  protected readonly maxLabel = MAX_DEVICE_LABEL;

  /** The admin key lives only here, in memory, until the call is sent; it is never stored or logged. */
  private readonly model = signal({
    name: this.flow.pending()?.name ?? '',
    deviceLabel: this.flow.pending()?.deviceLabel ?? deviceLabel(),
    adminKey: '',
  });

  protected readonly accessForm = form(this.model, path => {
    validate(path.name, ({ value }) => (blank(value()) ? { kind: 'blank' } : undefined));
    maxLength(path.name, MAX_PERSON_NAME);
    validate(path.deviceLabel, ({ value }) => (blank(value()) ? { kind: 'blank' } : undefined));
    maxLength(path.deviceLabel, MAX_DEVICE_LABEL);
    validate(path.adminKey, ({ value }) => (this.adminMode() && value().trim() === '' ? { kind: 'blank' } : undefined));
  });

  /** Waiting on a code, or showing why the last request ended. */
  protected readonly waiting = computed(() => this.flow.pending() !== null || this.flow.outcome() !== null);

  constructor() {
    void this.flow.loadBootstrap();
  }

  /** The message under a field: the API's answer for it, else its own check after a submit attempt. */
  protected fieldError(field: FieldName): string | null {
    const failure = this.failure();
    if (failure?.field === field) {
      return failure.message;
    }
    const state = this.accessForm[field]();
    if (state.touched() && state.invalid()) {
      const error = state.errors()[0];
      if (error?.kind === 'maxLength') {
        return this.t('tooLong', { max: field === 'name' ? MAX_PERSON_NAME : MAX_DEVICE_LABEL });
      }
      return this.t(REQUIRED_TEXT[field]);
    }
    return null;
  }

  /** On leaving a field: its error is read out a moment later, after the label of the field focus moved to. */
  protected announceError(field: FieldName): void {
    // The form marks the field touched on blur too; doing it here first does not depend on the listener order.
    this.accessForm[field]().markAsTouched();
    const message = this.fieldError(field);
    if (message === null) {
      this.announcer.clear();
      return;
    }
    this.announcer.announce(this.common('fieldError', { field: this.t(LABEL_TEXT[field]), message }));
  }

  /** The API failure that belongs to no field. */
  protected readonly formError = computed(() => {
    const failure = this.failure();
    return failure && !failure.field ? failure.message : null;
  });

  protected setAdminMode(on: boolean): void {
    this.adminMode.set(on);
    this.failure.set(null);
    this.model.update(value => ({ ...value, adminKey: '' }));
  }

  protected send(event: Event): void {
    event.preventDefault();
    if (this.busy()) {
      return;
    }
    this.failure.set(null);
    void submit(this.accessForm, { action: () => this.sendValid(), onInvalid: () => this.focusFirstInvalid() });
  }

  /**
   * `novalidate`: the browser moves nothing, so focus goes to the first invalid field once its error is rendered and
   * linked; VoiceOver then reads the label, "invalid data" and the error, and the keyboard opens on it.
   */
  private focusFirstInvalid(): void {
    afterNextRender(
      () => {
        this.accessForm().errorSummary()[0]?.fieldTree().focusBoundControl();
        // Focus reads the error: a blur announcement of the same error would repeat it.
        this.announcer.clear();
      },
      { injector: this.injector }
    );
  }

  private async sendValid(): Promise<void> {
    const { name, deviceLabel: label, adminKey } = this.model();
    this.busy.set(true);
    try {
      if (this.adminMode()) {
        await this.flow.bootstrap({
          name: cleanName(name),
          deviceLabel: cleanName(label),
          adminKey: adminKey.trim(),
        });
      } else {
        await this.flow.request(cleanName(name), cleanName(label));
      }
    } catch (e) {
      const { code, message } = describeApiError(e, this.i18n.lang());
      const field = code === 'network' || code === 'unknown' ? undefined : FIELD_OF_CODE[code];
      this.failure.set({ field, message });
      if (code === 'bootstrap-closed') {
        this.adminMode.set(false);
      }
    } finally {
      this.busy.set(false);
      this.model.update(value => ({ ...value, adminKey: '' }));
    }
  }
}
