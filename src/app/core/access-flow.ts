import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, DOCUMENT, inject, Service, signal } from '@angular/core';
import { Router } from '@angular/router';

import { readApiErrorBody } from '@shared/errors';

import { ApiClient } from './api-client';
import { Identity } from './identity';
import { newRequestSecret, sha256Hex } from './request-secret';

import type { AccessGranted, BootstrapInput } from '@shared/auth';

/** How a wait ended without access. `consumed`: the token was already delivered (to another tab or device). */
export type WaitOutcome = 'rejected' | 'expired' | 'consumed';

/** First status poll interval, and the one used again whenever the person comes back to the screen. */
export const POLL_MIN_MS = 3_000;
/** Slowest status poll interval. */
export const POLL_MAX_MS = 15_000;
/** Polls at one interval before it doubles: 3 s for the first 30 s, then 6 s, 12 s, 15 s. */
export const POLLS_PER_STEP = 10;

/** Statuses that mean "keep the request and try again later": offline, too many calls, server trouble. */
const isTransient = (e: unknown): boolean =>
  !(e instanceof HttpErrorResponse) || e.status === 0 || e.status === 429 || e.status >= 500;

/**
 * Access flow of a device without a token (docs/SPEC.md section 6): ask for access, wait for an admin to approve the
 * code, or become the first admin with the admin key. Provided by the access page, so polling stops when it closes.
 *
 * Waiting polls `requests/status` (3 s, backing off to 15 s; doubled after a failed call), pauses while the tab is
 * hidden and polls at once when the person comes back. The pending request lives in `Identity`, so a reload keeps
 * waiting on the same code.
 */
@Service({ autoProvided: false })
export class AccessFlow {
  private readonly api = inject(ApiClient);
  private readonly identity = inject(Identity);
  private readonly router = inject(Router);
  private readonly doc = inject(DOCUMENT);

  /** The request being waited on, if any. */
  readonly pending = this.identity.pending;
  private readonly outcomeState = signal<WaitOutcome | null>(null);
  /** Why the last wait ended, until the person asks again. */
  readonly outcome = this.outcomeState.asReadonly();
  private readonly retryingState = signal(false);
  /** The last status call failed (offline or server trouble): the screen says it keeps trying. */
  readonly retrying = this.retryingState.asReadonly();
  private readonly bootstrapOpenState = signal(false);
  /** Whether the "I am the administrator" path is open (no admin device yet). */
  readonly bootstrapOpen = this.bootstrapOpenState.asReadonly();

  private timer: ReturnType<typeof setTimeout> | undefined;
  private polls = 0;
  private failures = 0;
  private inFlight = false;
  private destroyed = false;

  constructor() {
    const onVisibility = (): void => (this.hidden() ? this.stop() : this.resume());
    const onFocus = (): void => this.resume();
    this.doc.addEventListener('visibilitychange', onVisibility);
    this.doc.defaultView?.addEventListener('focus', onFocus);
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.stop();
      this.doc.removeEventListener('visibilitychange', onVisibility);
      this.doc.defaultView?.removeEventListener('focus', onFocus);
    });
    if (this.pending()) {
      this.schedule(0);
    }
  }

  /** Asks the API whether the first-admin path is open; on any failure the link stays hidden. */
  async loadBootstrap(): Promise<void> {
    try {
      this.bootstrapOpenState.set((await this.api.bootstrapState()).open === true);
    } catch {
      this.bootstrapOpenState.set(false);
    }
  }

  /**
   * Creates an access request and starts waiting. A fresh secret per request; only its SHA-256 is sent, and the
   * secret alone later fetches the token. Throws the API error (the page shows it).
   */
  async request(name: string, deviceLabel: string): Promise<void> {
    const requestSecret = newRequestSecret();
    const created = await this.api.createAccessRequest({
      name,
      deviceLabel,
      requestSecretHash: await sha256Hex(requestSecret),
    });
    this.identity.setPending({ ...created, requestSecret, name, deviceLabel });
    this.outcomeState.set(null);
    this.polls = 0;
    this.failures = 0;
    this.schedule(POLL_MIN_MS);
  }

  /** Gives up waiting: the code is forgotten here and expires on its own on the server. */
  cancel(): void {
    this.stop();
    this.identity.setPending(null);
    this.retryingState.set(false);
  }

  /** Back to the form after a rejected or expired request. */
  askAgain(): void {
    this.outcomeState.set(null);
  }

  /**
   * Signs in as the first admin. The key goes straight into the request body and is never kept. Throws the API error
   * (`invalid-admin-key`, `rate-limited`, `bootstrap-closed`); a closed bootstrap also hides the link.
   */
  async bootstrap(input: BootstrapInput): Promise<void> {
    try {
      this.enter(await this.api.bootstrap(input));
    } catch (e) {
      if (e instanceof HttpErrorResponse && readApiErrorBody(e.error)?.code === 'bootstrap-closed') {
        this.bootstrapOpenState.set(false);
      }
      throw e;
    }
  }

  private hidden(): boolean {
    return this.doc.visibilityState === 'hidden';
  }

  /** The person is looking again: check at once, back at the fastest interval. */
  private resume(): void {
    if (this.hidden() || !this.pending()) {
      return;
    }
    this.polls = 0;
    this.failures = 0;
    this.schedule(0);
  }

  private delay(): number {
    const base = Math.min(POLL_MIN_MS * 2 ** Math.floor(this.polls / POLLS_PER_STEP), POLL_MAX_MS);
    return Math.min(base * 2 ** this.failures, POLL_MAX_MS);
  }

  private schedule(ms: number): void {
    this.stop();
    if (this.destroyed || this.hidden() || !this.pending()) {
      return;
    }
    this.timer = setTimeout(() => void this.poll(), ms);
  }

  private stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private async poll(): Promise<void> {
    const request = this.pending();
    if (!request || this.inFlight) {
      return;
    }
    if (Date.parse(request.expiresAt) <= Date.now()) {
      this.finish('expired');
      return;
    }
    this.inFlight = true;
    try {
      const state = await this.api.accessRequestStatus(request.requestSecret);
      this.failures = 0;
      this.retryingState.set(false);
      if (this.pending() !== request) {
        return; // cancelled while the call was out
      }
      if (state.status === 'approved') {
        this.enter(state.granted);
      } else if (state.status === 'pending') {
        this.polls++;
        this.schedule(this.delay());
      } else if (state.status === 'consumed' && this.identity.signedIn()) {
        this.enterSignedIn(); // another tab of this device took the token
      } else {
        this.finish(state.status);
      }
    } catch (e) {
      if (this.pending() !== request) {
        return;
      }
      if (isTransient(e)) {
        this.failures++;
        this.retryingState.set(true);
        this.schedule(this.delay());
      } else {
        this.finish('expired'); // not found, already handled or invalid: this request is over
      }
    } finally {
      this.inFlight = false;
    }
  }

  private finish(outcome: WaitOutcome): void {
    this.stop();
    this.identity.setPending(null);
    this.retryingState.set(false);
    this.outcomeState.set(outcome);
  }

  private enter(granted: AccessGranted): void {
    this.identity.signIn(granted);
    this.enterSignedIn();
  }

  private enterSignedIn(): void {
    this.stop();
    this.identity.setPending(null);
    void this.router.navigateByUrl('/');
  }
}
