import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, DOCUMENT, effect, inject, Service, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';

import { readApiErrorBody } from '@shared/errors';

import { ApiClient } from './api-client';
import { describeApiError } from './api-error.i18n';
import { I18n } from './i18n';
import { Identity } from './identity';
import { ACCESS_ROUTE } from './token.interceptor';

import type { ApiFailure } from './api-error.i18n';
import type { AccessRequestInfo, ActivityEntry, DeviceInfo, Role } from '@shared/auth';
import type { ApiErrorCode } from '@shared/errors';

/** How often the waiting access requests are fetched while the screen is visible. */
export const REQUESTS_POLL_MS = 5_000;
/** Lines of the activity log the screen shows. */
export const ACTIVITY_LIMIT = 50;

/** A failed admin action, tied to the request or device it was about. */
export interface ActionFailure extends ApiFailure {
  id: string;
}

/** Answers that mean the request is gone (expired, or handled on another admin device): fetch the list again. */
const REQUEST_GONE: ReadonlySet<ApiErrorCode> = new Set(['request-not-found', 'request-not-pending']);

const codeOf = (error: unknown): ApiErrorCode | undefined =>
  error instanceof HttpErrorResponse ? readApiErrorBody(error.error)?.code : undefined;

/**
 * What the admin part of "More" shows (docs/SPEC.md sections 6 and 10): waiting access requests, approved devices
 * and the activity log, with their loading and error states, and the admin actions on them. Online only: there is
 * no offline copy of admin data.
 *
 * Works only while this device is an admin, and the API checks that on every call anyway. Requests are fetched every
 * 5 s while the tab is visible, at once when it comes back. Provided by the page, so polling stops when it closes.
 */
