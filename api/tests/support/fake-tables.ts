/**
 * In-memory stand-in for `@azure/data-tables`, used with
 * `vi.mock('@azure/data-tables', () => import('../support/fake-tables.js'))`.
 *
 * Only what lib/tables.ts calls is implemented, with the same failure codes as Table Storage:
 * createEntity → 409 on duplicate, getEntity / deleteEntity / updateEntity → 404 when missing,
 * updateEntity → 412 on a stale etag, submitTransaction → 400 over 100 actions or across partitions, and atomic:
 * the first failing action (409 create on an existing row, 404 update/delete of a missing one, 412 stale etag)
 * fails the whole transaction with its status and nothing is written. listEntities filters understand
 * `PartitionKey eq '…'` joined by `and` to string comparisons (`eq gt ge lt le`) on any column, compared like the
 * service compares strings (ordinal).
 */

type Entity = Record<string, unknown> & { partitionKey: string; rowKey: string };

interface StoredRow {
  entity: Entity;
  etag: string;
}

export class RestError extends Error {
  constructor(
    message: string,
    readonly statusCode: number
  ) {
    super(message);
    this.name = 'RestError';
  }
}

/** Table name → (`partitionKey|rowKey` → row). Shared by every client, survives between tests until reset. */
export const store = new Map<string, Map<string, StoredRow>>();

/** One-shot failures, by table and method: the next matching call throws this error. */
const failures: { table: string; method: string; error: Error }[] = [];

let etagCounter = 0;
const nextEtag = () => `W/"${++etagCounter}"`;
const key = (pk: string, rk: string) => `${pk}|${rk}`;

/** Empties every table and forgets pending failures. Keeps the tables themselves. */
export function resetStore(): void {
  for (const rows of store.values()) {
    rows.clear();
  }
  failures.length = 0;
  TableClient.transactions.length = 0;
}

/** Makes the next `method` call on `table` throw `error`. */
export function failNext(table: string, method: string, error: Error = new RestError('boom', 500)): void {
  failures.push({ table, method, error });
}

/** Raw rows of a table, as stored (no etag / metadata). */
export function rows(table: string): Entity[] {
  return [...(store.get(table)?.values() ?? [])].map(r => structuredClone(r.entity));
}

/** Writes a row directly, bypassing the client (seed data). */
export function seed(table: string, entity: Entity): void {
  rowsOf(table).set(key(entity.partitionKey, entity.rowKey), { entity: structuredClone(entity), etag: nextEtag() });
}

function rowsOf(table: string): Map<string, StoredRow> {
  let t = store.get(table);
  if (!t) {
    t = new Map();
    store.set(table, t);
  }
  return t;
}

/** Same shape as the SDK's tagged template: values are quoted, single quotes doubled. */
export function odata(strings: TemplateStringsArray, ...values: unknown[]): string {
  return strings.reduce((acc, s, i) => {
    if (i === 0) {
      return s;
    }
    const v = values[i - 1];
    const literal = typeof v === 'string' ? `'${v.replace(/'/g, "''")}'` : String(v);
    return acc + literal + s;
  }, '');
}

type Comparison = 'eq' | 'gt' | 'ge' | 'lt' | 'le';
interface Clause {
  column: string;
  op: Comparison;
  value: string;
}

const CLAUSE = /^(\w+) (eq|gt|ge|lt|le) '((?:[^']|'')*)'$/;

/**
 * `PartitionKey eq '…' and col op '…' …`. Every query of the API must stay inside one partition, so a filter that
 * does not start with `PartitionKey eq` is a bug (thrown, not answered).
 */
function parseFilter(filter: string): Clause[] {
  const clauses = filter.split(' and ').map(part => {
    const m = CLAUSE.exec(part.trim());
    if (!m) {
      throw new Error(`fake TableClient: unsupported filter ${filter}`);
    }
    return { column: m[1], op: m[2] as Comparison, value: m[3].replace(/''/g, "'") };
  });
  if (clauses[0]?.column !== 'PartitionKey' || clauses[0].op !== 'eq') {
    throw new Error(`fake TableClient: query outside one partition: ${filter}`);
  }
  return clauses;
}

/** The SDK names the system keys `partitionKey` / `rowKey` on entities. */
const SYSTEM_COLUMNS: Record<string, string> = { PartitionKey: 'partitionKey', RowKey: 'rowKey' };

function matches(entity: Entity, { column, op, value }: Clause): boolean {
  const raw = entity[SYSTEM_COLUMNS[column] ?? column];
  if (typeof raw !== 'string') {
    return false;
  }
  // Ordinal comparison, as the service compares string properties.
  const order = raw < value ? -1 : raw > value ? 1 : 0;
  return { eq: order === 0, gt: order > 0, ge: order >= 0, lt: order < 0, le: order <= 0 }[op];
}

export type TransactionAction =
  ['create' | 'delete', Entity] | ['update' | 'upsert', Entity, ('Merge' | 'Replace')?, { etag?: string }?];

/** One transaction action on a working copy of the rows; throws the status the service would answer. */
function applyAction(rows: Map<string, StoredRow>, k: string, action: TransactionAction): void {
  const [kind, entity] = action;
  const prev = rows.get(k);
  if (kind === 'create') {
    if (prev) {
      throw new RestError('EntityAlreadyExists', 409);
    }
    rows.set(k, { entity: clean(entity), etag: nextEtag() });
    return;
  }
  if (kind === 'delete') {
    if (!prev) {
      throw new RestError('ResourceNotFound', 404);
    }
    rows.delete(k);
    return;
  }
  const mode = action[2] ?? 'Merge';
  const etag = action[3]?.etag ?? '*';
  if (kind === 'update' && !prev) {
    throw new RestError('ResourceNotFound', 404);
  }
  if (kind === 'update' && prev && etag !== '*' && etag !== prev.etag) {
    throw new RestError('UpdateConditionNotSatisfied', 412);
  }
  const next = mode === 'Merge' && prev ? { ...prev.entity, ...clean(entity) } : clean(entity);
  rows.set(k, { entity: next, etag: nextEtag() });
}

