import { cleanName, isRole, MAX_DEVICE_LABEL, MAX_PERSON_NAME, MAX_SECRET_LENGTH } from '../../shared/auth.js';
import { refuse } from '../errors.js';

import type { AccessRequestInput, ApproveInput, BootstrapInput, Role } from '../../shared/auth.js';
import type { ApiErrorCode } from '../../shared/errors.js';

/** SHA-256 in hex, as the app sends the hash of its request secret. */
const SHA256_HEX = /^[0-9a-f]{64}$/;
/** 32 random bytes in base64url are 43 characters; a shorter secret could be guessed. */
const SECRET_PATTERN = new RegExp(`^[A-Za-z0-9_-]{43,${MAX_SECRET_LENGTH}}$`);

/**
 * Control and format characters (zero-width, bidi overrides): names are shown to the admin next to the code to
 * compare, so they must not reorder or hide what is displayed around them.
 */
const HIDDEN_CHARACTERS = /[\p{Cc}\p{Cf}]/gu;

type Body = Record<string, unknown>;

function requiredText(body: Body, field: string, max: number, missing: ApiErrorCode): string {
  const raw = body[field];
  const value = typeof raw === 'string' ? cleanName(raw.replace(HIDDEN_CHARACTERS, ' ')) : '';
  if (!value) {
    refuse('invalid', missing);
  }
  if (value.length > max) {
    refuse('invalid', 'field-too-long', { field, max });
  }
  return value;
}

const personName = (body: Body) => requiredText(body, 'name', MAX_PERSON_NAME, 'name-required');
const deviceLabel = (body: Body) => requiredText(body, 'deviceLabel', MAX_DEVICE_LABEL, 'device-label-required');

export function parseAccessRequest(body: Body): AccessRequestInput {
  const hash = typeof body['requestSecretHash'] === 'string' ? body['requestSecretHash'].toLowerCase() : '';
  if (!SHA256_HEX.test(hash)) {
    refuse('invalid', 'invalid-request-secret');
  }
  return { name: personName(body), deviceLabel: deviceLabel(body), requestSecretHash: hash };
}

/** The request secret itself, sent only by the device that asked. */
export function parseRequestSecret(body: Body): string {
  const secret = body['requestSecret'];
  return typeof secret === 'string' && SECRET_PATTERN.test(secret)
    ? secret
    : refuse('invalid', 'invalid-request-secret');
}

export function parseBootstrap(body: Body): BootstrapInput {
  const adminKey = body['adminKey'];
  if (typeof adminKey !== 'string' || !adminKey || adminKey.length > MAX_SECRET_LENGTH) {
    refuse('forbidden', 'invalid-admin-key');
  }
  return { name: personName(body), deviceLabel: deviceLabel(body), adminKey: adminKey as string };
}

/** `{ role }`; approving without one gives the least access. */
export function parseApprove(body: Body): ApproveInput {
  return { role: body['role'] === undefined ? 'user' : parseRole(body) };
}

export function parseRole(body: Body): Role {
  const role = body['role'];
  return isRole(role) ? role : refuse('invalid', 'field-invalid', { field: 'role' });
}