@Service({ autoProvided: false })
export class AdminState {
  private readonly api = inject(ApiClient);
  private readonly identity = inject(Identity);
  private readonly i18n = inject(I18n);
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);

  private readonly requestsState = signal<readonly AccessRequestInfo[]>([]);
  private readonly requestsLoadedState = signal(false);
  private readonly requestsFailure = signal<unknown>(null);
  readonly requests = this.requestsState.asReadonly();
  /** False until the first answer (or failure): the screen shows "loading" instead of "no requests". */
  readonly requestsLoaded = this.requestsLoadedState.asReadonly();
  readonly requestsError = computed(() => this.describe(this.requestsFailure()));

  private readonly devicesState = signal<readonly DeviceInfo[]>([]);
  private readonly devicesLoadedState = signal(false);
  private readonly devicesFailure = signal<unknown>(null);
  readonly devices = this.devicesState.asReadonly();
  readonly devicesLoaded = this.devicesLoadedState.asReadonly();
  readonly devicesError = computed(() => this.describe(this.devicesFailure()));

  private readonly activityState = signal<readonly ActivityEntry[]>([]);
  private readonly activityLoadingState = signal(false);
  private readonly activityLoadedState = signal(false);
  private readonly activityFailure = signal<unknown>(null);
  readonly activity = this.activityState.asReadonly();
  readonly activityLoading = this.activityLoadingState.asReadonly();
  readonly activityLoaded = this.activityLoadedState.asReadonly();
  readonly activityError = computed(() => this.describe(this.activityFailure()));

  private readonly busyState = signal<string | null>(null);
  /** The request or device an action is running on; one action at a time. */
  readonly busy = this.busyState.asReadonly();
  private readonly actionFailure = signal<{ id: string; error: unknown } | null>(null);
  /** The last failed action, translated in the current language. */
  readonly actionError = computed<ActionFailure | null>(() => {
    const failure = this.actionFailure();
    return failure ? { id: failure.id, ...describeApiError(failure.error, this.i18n.lang()) } : null;
  });

  private readonly nowState = signal(Date.now());
  /** When the lists were last fetched: relative times ("2 minutes ago") are measured from here. */
  readonly now = this.nowState.asReadonly();

  private timer: ReturnType<typeof setTimeout> | undefined;
  private inFlight = false;
  private active = false;

  constructor() {
    const onVisibility = (): void => (this.hidden() ? this.stop() : this.resume());
    const listening = new AbortController();
    this.doc.addEventListener('visibilitychange', onVisibility, { signal: listening.signal });
    inject(DestroyRef).onDestroy(() => {
      this.active = false;
      this.stop();
      listening.abort();
    });
    // Follows the role: an admin demoted meanwhile (here or on another device) stops calling admin routes.
    effect(() => {
      const admin = this.identity.isAdmin();
      untracked(() => (admin ? this.start() : this.end()));
    });
  }

  /** Fetches the waiting requests now; the next fetch follows 5 s after the answer. */
  async refreshRequests(): Promise<void> {
    if (this.inFlight || !this.active) {
      return;
    }
    this.stop();
    this.inFlight = true;
    try {
      this.requestsState.set(await this.api.accessRequests());
      this.requestsFailure.set(null);
    } catch (e) {
      this.failed(this.requestsFailure, e);
    } finally {
      this.inFlight = false;
      this.requestsLoadedState.set(true);
      this.nowState.set(Date.now());
      this.schedule(REQUESTS_POLL_MS);
    }
  }

  async loadDevices(): Promise<void> {
    try {
      this.devicesState.set(await this.api.devices());
      this.devicesFailure.set(null);
    } catch (e) {
      this.failed(this.devicesFailure, e);
    } finally {
      this.devicesLoadedState.set(true);
      this.nowState.set(Date.now());
    }
  }

  /** The newest 50 lines of the activity log, fetched each time the person opens it. */
  async loadActivity(): Promise<void> {
    if (this.activityLoadingState()) {
      return;
    }
    this.activityLoadingState.set(true);
    try {
      this.activityState.set(await this.api.activity(ACTIVITY_LIMIT));
      this.activityFailure.set(null);
    } catch (e) {
      this.failed(this.activityFailure, e);
    } finally {
      this.activityLoadingState.set(false);
      this.activityLoadedState.set(true);
      this.nowState.set(Date.now());
    }
  }

  /** Approves a request; the new device gets its token on its next status poll. True when it worked. */
  async approve(requestId: string, role: Role): Promise<boolean> {
    return this.decide(requestId, () => this.api.approveAccessRequest(requestId, role));
  }

  async reject(requestId: string): Promise<boolean> {
    return this.decide(requestId, () => this.api.rejectAccessRequest(requestId));
  }

  /** Makes a device admin or user. This device demoted: the identity follows and the admin parts close. */
  async changeRole(deviceId: string, role: Role): Promise<boolean> {
    return this.act(deviceId, async () => {
      const changed = await this.api.changeDeviceRole(deviceId, role);
      this.devicesState.update(list => list.map(device => (device.deviceId === deviceId ? changed : device)));
      if (changed.current) {
        this.identity.update(changed);
      }
    });
  }

  /** Disconnects a device. Revoking this one signs it out here too and opens the access screen. */
  async revoke(deviceId: string): Promise<boolean> {
    const current = this.devicesState().find(device => device.deviceId === deviceId)?.current === true;
    return this.act(deviceId, async () => {
      await this.api.revokeDevice(deviceId);
      this.devicesState.update(list => list.filter(device => device.deviceId !== deviceId));
      if (current) {
        this.identity.signOut();
        void this.router.navigateByUrl(ACCESS_ROUTE);
      }
    });
  }

  /** Clears the last action error (the person moved on to another action or cancelled). */
  clearActionError(): void {
    this.actionFailure.set(null);
  }

  private async decide(requestId: string, call: () => Promise<void>): Promise<boolean> {
    const done = await this.act(requestId, async () => {
      await call();
      this.requestsState.update(list => list.filter(request => request.requestId !== requestId));
    });
    const code = codeOf(this.actionFailure()?.error);
    if (!done && code && REQUEST_GONE.has(code)) {
      void this.refreshRequests();
    }
    return done;
  }

  private async act(id: string, run: () => Promise<void>): Promise<boolean> {
    if (this.busyState() !== null) {
      return false;
    }
    this.busyState.set(id);
    this.actionFailure.set(null);
    try {
      await run();
      return true;
    } catch (e) {
      this.actionFailure.set({ id, error: e });
      this.noticeDemotion(e);
      return false;
    } finally {
      this.busyState.set(null);
    }
  }

  private start(): void {
    if (this.active) {
      return;
    }
    this.active = true;
    void this.loadDevices();
    this.schedule(0);
  }

  private end(): void {
    this.active = false;
    this.stop();
  }

  /** The person is looking again: fetch at once. */
  private resume(): void {
    if (this.active) {
      this.schedule(0);
      void this.loadDevices();
    }
  }

  private hidden(): boolean {
    return this.doc.visibilityState === 'hidden';
  }

  private schedule(ms: number): void {
    this.stop();
    if (!this.active || this.hidden()) {
      return;
    }
    this.timer = setTimeout(() => void this.refreshRequests(), ms);
  }

  private stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private failed(target: { set(value: unknown): void }, error: unknown): void {
    target.set(error);
    this.noticeDemotion(error);
  }

  /** `admin-only`: another admin made this device a user. Ask the server who we are, so the screen follows. */
  private noticeDemotion(error: unknown): void {
    if (codeOf(error) === 'admin-only') {
      void this.identity.refresh();
    }
  }

  private describe(error: unknown): ApiFailure | null {
    return error === null ? null : describeApiError(error, this.i18n.lang());
  }
}
