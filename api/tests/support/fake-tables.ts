/**
 * In-memory stand-in for `@azure/data-tables`, used with
 * `vi.mock('@azure/data-tables', () => import('../support/fake-tables.js'))`.
 *
 * Only what lib/tables.ts calls is implemented, with the same failure codes as Table Storage:
 * createEntity → 409 on duplicate, getEntity / deleteEntity / updateEntity → 404 when missing,
 * updateEntity → 412 on a stale etag, submitTransaction → 400 over 100 actions or across partitions,
 * 409 (nothing written) when any row exists.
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
   * Entity group transaction, `create` actions only. Like the service: at most 100 actions of one partition
   * (400 otherwise), atomic (one existing key → 409 and nothing written).
   */
  async submitTransaction(actions: [string, Entity][]): Promise<void> {
    this.maybeFail('submitTransaction');
    TableClient.transactions.push({ table: this.tableName, size: actions.length });
    if (actions.length === 0 || actions.length > 100) {
      throw new RestError('InvalidInput', 400);
    }
    if (new Set(actions.map(([, e]) => e.partitionKey)).size > 1) {
      throw new RestError('CommandsInBatchActOnDifferentPartitions', 400);
    }
    const keys = actions.map(([kind, e]) => {
      if (kind !== 'create') {
        throw new Error(`fake TableClient: unsupported transaction action ${kind}`);
      }
      return key(e.partitionKey, e.rowKey);
    });
    if (new Set(keys).size !== keys.length) {
      throw new RestError('InvalidDuplicateRow', 400);
    }
    if (keys.some(k => this.rows.has(k))) {
      throw new RestError('EntityAlreadyExists', 409);
    }
    actions.forEach(([, e], i) => this.rows.set(keys[i], { entity: clean(e), etag: nextEtag() }));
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
    let partition: string | null = null;
    if (filter) {
      const m = /^PartitionKey eq '((?:[^']|'')*)'$/.exec(filter);
      if (!m) {
        throw new Error(`fake TableClient: unsupported filter ${filter}`);
      }
      partition = m[1].replace(/''/g, "'");
    }
    // Table Storage returns rows ordered by PartitionKey then RowKey; shuffle-ish (reverse) so callers must sort.
    const snapshot = [...this.rows.values()]
      .filter(r => partition === null || r.entity.partitionKey === partition)
      .reverse()
      .map(r => ({ ...structuredClone(r.entity), etag: r.etag }) as T);
    return (async function* () {
      yield* snapshot;
    })();
  }
}
