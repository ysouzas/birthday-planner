import { DestroyRef, DOCUMENT, inject, InjectionToken, Service, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';

import { filter } from 'rxjs';

/** The update screen stays at least this long, so it never just flashes. */
export const UPDATE_SCREEN_MIN_MS = 1800;

/**
 * Screens with typed input that a reload would lose (a pasted import JSON, the access request form): a new version
 * waits until the user leaves them.
 */
const HOLDS_UPDATE = /^\/(more\/import|access)(?:[/?#]|$)/;

/** Restarts the app on the new version. A token so tests can replace `location.reload()`. */
export const RELOAD = new InjectionToken<() => void>('RELOAD', {
  factory: () => () => location.reload(),
});

export type UpdateCheck = 'latest' | 'found' | 'failed' | 'off';

/**
 * Keeps the installed PWA on the latest deploy. It checks on open and every time the app comes back to the
 * foreground (an installed iOS PWA resumes instead of relaunching), never on a timer. A new version shows the update
 * screen, is activated and the app reloads, except on Import or Access while visible: there it waits until the user
 * leaves or the app goes to the background, so a pasted JSON or a half-filled form is never lost.
 * The service worker only runs in production builds; elsewhere this does nothing.
 */
@Service()
export class AppUpdate {
  private readonly sw = inject(SwUpdate, { optional: true });
  private readonly router = inject(Router);
  private readonly reload = inject(RELOAD);
  private readonly destroyRef = inject(DestroyRef);
  private readonly doc = inject(DOCUMENT);

  private readonly busy = signal(false);
  /** True while the update screen is shown (from "found" until the reload). */
  readonly updating = this.busy.asReadonly();
  readonly enabled = Boolean(this.sw?.isEnabled);

  private pending = false;
  private inFlight: Promise<UpdateCheck> | null = null;
  private started = false;

  /** Wires the listeners and runs the first check. Called once by the root component. */
  start(): void {
    if (!this.sw?.isEnabled || this.started) {
      return;
    }
    this.started = true;
    const sw = this.sw;
    sw.versionUpdates
      .pipe(
        filter(e => e.type === 'VERSION_READY'),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() => this.update());
    // The cached version is broken beyond repair (e.g. evicted files): only a reload from the network helps.
    sw.unrecoverable.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.reload());
    // A held update goes in as soon as the user leaves the screen that held it.
    this.router.events
      .pipe(
        filter(e => e instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() => {
        if (this.pending && !this.held()) {
          this.apply();
        }
      });

    const onVisibility = () => {
      if (this.doc.visibilityState === 'visible') {
        void this.check();
      } else if (this.pending) {
        this.apply(); // nobody is looking: the safest moment
      }
    };
    const listening = new AbortController();
    this.doc.addEventListener('visibilitychange', onVisibility, { signal: listening.signal });
    this.destroyRef.onDestroy(() => listening.abort());
    void this.check();
  }

  /**
   * Asks the server for a new version now (also used by "Check for updates" in More). A found one is downloaded and applied through
   * VERSION_READY, and directly here too in case that event was missed. One check at a time: a call during a check
   * (that button right after the app opens) gets that check's result.
   */
  check(): Promise<UpdateCheck> {
    const sw = this.sw;
    if (!sw?.isEnabled) {
      return Promise.resolve('off');
    }
    this.inFlight ??= sw
      .checkForUpdate()
      .then(found => {
        if (found) {
          this.update();
        }
        return found ? ('found' as const) : ('latest' as const);
      })
      .catch(() => 'failed' as const)
      .finally(() => (this.inFlight = null));
    return this.inFlight;
  }

  private held(): boolean {
    return HOLDS_UPDATE.test(this.router.url) && this.doc.visibilityState === 'visible';
  }

  private update(): void {
    if (this.held()) {
      this.pending = true;
    } else {
      this.apply();
    }
  }

  /** Shows the update screen, activates the new version and restarts the app. */
  private apply(): void {
    if (this.busy() || !this.sw) {
      return;
    }
    this.pending = false;
    this.busy.set(true);
    const minimumShown = new Promise<void>(done => setTimeout(done, UPDATE_SCREEN_MIN_MS));
    void Promise.all([this.sw.activateUpdate().catch(() => false), minimumShown]).finally(() => this.reload());
  }
}
