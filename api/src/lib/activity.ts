/** The activity log: one line per access or destructive call, refused ones included (functions/guard.ts). */
import { randomUUID } from 'node:crypto';

import { now } from './clock.js';
import { clientIp } from './http.js';
import { appendLog, deleteLog, listLog } from './tables.js';

import type { Caller } from '../app/access/ports.js';
import type { ActivityEntry } from '../shared/auth.js';

import type { HttpRequest } from '@azure/functions';

const DAY_MS = 24 * 60 * 60_000;
/** Lines older than this are deleted when the log is read (Table Storage has no TTL). */
export const ACTIVITY_RETENTION_DAYS = 180;
export const DEFAULT_ACTIVITY_LIMIT = 100;
export const MAX_ACTIVITY_LIMIT = 200;
/** Old lines deleted per read at most, so one read never turns into a long burst of deletes. */
const MAX_CLEANUP_PER_READ = 100;
const MAX_USER_AGENT = 200;
const MAX_PATH = 200;

const marked = new WeakSet<HttpRequest>();

/** A handler asks for this call's line when only its body says it is destructive (a mutations call that deletes). */
export function logThisCall(request: HttpRequest): void {
  marked.add(request);
}

export const isMarkedForLog = (request: HttpRequest): boolean => marked.has(request);

function pathOf(request: HttpRequest): string {
  try {
    return new URL(request.url).pathname.slice(0, MAX_PATH);
  } catch {
    return '';
  }
}

/** Appends the line of one call; `caller` is undefined when it was refused without a valid token. */
export async function recordActivity(
  action: string,
  request: HttpRequest,
  status: number,
  caller: Caller | undefined
): Promise<void> {
  const at = now();
  const entry: ActivityEntry = {
    id: randomUUID(),
    at: new Date(at).toISOString(),
    action,
    method: request.method ?? '',
    path: pathOf(request),
    status,
    name: caller?.name ?? '',
    deviceId: caller?.deviceId ?? '',
    label: caller?.label ?? '',
    ip: clientIp(request),
    userAgent: (request.headers.get('user-agent') ?? '').slice(0, MAX_USER_AGENT),
  };
  await appendLog({ ...entry, expiresAt: new Date(at + ACTIVITY_RETENTION_DAYS * DAY_MS).toISOString() });
}

/** A `?limit=` value: a whole number from 1 to MAX_ACTIVITY_LIMIT, else the default. */
export function activityLimit(raw: string | null): number {
  const asked = Number(raw ?? DEFAULT_ACTIVITY_LIMIT);
  return Number.isInteger(asked) && asked > 0 ? Math.min(asked, MAX_ACTIVITY_LIMIT) : DEFAULT_ACTIVITY_LIMIT;
}

/** The newest `limit` lines, newest first; lines past their retention are deleted in the same call. */
export async function listActivity(limit: number): Promise<ActivityEntry[]> {
  const at = now();
  const rows = await listLog();
  const expired = rows.filter(row => Date.parse(row.expiresAt) <= at).slice(0, MAX_CLEANUP_PER_READ);
  await Promise.all(expired.map(row => deleteLog(row.key)));
  return rows
    .filter(row => Date.parse(row.expiresAt) > at)
    .sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id))
    .slice(0, limit)
    .map(({ expiresAt: _expiresAt, key: _key, ...entry }) => entry);
}
