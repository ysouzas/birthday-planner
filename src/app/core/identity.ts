import { computed, DestroyRef, inject, Injector, Service, signal } from '@angular/core';

import { isRole } from '@shared/auth';

import { ApiClient } from './api-client';

import type { AccessGranted, AccessRequestCreated, DeviceIdentity } from '@shared/auth';

/** localStorage key of the signed-in device: identity plus token. */
export const IDENTITY_KEY = 'bp.identity';
/** localStorage key of the access request this device is waiting on, so a reload keeps waiting. */
export const ACCESS_REQUEST_KEY = 'bp.accessRequest';

/** An access request in flight. The secret is the only proof that fetches the token: it never leaves the device. */
export interface PendingRequest extends AccessRequestCreated {
  requestSecret: string;
  /** What was asked with, shown while waiting. */
  name: string;
  deviceLabel: string;
}

interface StoredIdentity extends DeviceIdentity {
  token: string;
}

const isText = (value: unknown): value is string => typeof value === 'string' && value !== '';

function readJson(key: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? 'null');
    return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: object | null): void {
  try {
    if (value) {
      localStorage.setItem(key, JSON.stringify(value));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    /* storage unavailable (private mode, full disk): the state lasts until the app is closed */
  }
}

/** The stored identity, or null when missing or not well formed (an edited or older value never half signs in). */
function readIdentity(): StoredIdentity | null {
  const v = readJson(IDENTITY_KEY);
  return v && isText(v['token']) && isText(v['name']) && isText(v['deviceId']) && isRole(v['role'])
    ? {
        token: v['token'],
        name: v['name'],
        deviceId: v['deviceId'],
        label: typeof v['label'] === 'string' ? v['label'] : '',
        role: v['role'],
      }
    : null;
}

function readPending(): PendingRequest | null {
  const v = readJson(ACCESS_REQUEST_KEY);
  const fields = ['requestId', 'code', 'expiresAt', 'requestSecret', 'name', 'deviceLabel'] as const;
  if (!v || !fields.every(field => isText(v[field]))) {
    return null;
  }
  const [requestId, code, expiresAt, requestSecret, name, deviceLabel] = fields.map(field => v[field] as string);
  return { requestId, code, expiresAt, requestSecret, name, deviceLabel };
}

/**
 * Who this device is (docs/SPEC.md section 6). Access gives it an opaque token, sent on every API call by
 * `tokenInterceptor`, plus the name, device id, label and role the server knows it by. Without a token the app shows
 * the access screen. The role only decides what the app offers: the server enforces it anyway.
 *
 * Kept in localStorage, so other tabs follow sign-in and sign-out through the `storage` event.
 */
@Service()
export class Identity {
  /** ApiClient is fetched on use: the interceptor needs Identity, so HttpClient must not be built with it. */
  private readonly injector = inject(Injector);
  private readonly stored = signal<StoredIdentity | null>(readIdentity());
  private readonly pendingState = signal<PendingRequest | null>(readPending());

  readonly identity = computed<DeviceIdentity | null>(() => {
    const s = this.stored();
    return s ? { name: s.name, deviceId: s.deviceId, label: s.label, role: s.role } : null;
  });
  readonly token = computed(() => this.stored()?.token ?? '');
  readonly signedIn = computed(() => this.stored() !== null);
  readonly isAdmin = computed(() => this.stored()?.role === 'admin');
  /** The access request this device is waiting on, if any. */
  readonly pending = this.pendingState.asReadonly();

  constructor() {
    const follow = (event: StorageEvent): void => {
      if (event.key === null || event.key === IDENTITY_KEY) {
        this.stored.set(readIdentity());
      }
      if (event.key === null || event.key === ACCESS_REQUEST_KEY) {
        this.pendingState.set(readPending());
      }
    };
    const listening = new AbortController();
    window.addEventListener('storage', follow, { signal: listening.signal });
    inject(DestroyRef).onDestroy(() => listening.abort());
  }

  /** Keeps what access answered (approved request or bootstrap): from now on every call carries this token. */
  signIn(granted: AccessGranted): void {
    const { token, name, deviceId, label, role } = granted;
    this.save({ token, name, deviceId, label, role });
    this.setPending(null);
  }

  /**
   * Asks the server who this device is now (an admin may have changed its role). Offline or failing, the stored
   * identity stays; a revoked token answers 401 and `tokenInterceptor` signs out.
   */
  async refresh(): Promise<void> {
    if (!this.signedIn()) {
      return;
    }
    try {
      this.update(await this.injector.get(ApiClient).me());
    } catch {
      /* keep what is stored */
    }
  }

  /** Refreshes name, label and role from `GET /api/auth/me`; the token stays. Ignored for another device. */
  update(identity: DeviceIdentity): void {
    const current = this.stored();
    if (current && current.deviceId === identity.deviceId && isText(identity.name) && isRole(identity.role)) {
      this.save({ ...current, name: identity.name, label: String(identity.label ?? ''), role: identity.role });
    }
  }

  /** Forgets the token and who this device is: the app shows the access screen. */
  signOut(): void {
    this.save(null);
  }

  /** Drops `token` only if it is still the current one: a device that got a new token meanwhile keeps it. */
  dropToken(token: string): boolean {
    if (!token || this.token() !== token) {
      return false;
    }
    this.signOut();
    return true;
  }

  setPending(request: PendingRequest | null): void {
    this.pendingState.set(request);
    writeJson(ACCESS_REQUEST_KEY, request);
  }

  private save(identity: StoredIdentity | null): void {
    this.stored.set(identity);
    writeJson(IDENTITY_KEY, identity);
  }
}
