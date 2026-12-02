/**
 * Device access (docs/SPEC.md section 6): every phone or computer calls the API with its own opaque token in the
 * `x-device-token` header (the Static Web App reserves `Authorization`). A device without a token asks for access,
 * shows a code, and an admin approves it; the token is delivered once, to the device that holds the request secret.
 * The very first device becomes admin with the admin key (bootstrap). The server keeps only SHA-256 hashes.
 *
 * This file imports nothing: it is compiled by both the API and the app (`@shared/auth`).
 */

export const TOKEN_HEADER = 'x-device-token';
export const ADMIN_KEY_HEADER = 'x-admin-key';

export const ROLES = ['admin', 'user'] as const;
export type Role = (typeof ROLES)[number];
export const isRole = (value: unknown): value is Role => ROLES.includes(value as Role);

/** Letters and digits that cannot be mistaken for each other when read aloud or typed (no 0/O, 1/I/L). */
export const ACCESS_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ACCESS_CODE_LENGTH = 8;
/** Minutes an access request waits for approval. */
export const ACCESS_REQUEST_MINUTES = 15;
export const MAX_PERSON_NAME = 60;
export const MAX_DEVICE_LABEL = 40;
/** Request secret and token: 32 random bytes, base64url (43 characters). */
export const SECRET_BYTES = 32;
export const MAX_SECRET_LENGTH = 200;

/** What the app keeps after access, and what `GET /api/auth/me` answers (without the token). */
export interface DeviceIdentity {
  name: string;
  deviceId: string;
  label: string;
  role: Role;
}

/** The token is shown only this once (status of an approved request, or bootstrap). */
export interface AccessGranted extends DeviceIdentity {
  token: string;
}

/** `POST /api/auth/requests` body: the secret itself never leaves the device, only its SHA-256 (hex). */
export interface AccessRequestInput {
  name: string;
  deviceLabel: string;
  requestSecretHash: string;
}

/** `POST /api/auth/requests` answer. */
export interface AccessRequestCreated {
  requestId: string;
  /** 8 characters; show with formatAccessCode. */
  code: string;
  expiresAt: string;
}

export const REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'expired', 'consumed'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

/** `POST /api/auth/requests/status` answer: `granted` only once, when the request was approved. */
export type AccessRequestState =
  { status: 'pending' | 'rejected' | 'expired' | 'consumed' } | { status: 'approved'; granted: AccessGranted };

/** `POST /api/auth/bootstrap` body: the first device becomes admin with the admin key. */
export interface BootstrapInput {
  name: string;
  deviceLabel: string;
  adminKey: string;
}

/** A pending request as the admin sees it (`GET /api/auth/requests`). */
export interface AccessRequestInfo {
  requestId: string;
  name: string;
  deviceLabel: string;
  code: string;
  createdAt: string;
  expiresAt: string;
  /** Approximate: first address of x-forwarded-for. */
  ip: string;
}

/** `POST /api/auth/requests/{id}/approve` body. */
export interface ApproveInput {
  role: Role;
}

/** One approved device (`GET /api/auth/devices`); `current` marks the one asking. */
export interface DeviceInfo extends DeviceIdentity {
  createdAt: string;
  approvedBy: string;
  lastSeenAt?: string;
  current?: boolean;
}

/** `GET /api/auth/bootstrap` answer: whether the "I am the administrator" link should show. */
export interface BootstrapState {
  open: boolean;
}

/** One line of the activity log (`GET /api/activity`): a destructive or access call, refused ones included. */
export interface ActivityEntry {
  id: string;
  at: string;
  action: string;
  method: string;
  path: string;
  status: number;
  /** Who, from the token; empty for a call refused without a valid one. */
  name: string;
  deviceId: string;
  label: string;
  ip: string;
  userAgent: string;
}

const OUTSIDE_ALPHABET = new RegExp(`[^${ACCESS_CODE_ALPHABET}]`, 'g');

/** A typed code as compared: upper case, without spaces, dashes or letters outside the alphabet. */
export function normalizeAccessCode(value: string): string {
  return value.toUpperCase().replace(OUTSIDE_ALPHABET, '');
}

/** "ABCD-EFGH", easier to read out and compare. */
export function formatAccessCode(code: string): string {
  const half = ACCESS_CODE_LENGTH / 2;
  return code.length === ACCESS_CODE_LENGTH ? `${code.slice(0, half)}-${code.slice(half)}` : code;
}

/** Trimmed, inner spaces collapsed. */
export const cleanName = (value: string): string => value.trim().replace(/\s+/g, ' ');
