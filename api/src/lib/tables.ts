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
 *
 * `Guests`, `Budgets`, `Tasks`, `PartyTables`, `AffinityGroups` (PartitionKey = `EVENT_ID`, RowKey = doc id) and
 * `Meta` (same partition, RowKey `event` or `trash:<undoId>`). A doc row holds:
 * | `doc`            | the whole doc as JSON (id, eventId, updatedAt, updatedBy, deletedAt? included) |
 * | `updatedAt`      | the same ISO string, for the sync filter                                       |
 * | `deletedAt`      | optional, set on a tombstone                                                   |
 * | `fieldUpdatedAt` | optional JSON `{ field: { at, by, deviceId? } }` for the per-field merge        |
 * | `appliedOps`     | optional JSON list of the last opIds applied (replay guard)                    |
 * Rows imported straight into the tables have only the first three: they are read as they are.
 */
import { odata, RestError, TableClient } from '@azure/data-tables';

import { isRole } from '../shared/auth.js';
import { isPlainObject } from '../shared/guests.js';
import { isDocId } from '../shared/models.js';
import { EVENT_DOC_ID } from '../shared/sync.js';

import type { DeviceRepo, RequestRepo, StoredDevice, StoredRequest, StoredRequestStatus } from '../app/access/ports.js';
import type {
  Doc,
  DocRepo,
  DocRepos,
  EventRepo,
  FieldStamp,
  FieldStamps,
  StoredDoc,
  StoredTrash,
  TrashRepo,
} from '../app/docs/ports.js';
import type { ActivityEntry } from '../shared/auth.js';
import type { EventDoc } from '../shared/models.js';
import type { MutationTarget } from '../shared/sync.js';

import type { TableEntityResult, TransactionAction } from '@azure/data-tables';

/** Where each kind of doc lives; `Meta` holds the event row and the trash. */
const DOC_TABLES = {
  guest: 'Guests',
  budget: 'Budgets',
  task: 'Tasks',
  table: 'PartyTables',
  group: 'AffinityGroups',
} as const;
const META_TABLE = 'Meta';

const TABLES = ['Auth', ...Object.values(DOC_TABLES), META_TABLE] as const;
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

// ---------------------------------------------------------------------------
// Documents (Guests, Budgets, Tasks, PartyTables, AffinityGroups, and the event row in Meta)
// ---------------------------------------------------------------------------

export const DEFAULT_EVENT_ID = 'party-1';

/** The partition of every doc row (`EVENT_ID` app setting); refused when it could not be a key. */
export function eventPartition(): string {
  const value = process.env['EVENT_ID'] || DEFAULT_EVENT_ID;
  if (!isDocId(value)) {
    throw new Error('EVENT_ID must be 1 to 64 of [A-Za-z0-9_-].');
  }
  return value;
}

type DocEntity = {
  partitionKey: string;
  rowKey: string;
  doc: string;
  updatedAt: string;
  deletedAt?: string;
  fieldUpdatedAt?: string;
  appliedOps?: string;
};

/** A transaction holds at most 100 actions and 4 MB; the size margin leaves room for the batch envelope. */
const MAX_TRANSACTION_ACTIONS = 100;
const MAX_TRANSACTION_CHARS = 1_500_000;

