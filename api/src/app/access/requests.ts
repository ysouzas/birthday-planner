import { ACCESS_REQUEST_MINUTES } from '../../shared/auth.js';
import { refuse } from '../errors.js';
import { grantDevice, isoAt, isPast, minutesFrom } from './grant.js';

import type {
  AccessRequestCreated,
  AccessRequestInfo,
  AccessRequestInput,
  AccessRequestState,
  Role,
} from '../../shared/auth.js';
import type { AccessDeps, Caller, StoredRequest } from './ports.js';

/** Lost compare-and-swap writes are retried this many times before giving up. */
const MAX_ATTEMPTS = 3;

const created = (request: StoredRequest): AccessRequestCreated => ({
  requestId: request.requestId,
  code: request.code,
  expiresAt: request.expiresAt,
});

const isOpen = (request: StoredRequest, now: number) =>
  (request.status === 'pending' || request.status === 'approved') && !isPast(request.expiresAt, now);

/** Every stored request still within `expiresAt`; the others are deleted now (Table Storage has no TTL). */
async function liveRequests(deps: AccessDeps): Promise<StoredRequest[]> {
  const now = deps.now();
  const all = await deps.requests.list();
  const expired = all.filter(request => isPast(request.expiresAt, now));
  await Promise.all(expired.map(request => deps.requests.delete(request.secretHash)));
  return all.filter(request => !isPast(request.expiresAt, now));
}

/**
 * A device without access asks for it. Sending the same secret hash again while it waits answers the same request
 * (a retry after a lost answer); once handled, the device must make a new secret.
 */
export async function createRequest(
  deps: AccessDeps,
  input: AccessRequestInput,
  ip: string
): Promise<AccessRequestCreated> {
  await liveRequests(deps);
  const now = deps.now();
  const request: StoredRequest = {
    secretHash: input.requestSecretHash,
    requestId: deps.secrets.newId(),
    name: input.name,
    deviceLabel: input.deviceLabel,
    code: deps.secrets.newCode(),
    status: 'pending',
    createdAt: isoAt(now),
    expiresAt: minutesFrom(now, ACCESS_REQUEST_MINUTES),
    ip,
  };
  if (await deps.requests.create(request)) {
    return created(request);
  }
  const existing = await deps.requests.findBySecretHash(input.requestSecretHash);
  return existing?.status === 'pending' && !isPast(existing.expiresAt, now)
    ? created(existing)
    : refuse('conflict', 'invalid-request-secret');
}

/**
 * What the device that holds the secret sees. An approved request delivers its token here, once: the request is
 * marked `consumed` (compare-and-swap) before the device row is created, so two calls never both get a token.
 */
export async function requestStatus(deps: AccessDeps, secretHash: string): Promise<AccessRequestState> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const request = await deps.requests.findBySecretHash(secretHash);
    if (!request) {
      return refuse('not-found', 'request-not-found');
    }
    const now = deps.now();
    if (request.status === 'rejected' || request.status === 'consumed') {
      return { status: request.status };
    }
    if (!isOpen(request, now)) {
      return { status: 'expired' };
    }
    if (request.status === 'pending') {
      return { status: 'pending' };
    }
    const consumed: StoredRequest = {
      ...request,
      status: 'consumed',
      expiresAt: minutesFrom(now, ACCESS_REQUEST_MINUTES),
    };
    if (await deps.requests.replace(consumed)) {
      const granted = await grantDevice(deps, {
        name: request.name,
        label: request.deviceLabel,
        role: request.role ?? 'user',
        approvedBy: request.decidedBy ?? '',
      });
      return { status: 'approved', granted };
    }
  }
  return { status: 'consumed' };
}

/** What the admin sees: requests still waiting, oldest first. */
export async function listPendingRequests(deps: AccessDeps): Promise<AccessRequestInfo[]> {
  return (await liveRequests(deps))
    .filter(request => request.status === 'pending')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(({ requestId, name, deviceLabel, code, createdAt, expiresAt, ip }) => ({
      requestId,
      name,
      deviceLabel,
      code,
      createdAt,
      expiresAt,
      ip,
    }));
}

type Decision = { status: 'approved'; role: Role } | { status: 'rejected' };

async function decide(deps: AccessDeps, requestId: string, decision: Decision, caller: Caller): Promise<void> {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const request = (await deps.requests.list()).find(candidate => candidate.requestId === requestId);
    if (!request) {
      return refuse('not-found', 'request-not-found');
    }
    const now = deps.now();
    if (request.status !== 'pending' || isPast(request.expiresAt, now)) {
      return refuse('conflict', 'request-not-pending');
    }
    const next: StoredRequest = {
      ...request,
      ...decision,
      decidedBy: caller.name,
      // Gives the device the full wait again to pick up its answer.
      expiresAt: minutesFrom(now, ACCESS_REQUEST_MINUTES),
    };
    if (await deps.requests.replace(next)) {
      return;
    }
  }
  refuse('conflict', 'request-not-pending');
}

/** The admin checked the code the person shows and lets the device in as `role`. */
export const approveRequest = (deps: AccessDeps, requestId: string, role: Role, caller: Caller): Promise<void> =>
  decide(deps, requestId, { status: 'approved', role }, caller);

export const rejectRequest = (deps: AccessDeps, requestId: string, caller: Caller): Promise<void> =>
  decide(deps, requestId, { status: 'rejected' }, caller);