/** Copy of the entity without the fields the SDK adds on reads. */
function clean(entity: Record<string, unknown>): Entity {
  const { etag: _etag, timestamp: _timestamp, ...rest } = entity;
  delete rest['odata.metadata'];
  return structuredClone(rest) as Entity;
}

export class TableClient {
  static readonly created: { connectionString: string; table: string; options: unknown }[] = [];

  static fromConnectionString(connectionString: string, table: string, options?: unknown): TableClient {
    TableClient.created.push({ connectionString, table, options });
    return new TableClient(table);
  }

  constructor(readonly tableName: string) {}

  private maybeFail(method: string): void {
    const i = failures.findIndex(f => f.table === this.tableName && f.method === method);
    if (i >= 0) {
      const [f] = failures.splice(i, 1);
      throw f.error;
    }
  }

  private get rows(): Map<string, StoredRow> {
    return rowsOf(this.tableName);
  }

  async createTable(): Promise<void> {
    this.maybeFail('createTable');
    rowsOf(this.tableName);
  }

  async createEntity(entity: Entity): Promise<void> {
    this.maybeFail('createEntity');
    const k = key(entity.partitionKey, entity.rowKey);
    if (this.rows.has(k)) {
      throw new RestError('EntityAlreadyExists', 409);
    }
    this.rows.set(k, { entity: clean(entity), etag: nextEtag() });
  }

  /** Calls made to `submitTransaction`, with their action counts (most recent last). */
  static readonly transactions: { table: string; size: number }[] = [];

  /**
   * Entity group transaction: `create`, `update` (Merge / Replace, optional etag), `upsert` and `delete`. Like the
   * service: at most 100 actions of one partition, one action per row (400 otherwise), atomic (the first failing
   * action fails the whole transaction with its status, nothing written).
   */
  async submitTransaction(actions: TransactionAction[]): Promise<void> {
    this.maybeFail('submitTransaction');
    TableClient.transactions.push({ table: this.tableName, size: actions.length });
    if (actions.length === 0 || actions.length > 100) {
      throw new RestError('InvalidInput', 400);
    }
    if (new Set(actions.map(([, e]) => e.partitionKey)).size > 1) {
      throw new RestError('CommandsInBatchActOnDifferentPartitions', 400);
    }
    const keys = actions.map(([, e]) => key(e.partitionKey, e.rowKey));
    if (new Set(keys).size !== keys.length) {
      throw new RestError('InvalidDuplicateRow', 400);
    }
    const next = new Map(this.rows);
    actions.forEach((action, i) => applyAction(next, keys[i], action));
    this.rows.clear();
    for (const [k, row] of next) {
      this.rows.set(k, row);
    }
  }

  async getEntity<T>(partitionKey: string, rowKey: string): Promise<T & Record<string, unknown>> {
    this.maybeFail('getEntity');
    const row = this.rows.get(key(partitionKey, rowKey));
    if (!row) {
      throw new RestError('ResourceNotFound', 404);
    }
    return {
      ...structuredClone(row.entity),
      etag: row.etag,
      timestamp: new Date().toISOString(),
      'odata.metadata': 'https://fake/$metadata#Table/@Element',
    } as unknown as T & Record<string, unknown>;
  }

  async upsertEntity(entity: Entity, mode: 'Merge' | 'Replace' = 'Merge'): Promise<void> {
    this.maybeFail('upsertEntity');
    const k = key(entity.partitionKey, entity.rowKey);
    const prev = this.rows.get(k);
    const next = mode === 'Merge' && prev ? { ...prev.entity, ...clean(entity) } : clean(entity);
    this.rows.set(k, { entity: next, etag: nextEtag() });
  }

  async updateEntity(entity: Entity, mode: 'Merge' | 'Replace' = 'Merge', options?: { etag?: string }): Promise<void> {
    this.maybeFail('updateEntity');
    const k = key(entity.partitionKey, entity.rowKey);
    const prev = this.rows.get(k);
    if (!prev) {
      throw new RestError('ResourceNotFound', 404);
    }
    if (options?.etag && options.etag !== '*' && options.etag !== prev.etag) {
      throw new RestError('UpdateConditionNotSatisfied', 412);
    }
    const next = mode === 'Merge' ? { ...prev.entity, ...clean(entity) } : clean(entity);
    this.rows.set(k, { entity: next, etag: nextEtag() });
  }

  async deleteEntity(partitionKey: string, rowKey: string): Promise<void> {
    this.maybeFail('deleteEntity');
    if (!this.rows.delete(key(partitionKey, rowKey))) {
      throw new RestError('ResourceNotFound', 404);
    }
  }

  listEntities<T>(options?: { queryOptions?: { filter?: string } }): AsyncIterableIterator<T> {
    this.maybeFail('listEntities');
    const filter = options?.queryOptions?.filter;
    const clauses = filter ? parseFilter(filter) : [];
    // Table Storage returns rows ordered by PartitionKey then RowKey; shuffle-ish (reverse) so callers must sort.
    const snapshot = [...this.rows.values()]
      .filter(r => clauses.every(clause => matches(r.entity, clause)))
      .reverse()
      .map(r => ({ ...structuredClone(r.entity), etag: r.etag }) as T);
    return (async function* () {
      yield* snapshot;
    })();
  }
}
