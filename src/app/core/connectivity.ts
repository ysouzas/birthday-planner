import { DestroyRef, inject, Service, signal } from '@angular/core';

/** What brought the app back: the network returned, or the person looked at it again. */
export type ResumeReason = 'online' | 'visible' | 'focus';

/**
 * Browser signals the sync reacts to: whether the device says it is online, whether the app is on screen, and the
 * moments worth syncing right away. `navigator.onLine` lies on iOS (true on a dead Wi-Fi), so the sync also trusts
 * its own failed calls and never treats `online` as proof of a connection.
 */
@Service()
export class Connectivity {
  private readonly onlineState = signal(navigator.onLine);
  private readonly visibleState = signal(document.visibilityState === 'visible');
  private readonly resumeListeners = new Set<(reason: ResumeReason) => void>();
  private readonly hideListeners = new Set<() => void>();

  readonly online = this.onlineState.asReadonly();
  readonly visible = this.visibleState.asReadonly();

  constructor() {
    const onOnline = (): void => {
      this.onlineState.set(true);
      this.emitResume('online');
    };
    const onOffline = (): void => this.onlineState.set(false);
    const onFocus = (): void => this.emitResume('focus');
    const onVisibility = (): void => {
      const visible = document.visibilityState === 'visible';
      this.visibleState.set(visible);
      if (visible) {
        this.emitResume('visible');
      } else {
        this.hideListeners.forEach(listener => listener());
      }
    };
    const listening = new AbortController();
    const options: AddEventListenerOptions = { signal: listening.signal };
    window.addEventListener('online', onOnline, options);
    window.addEventListener('offline', onOffline, options);
    window.addEventListener('focus', onFocus, options);
    document.addEventListener('visibilitychange', onVisibility, options);
    inject(DestroyRef).onDestroy(() => listening.abort());
  }

  /** Calls `listener` when the network returns, the app becomes visible or gets focus. Returns the unsubscribe. */
  onResume(listener: (reason: ResumeReason) => void): () => void {
    this.resumeListeners.add(listener);
    return () => this.resumeListeners.delete(listener);
  }

  /** Calls `listener` when the app goes to the background. Returns the unsubscribe. */
  onHide(listener: () => void): () => void {
    this.hideListeners.add(listener);
    return () => this.hideListeners.delete(listener);
  }

  private emitResume(reason: ResumeReason): void {
    this.resumeListeners.forEach(listener => listener(reason));
  }
}
