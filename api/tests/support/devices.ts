/** Seeds approved devices straight into the fake `Auth` table and builds the headers that carry their token. */
import { createHash } from 'node:crypto';

import { seed } from './fake-tables.js';

import type { Role } from '../../src/shared/auth.js';

export const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');

export interface SeededDevice {
  token: string;
  deviceId: string;
  name: string;
  headers: Record<string, string>;
}

/** An approved device of `name` with `role`; its token is derived from the name, so it is stable per spec. */
export function seedDevice(name: string, role: Role, extra: Record<string, unknown> = {}): SeededDevice {
  const token = `token-of-${name.replace(/\W/g, '-')}-${'x'.repeat(20)}`;
  const deviceId = `dev-${name.replace(/\W/g, '-')}`;
  seed('Auth', {
    partitionKey: 'device',
    rowKey: sha256(token),
    deviceId,
    name,
    label: 'Phone',
    role,
    createdAt: '2026-11-01T00:00:00.000Z',
    approvedBy: 'admin key',
    ...extra,
  });
  return { token, deviceId, name, headers: tokenHeaders(token) };
}

export const tokenHeaders = (token: string): Record<string, string> => ({
  'x-device-token': token,
  'x-forwarded-for': '203.0.113.7, 10.0.0.1',
  'user-agent': 'Spec agent',
});
