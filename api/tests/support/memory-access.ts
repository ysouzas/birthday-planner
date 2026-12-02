/**
 * In-memory adapters for the access use cases (app/access/ports.ts): the same compare-and-swap behaviour as
 * lib/tables.ts (a stale `version` is refused), deterministic secrets and a clock the spec moves by hand.
 */
import { createHash } from 'node:crypto';

import type { AccessDeps, DeviceRepo, RequestRepo, StoredDevice, StoredRequest } from '../../src/app/access/ports.js';

export const START = Date.parse('2026-12-01T10:00:00.000Z');
export const ADMIN_KEY = 'k'.repeat(40);

class VersionedStore<T extends { version?: string }> {
  readonly rows = new Map<string, T>();
  private counter = 0;

  put(key: string, value: T): void {
    this.rows.set(key, { ...structuredClone(value), version: String(++this.counter) });
  }

  get(key: string): T | null {
    const row = this.rows.get(key);
    return row ? structuredClone(row) : null;
  }

  all(): T[] {
    return [...this.rows.values()].map(row => structuredClone(row)).reverse();
  }

  replace(key: string, value: T): boolean {
    const current = this.rows.get(key);
    if (!current || (value.version !== undefined && value.version !== current.version)) {
      return false;
    }
    this.put(key, value);
    return true;
  }
}

export interface MemoryAccess extends AccessDeps {
  requestRows: VersionedStore<StoredRequest>;
  deviceRows: VersionedStore<StoredDevice>;
  forgotten: string[];
  advance(ms: number): void;
}

export function memoryAccess(): MemoryAccess {
  const requestRows = new VersionedStore<StoredRequest>();
  const deviceRows = new VersionedStore<StoredDevice>();
  const forgotten: string[] = [];
  let clock = START;
  let ids = 0;

  const requests: RequestRepo = {
    create: async request => {
      if (requestRows.rows.has(request.secretHash)) {
        return false;
      }
      requestRows.put(request.secretHash, request);
      return true;
    },
    findBySecretHash: async secretHash => requestRows.get(secretHash),
    list: async () => requestRows.all(),
    replace: async request => requestRows.replace(request.secretHash, request),
    delete: async secretHash => {
      requestRows.rows.delete(secretHash);
    },
  };

  const devices: DeviceRepo = {
    create: async device => {
      if (deviceRows.rows.has(device.tokenHash)) {
        throw new Error('duplicate device');
      }
      deviceRows.put(device.tokenHash, device);
    },
    list: async () => deviceRows.all(),
    replace: async device => deviceRows.replace(device.tokenHash, device),
    delete: async tokenHash => deviceRows.rows.delete(tokenHash),
  };

  return {
    requests,
    devices,
    secrets: {
      newToken: () => `token-${++ids}`,
      hash: secret => createHash('sha256').update(secret).digest('hex'),
      newCode: () => 'ABCD2345',
      newId: () => `id-${++ids}`,
    },
    tokens: { forget: deviceId => forgotten.push(deviceId) },
    adminKey: { matches: given => given === ADMIN_KEY },
    now: () => clock,
    requestRows,
    deviceRows,
    forgotten,
    advance: ms => {
      clock += ms;
    },
  };
}
