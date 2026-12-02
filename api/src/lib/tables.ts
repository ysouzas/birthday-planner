/**
 * Table Storage: the only module that imports `@azure/data-tables`. Tables are created once per instance; every
 * query stays inside one partition.
 *
 * `Auth` table:
 * | PartitionKey | RowKey                    | Holds                                   |
 * | `device`     | SHA-256 of the token      | an approved device                      |
 * | `request`    | SHA-256 of the req secret | an access request (`expiresAt`)         |
 * | `log`        | inverted time + id        | one activity line (`expiresAt`)         |
 * | `meta`       | name                      | reserved for auth bookkeeping           |
 */
import { odata, RestError, TableClient } from '@azure/data-tables';

import { isRole } from '../shared/auth.js';

import type { DeviceRepo, RequestRepo, StoredDevice, StoredRequest, StoredRequestStatus } from '../app/access/ports.js';
import type { ActivityEntry } from '../shared/auth.js';

import type { TableEntityResult } from '@azure/data-tables';

const TABLES = ['Auth'] as const;
type TableName = (typeof TABLES)[number];

export const AUTH_PARTITIONS = { device: 'device', request: 'request', log: 'log', meta: 'meta' } as const;
type AuthPartition = (typeof AUTH_PARTITIONS)[keyof typeof AUTH_PARTITIONS];

const clients = new Map<TableName, TableClient>();
let ready: Promise<void> | null = null;

function connectionString(): string {
  const value = process.env['STORAGE_CONNECTION_STRING'];
  if (!value) {
    throw new Error('STORAGE_CONNECTION_STRING is not set.');
  }
  return value;
}

const isLocal = (cs: string) => cs.includes('UseDevelopmentStorage=true') || cs.includes('127.0.0.1');

function client(name: TableName): TableClient {
  let found = clients.get(name);
  if (!found) {
    const cs = connectionString();
    found = TableClient.fromConnectionString(cs, name, { allowInsecureConnection: isLocal(cs) });
    clients.set(name, found);
  }
  return found;
}

/** Creates the tables once per instance ("already exists" is not an error for createTable). */
async function table(name: TableName): Promise<TableClient> {
  ready ??= Promise.all(TABLES.map(t => client(t).createTable())).then(() => undefined);
  try {
    await ready;
  } catch (err) {
    ready = null;
    throw err;
  }
  return client(name);
}

export function isStatus(err: unknown, status: number): boolean {
  return err instanceof RestError && err.statusCode === status;
}

/** Runs a write whose expected failures (`statuses`) mean "not done" rather than an error. */
async function attempt(write: () => Promise<unknown>, ...statuses: number[]): Promise<boolean> {
  try {
    await write();
    return true;
  } catch (err) {
    if (statuses.some(status => isStatus(err, status))) {
      return false;
    }
    throw err;
  }
}

const NOT_FOUND = 404;
const CONFLICT = 409;
const STALE = 412;

async function findRow<T extends object>(
  partition: AuthPartition,
  rowKey: string
): Promise<TableEntityResult<T> | null> {
  try {
    return await (await table('Auth')).getEntity<T>(partition, rowKey);
  } catch (err) {
    if (isStatus(err, NOT_FOUND)) {
      return null;
    }
    throw err;
  }
}

async function listRows<T extends object>(partition: AuthPartition): Promise<TableEntityResult<T>[]> {
  const rows: TableEntityResult<T>[] = [];
  const query = (await table('Auth')).listEntities<T>({
    queryOptions: { filter: odata`PartitionKey eq ${partition}` },
  });
  for await (const row of query) {
    rows.push(row);
  }
  return rows;
}

/** Deletes a row; false when it was already gone. */
const deleteRow = async (partition: AuthPartition, rowKey: string) =>
  attempt(async () => (await table('Auth')).deleteEntity(partition, rowKey), NOT_FOUND);

/** Replaces a row only while its ETag is `version`; false when it changed or is gone. */
const replaceRow = async (entity: { partitionKey: string; rowKey: string }, version: string | undefined) =>
  attempt(
    async () => (await table('Auth')).updateEntity(entity, 'Replace', { etag: version ?? '*' }),
    NOT_FOUND,
    STALE
  );

/** Leaves optional properties out instead of writing them empty. */
const defined = <T extends object>(entity: T): T =>
  Object.fromEntries(Object.entries(entity).filter(([, value]) => value !== undefined)) as T;

// ---------------------------------------------------------------------------
// Access requests
// ---------------------------------------------------------------------------

interface RequestEntity {
  partitionKey: 'request';
  rowKey: string;
  requestId: string;
  name: string;
  deviceLabel: string;
  code: string;
  status: StoredRequestStatus;
  role?: string;
  decidedBy?: string;
  createdAt: string;
  expiresAt: string;
  ip: string;
}

const REQUEST_STATUSES: readonly StoredRequestStatus[] = ['pending', 'approved', 'rejected', 'consumed'];

function toRequest(row: TableEntityResult<RequestEntity>): StoredRequest {
  return defined({
    secretHash: row.rowKey ?? '',
    requestId: row.requestId,
    name: row.name,
    deviceLabel: row.deviceLabel,
    code: row.code,
    // An unreadable status never hands out a token.
    status: REQUEST_STATUSES.includes(row.status) ? row.status : 'rejected',
    role: isRole(row.role) ? row.role : undefined,
    decidedBy: row.decidedBy,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
    ip: row.ip ?? '',
    version: row.etag,
  });
}

