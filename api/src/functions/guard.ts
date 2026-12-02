/**
 * Deny by default: one `preInvocation` hook runs every HTTP function behind the device token. Every function file
 * imports this module, so the hook is registered once (module cache) whichever file the host loads first.
 *
 * - `PUBLIC` skip the token (a device without access asks for it here).
 * - `DEVICE` take any approved device.
 * - `ADMIN_ONLY`, and any name in no set at all, answer 403 `admin-only` to a `user` device.
 * - `ADMIN_KEY_OK` also take `x-admin-key` instead of a token (recovery when every admin device is lost).
 * - `LOGGED` write an activity line, refused calls (401/403/429...) included. A handler can also ask for the line of
 *   one call (`logThisCall`): `applyMutations` does when its body deletes something.
 *
 * A spec asserts every registered function name is in exactly one of PUBLIC / DEVICE / ADMIN_ONLY.
 */
import { app } from '@azure/functions';

import { isMarkedForLog, recordActivity } from '../lib/activity.js';
import { ADMIN_KEY_CALLER, authenticate, hasAdminKey, maybeCallerOf, rememberCaller } from '../lib/auth.js';
import { clientIp, errorResponse, responseFor } from '../lib/http.js';
import { allow } from '../lib/rate-limit.js';

import type { Caller } from '../app/access/ports.js';

import type { HttpHandler, HttpRequest, HttpResponse, HttpResponseInit, InvocationContext } from '@azure/functions';

export const PUBLIC: ReadonlySet<string> = new Set([
  'createAccessRequest',
  'accessRequestStatus',
  'bootstrapState',
  'bootstrapAdmin',
]);

export const DEVICE: ReadonlySet<string> = new Set(['getMe', 'getSync', 'applyMutations', 'listTrash', 'restoreTrash']);

export const ADMIN_ONLY: ReadonlySet<string> = new Set([
  'listAccessRequests',
  'approveAccessRequest',
  'rejectAccessRequest',
  'listDevices',
  'changeDeviceRole',
  'revokeDevice',
  'listActivity',
  'emptyTrash',
  'importData',
  'exportData',
]);

export const ADMIN_KEY_OK: ReadonlySet<string> = new Set(['approveAccessRequest']);

export const LOGGED: ReadonlySet<string> = new Set([
  'createAccessRequest',
  'approveAccessRequest',
  'rejectAccessRequest',
  'bootstrapAdmin',
  'changeDeviceRole',
  'revokeDevice',
  'restoreTrash',
  'emptyTrash',
  'importData',
  'exportData',
]);

/** Scheme named in 401 answers: the token goes in `x-device-token` (SWA reserves `Authorization`). */
const AUTH_SCHEME = 'DeviceToken';

type Result = HttpResponseInit | HttpResponse;

const statusOf = (result: Result): number => result.status ?? 200;

const RATE_LIMITED = 429;

/**
 * Whether this call gets a line. Throttled calls never do (the calls that filled the window did), and calls without a
 * valid token are capped, so nobody can flood the log (and the storage bill) by repeating a refused call.
 */
function worthLogging(name: string, request: HttpRequest, status: number, caller: Caller | undefined): boolean {
  if (!(LOGGED.has(name) || isMarkedForLog(request)) || status === RATE_LIMITED) {
    return false;
  }
  return caller !== undefined || allow(['anonymousLogPerIp', clientIp(request)], ['anonymousLogTotal', '*']);
}

/** One line of the activity log; a failure to write it never changes the answer. */
async function log(name: string, request: HttpRequest, status: number, context: InvocationContext): Promise<void> {
  const caller = maybeCallerOf(request);
  if (!worthLogging(name, request, status, caller)) {
    return;
  }
  try {
    await recordActivity(name, request, status, caller);
  } catch (err) {
    context.warn('Activity log write failed', err);
  }
}

/** The caller of a guarded route: the admin key where accepted, else the device behind the token. */
async function identify(name: string, request: HttpRequest): Promise<Caller | null> {
  return ADMIN_KEY_OK.has(name) && hasAdminKey(request) ? ADMIN_KEY_CALLER : authenticate(request);
}

/** Why the call may not run, or null when it may. */
async function refusal(name: string, request: HttpRequest): Promise<HttpResponseInit | null> {
  if (PUBLIC.has(name)) {
    return null;
  }
  const caller = await identify(name, request);
  if (!caller) {
    return errorResponse(401, 'unauthorized', undefined, { 'WWW-Authenticate': AUTH_SCHEME });
  }
  rememberCaller(request, caller);
  if (!DEVICE.has(name) && caller.role !== 'admin') {
    return errorResponse(403, 'admin-only');
  }
  return null;
}

/** Runs one HTTP function behind the access check, then logs it when it is LOGGED. Never throws. */
export async function guarded(
  name: string,
  handler: HttpHandler,
  request: HttpRequest,
  context: InvocationContext
): Promise<Result> {
  let result: Result;
  try {
    result = (await refusal(name, request)) ?? (await handler(request, context));
  } catch (err) {
    result = responseFor(err, context);
  }
  await log(name, request, statusOf(result), context);
  return result;
}

app.hook.preInvocation(context => {
  if (context.invocationContext.options.trigger.type !== 'httpTrigger') {
    return;
  }
  const name = context.invocationContext.functionName;
  const handler = context.functionHandler as HttpHandler;
  context.functionHandler = (request: HttpRequest, invocation: InvocationContext) =>
    guarded(name, handler, request, invocation);
});
