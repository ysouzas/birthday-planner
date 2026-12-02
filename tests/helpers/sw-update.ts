import { SwUpdate } from '@angular/service-worker';
import { Subject } from 'rxjs';
import { vi } from 'vitest';

import type { Provider } from '@angular/core';
import type { UnrecoverableStateEvent, VersionEvent } from '@angular/service-worker';

/** Stand-in for Angular's SwUpdate: push events through the subjects, stub the two promises per test. */
export function fakeSwUpdate(enabled = true) {
  const sw = {
    isEnabled: enabled,
    versionUpdates: new Subject<VersionEvent>(),
    unrecoverable: new Subject<UnrecoverableStateEvent>(),
    checkForUpdate: vi.fn<() => Promise<boolean>>().mockResolvedValue(false),
    activateUpdate: vi.fn<() => Promise<boolean>>().mockResolvedValue(true),
  };
  const providers: Provider[] = [{ provide: SwUpdate, useValue: sw }];
  return { sw, providers };
}

/** A VERSION_READY event as the service worker sends it. */
export const versionReady = (): VersionEvent => ({
  type: 'VERSION_READY',
  currentVersion: { hash: 'old' },
  latestVersion: { hash: 'new' },
});
