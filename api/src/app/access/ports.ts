import type { DeviceIdentity, Role } from '../../shared/auth.js';

/** Who makes a call, once the guard checked the token (or the admin key on the recovery route). */
export type Caller = DeviceIdentity;

/** What a stored request can be; `expired` is never stored, it is read from `expiresAt`. */
export type StoredRequestStatus = 'pending' | 'approved' | 'rejected' | 'consumed';

/** An access request as kept by the server: keyed by the SHA-256 of the secret only its device holds. */
export interface StoredRequest {
  secretHash: string;
  requestId: string;
  name: string;
  deviceLabel: string;
  code: string;
  status: StoredRequestStatus;
  /** Chosen on approval. */
  role?: Role;
  /** Name of the admin who approved or rejected. */
  decidedBy?: string;
  createdAt: string;
  expiresAt: string;
  ip: string;
  /** Opaque version (ETag) of the stored row, for compare-and-swap writes. */
  version?: string;
}

/** An approved device, keyed by the SHA-256 of its token. */
export interface StoredDevice extends DeviceIdentity {
  tokenHash: string;
  createdAt: string;
  approvedBy: string;
  lastSeenAt?: string;
  version?: string;
}

export interface RequestRepo {
  /** False when a request with the same secret hash exists. */
  create(request: StoredRequest): Promise<boolean>;
  findBySecretHash(secretHash: string): Promise<StoredRequest | null>;
  list(): Promise<StoredRequest[]>;
  /** Writes only if the stored version is still `request.version`; false when it changed or is gone. */
  replace(request: StoredRequest): Promise<boolean>;
  delete(secretHash: string): Promise<void>;
}

export interface DeviceRepo {
  create(device: StoredDevice): Promise<void>;
  list(): Promise<StoredDevice[]>;
  /** Writes only if the stored version is still `device.version`; false when it changed or is gone. */
  replace(device: StoredDevice): Promise<boolean>;
  /** False when it was already gone. */
  delete(tokenHash: string): Promise<boolean>;
}

/** Random values and hashing (crypto lives in lib/auth.ts). */
export interface Secrets {
  /** 32 random bytes, base64url. */
  newToken(): string;
  /** SHA-256, hex. */
  hash(secret: string): string;
  /** ACCESS_CODE_LENGTH characters of ACCESS_CODE_ALPHABET. */
  newCode(): string;
  newId(): string;
}

/** The per-instance token cache, told when a device loses or changes its access. */
export interface TokenCache {
  forget(deviceId: string): void;
}

/** The admin key app setting, compared in constant time. */
export interface AdminKey {
  matches(given: string): boolean;
}

export interface AccessDeps {
  requests: RequestRepo;
  devices: DeviceRepo;
  secrets: Secrets;
  tokens: TokenCache;
  adminKey: AdminKey;
  /** Epoch milliseconds. */
  now(): number;
}