function parseText(text: unknown): unknown {
  if (typeof text !== 'string') {
    return undefined;
  }
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function readStamp(value: unknown): FieldStamp | null {
  if (!isPlainObject(value) || typeof value['at'] !== 'string' || typeof value['by'] !== 'string') {
    return null;
  }
  const deviceId = value['deviceId'];
  return { at: value['at'], by: value['by'], ...(typeof deviceId === 'string' && { deviceId }) };
}

/** The `fieldUpdatedAt` column; null when the row has none (or it cannot be read), so every field counts as old. */
function readStamps(raw: unknown): FieldStamps | null {
  const parsed = parseText(raw);
  if (!isPlainObject(parsed)) {
    return null;
  }
  const stamps = new Map<string, FieldStamp>();
  for (const [field, value] of Object.entries(parsed)) {
    const stamp = readStamp(value);
    if (stamp) {
      stamps.set(field, stamp);
    }
  }
  return stamps;
}

function readOps(raw: unknown): string[] {
  const parsed = parseText(raw);
  return Array.isArray(parsed) ? parsed.filter((op): op is string => typeof op === 'string') : [];
}

/** The row as a stored doc; null when its `doc` column is not a JSON object (never served half-read). */
function toStoredDoc<T extends Doc>(row: TableEntityResult<DocEntity>): StoredDoc<T> | null {
  const parsed = parseText(row.doc);
  if (!isPlainObject(parsed) || !row.rowKey) {
    return null;
  }
  const deletedAt = typeof row.deletedAt === 'string' && row.deletedAt ? { deletedAt: row.deletedAt } : {};
  // The adapter boundary: the row holds what the API wrote (or the import, in the same layout).
  const doc = { ...parsed, id: row.rowKey, ...deletedAt } as unknown as T;
  return { doc, stamps: readStamps(row.fieldUpdatedAt), appliedOps: readOps(row.appliedOps), version: row.etag };
}

function docEntity(partition: string, rowKey: string, stored: StoredDoc): DocEntity {
  return defined({
    partitionKey: partition,
    rowKey,
    doc: JSON.stringify(stored.doc),
    updatedAt: stored.doc.updatedAt,
    deletedAt: stored.doc.deletedAt,
    fieldUpdatedAt: stored.stamps ? JSON.stringify(Object.fromEntries(stored.stamps)) : undefined,
    appliedOps: stored.appliedOps.length > 0 ? JSON.stringify(stored.appliedOps) : undefined,
  });
}

/** Create without a version, replace by version otherwise (Replace drops columns left out, such as deletedAt). */
function writeAction(entity: DocEntity, version: string | undefined): TransactionAction {
  return version === undefined ? ['create', entity] : ['update', entity, 'Replace', { etag: version }];
}

/** Groups actions into transactions under the count and size limits. */
function chunked(actions: readonly TransactionAction[]): TransactionAction[][] {
  const chunks: TransactionAction[][] = [];
  let current: TransactionAction[] = [];
  let chars = 0;
  for (const action of actions) {
    const size = JSON.stringify(action[1]).length;
    if (current.length > 0 && (current.length >= MAX_TRANSACTION_ACTIONS || chars + size > MAX_TRANSACTION_CHARS)) {
      chunks.push(current);
      current = [];
      chars = 0;
    }
    current.push(action);
    chars += size;
  }
  return current.length > 0 ? [...chunks, current] : chunks;
}

/** Runs the actions as transactions; false (and the rest skipped) when one finds a row existing, changed or gone. */
async function commit(name: TableName, actions: readonly TransactionAction[]): Promise<boolean> {
  const client = await table(name);
  for (const chunk of chunked(actions)) {
    if (!(await attempt(async () => client.submitTransaction(chunk), CONFLICT, NOT_FOUND, STALE))) {
      return false;
    }
  }
  return true;
}

async function getDocRow<T extends Doc>(name: TableName, rowKey: string): Promise<StoredDoc<T> | null> {
  try {
    return toStoredDoc<T>(await (await table(name)).getEntity<DocEntity>(eventPartition(), rowKey));
  } catch (err) {
    if (isStatus(err, NOT_FOUND)) {
      return null;
    }
    throw err;
  }
}

async function queryDocRows<T extends Doc>(name: TableName, filter: string): Promise<StoredDoc<T>[]> {
  const docs: StoredDoc<T>[] = [];
  for await (const row of (await table(name)).listEntities<DocEntity>({ queryOptions: { filter } })) {
    const stored = toStoredDoc<T>(row);
    if (stored) {
      docs.push(stored);
    }
  }
  return docs;
}

function docRepo<T extends Doc>(name: TableName): DocRepo<T> {
  return {
    get: async id => getDocRow<T>(name, id),
    listChangedSince: async since =>
      queryDocRows<T>(name, odata`PartitionKey eq ${eventPartition()} and updatedAt gt ${since}`),
    listAll: async () => queryDocRows<T>(name, odata`PartitionKey eq ${eventPartition()}`),
    write: async docs => {
      const partition = eventPartition();
      return commit(
        name,
        docs.map(stored => writeAction(docEntity(partition, stored.doc.id, stored), stored.version))
      );
    },
    delete: async id => attempt(async () => (await table(name)).deleteEntity(eventPartition(), id), NOT_FOUND),
  };
}

export const docRepos = (): DocRepos => ({
  guest: docRepo(DOC_TABLES.guest),
  budget: docRepo(DOC_TABLES.budget),
  task: docRepo(DOC_TABLES.task),
  table: docRepo(DOC_TABLES.table),
  group: docRepo(DOC_TABLES.group),
});

/** The event row: `Meta` / `event`, the same columns as any doc row. */
export const eventRepo = (): EventRepo => ({
  get: async () => getDocRow<EventDoc>(META_TABLE, EVENT_DOC_ID),
  write: async stored =>
    commit(META_TABLE, [writeAction(docEntity(eventPartition(), EVENT_DOC_ID, stored), stored.version)]),
});

// ---------------------------------------------------------------------------
// Trash (`Meta` / `trash:<undoId>`)
// ---------------------------------------------------------------------------

const TRASH_PREFIX = 'trash:';
/** The first key after every `trash:` key (a semicolon follows the colon), so a range query reads only trash. */
const TRASH_END = 'trash;';
const TRASH_TARGETS: readonly MutationTarget[] = ['guest', 'budget', 'task', 'table', 'group'];

type TrashEntity = {
  partitionKey: string;
  rowKey: string;
  undoId: string;
  target: string;
  docId: string;
  label: string;
  deletedAt: string;
  deletedBy: string;
  expiresAt: string;
  doc: string;
  unlinkedIds?: string;
};

function toTrash(row: TableEntityResult<TrashEntity>): StoredTrash | null {
  const doc = parseText(row.doc);
  const target = TRASH_TARGETS.find(candidate => candidate === row.target);
  if (!isPlainObject(doc) || !target || !isDocId(row.docId) || typeof row.expiresAt !== 'string') {
    return null;
  }
  const unlinked = parseText(row.unlinkedIds);
  return {
    undoId: row.undoId,
    target,
    docId: row.docId,
    label: row.label ?? '',
    deletedAt: row.deletedAt,
    deletedBy: row.deletedBy ?? '',
    expiresAt: row.expiresAt,
    doc: doc as unknown as StoredTrash['doc'],
    unlinkedIds: Array.isArray(unlinked) ? unlinked.filter(isDocId) : [],
  };
}

function trashEntity(partition: string, entry: StoredTrash): TrashEntity {
  return defined({
    partitionKey: partition,
    rowKey: `${TRASH_PREFIX}${entry.undoId}`,
    undoId: entry.undoId,
    target: entry.target,
    docId: entry.docId,
    label: entry.label,
    deletedAt: entry.deletedAt,
    deletedBy: entry.deletedBy,
    expiresAt: entry.expiresAt,
    doc: JSON.stringify(entry.doc),
    unlinkedIds: entry.unlinkedIds.length > 0 ? JSON.stringify(entry.unlinkedIds) : undefined,
  });
}

const trashKey = (undoId: string) => `${TRASH_PREFIX}${undoId}`;

export const trashRepo = (): TrashRepo => ({
  create: async entries => {
    const partition = eventPartition();
    const actions = entries.map((entry): TransactionAction => ['create', trashEntity(partition, entry)]);
    if (!(await commit(META_TABLE, actions))) {
      throw new Error('trash: an undo id was used twice');
    }
  },
  get: async undoId => {
    try {
      return toTrash(await (await table(META_TABLE)).getEntity<TrashEntity>(eventPartition(), trashKey(undoId)));
    } catch (err) {
      if (isStatus(err, NOT_FOUND)) {
        return null;
      }
      throw err;
    }
  },
  list: async () => {
    const filter = odata`PartitionKey eq ${eventPartition()} and RowKey ge ${TRASH_PREFIX} and RowKey lt ${TRASH_END}`;
    const entries: StoredTrash[] = [];
    for await (const row of (await table(META_TABLE)).listEntities<TrashEntity>({ queryOptions: { filter } })) {
      const entry = toTrash(row);
      if (entry) {
        entries.push(entry);
      }
    }
    return entries;
  },
  delete: async undoId =>
    attempt(async () => (await table(META_TABLE)).deleteEntity(eventPartition(), trashKey(undoId)), NOT_FOUND),
});