function requestEntity(request: StoredRequest): RequestEntity {
  return defined({
    partitionKey: AUTH_PARTITIONS.request,
    rowKey: request.secretHash,
    requestId: request.requestId,
    name: request.name,
    deviceLabel: request.deviceLabel,
    code: request.code,
    status: request.status,
    role: request.role,
    decidedBy: request.decidedBy,
    createdAt: request.createdAt,
    expiresAt: request.expiresAt,
    ip: request.ip,
  });
}

export const requestRepo = (): RequestRepo => ({
  create: async request => attempt(async () => (await table('Auth')).createEntity(requestEntity(request)), CONFLICT),
  findBySecretHash: async secretHash => {
    const row = await findRow<RequestEntity>(AUTH_PARTITIONS.request, secretHash);
    return row ? toRequest(row) : null;
  },
  list: async () => (await listRows<RequestEntity>(AUTH_PARTITIONS.request)).map(toRequest),
  replace: async request => replaceRow(requestEntity(request), request.version),
  delete: async secretHash => {
    await deleteRow(AUTH_PARTITIONS.request, secretHash);
  },
});

// ---------------------------------------------------------------------------
// Devices
// ---------------------------------------------------------------------------

interface DeviceEntity {
  partitionKey: 'device';
  rowKey: string;
  deviceId: string;
  name: string;
  label: string;
  role: string;
  createdAt: string;
  approvedBy: string;
  lastSeenAt?: string;
}

function toDevice(row: TableEntityResult<DeviceEntity>): StoredDevice {
  return defined({
    tokenHash: row.rowKey ?? '',
    deviceId: row.deviceId,
    name: row.name,
    label: row.label,
    // A device stored without a valid role is never an admin.
    role: row.role === 'admin' ? 'admin' : 'user',
    createdAt: row.createdAt,
    approvedBy: row.approvedBy ?? '',
    lastSeenAt: row.lastSeenAt,
    version: row.etag,
  });
}

function deviceEntity(device: StoredDevice): DeviceEntity {
  return defined({
    partitionKey: AUTH_PARTITIONS.device,
    rowKey: device.tokenHash,
    deviceId: device.deviceId,
    name: device.name,
    label: device.label,
    role: device.role,
    createdAt: device.createdAt,
    approvedBy: device.approvedBy,
    lastSeenAt: device.lastSeenAt,
  });
}

export const deviceRepo = (): DeviceRepo => ({
  create: async device => {
    await (await table('Auth')).createEntity(deviceEntity(device));
  },
  list: async () => (await listRows<DeviceEntity>(AUTH_PARTITIONS.device)).map(toDevice),
  replace: async device => replaceRow(deviceEntity(device), device.version),
  delete: async tokenHash => deleteRow(AUTH_PARTITIONS.device, tokenHash),
});

/** The device behind a token hash (one point read), or null. */
export async function findDevice(tokenHash: string): Promise<StoredDevice | null> {
  const row = await findRow<DeviceEntity>(AUTH_PARTITIONS.device, tokenHash);
  return row ? toDevice(row) : null;
}

/** Writes `lastSeenAt` only (merge); a device revoked meanwhile stays gone. */
export async function touchDevice(tokenHash: string, at: string): Promise<void> {
  const entity = { partitionKey: AUTH_PARTITIONS.device, rowKey: tokenHash, lastSeenAt: at };
  await attempt(async () => (await table('Auth')).updateEntity(entity, 'Merge', { etag: '*' }), NOT_FOUND);
}

// ---------------------------------------------------------------------------
// Activity log
// ---------------------------------------------------------------------------

export interface StoredActivity extends ActivityEntry {
  expiresAt: string;
}

type LogEntity = StoredActivity & { partitionKey: 'log'; rowKey: string };

/** Far enough in the future that `MAX - time` keeps a fixed width; newest rows sort first in the partition. */
const MAX_TIME_MS = 9_999_999_999_999;
const TIME_DIGITS = 13;
const logKey = (entry: ActivityEntry) =>
  `${String(MAX_TIME_MS - Date.parse(entry.at)).padStart(TIME_DIGITS, '0')}_${entry.id}`;

export async function appendLog(entry: StoredActivity): Promise<void> {
  const entity: LogEntity = { ...entry, partitionKey: AUTH_PARTITIONS.log, rowKey: logKey(entry) };
  await (await table('Auth')).createEntity(entity);
}

/** Every stored activity line with its row key (unordered). */
export async function listLog(): Promise<(StoredActivity & { key: string })[]> {
  return (await listRows<LogEntity>(AUTH_PARTITIONS.log)).map(row => ({
    id: row.id,
    at: row.at,
    action: row.action,
    method: row.method,
    path: row.path,
    status: Number(row.status),
    name: row.name ?? '',
    deviceId: row.deviceId ?? '',
    label: row.label ?? '',
    ip: row.ip ?? '',
    userAgent: row.userAgent ?? '',
    expiresAt: row.expiresAt,
    key: row.rowKey ?? '',
  }));
}

export const deleteLog = async (key: string): Promise<boolean> => deleteRow(AUTH_PARTITIONS.log, key);
