import { HttpClient } from '@angular/common/http';
import { inject, Service } from '@angular/core';

import { firstValueFrom, map, timeout } from 'rxjs';

import { DOC_KINDS } from '@shared/models';

import { API_BASE } from './api-client';

import type { MutationOp, MutationsResponse, SyncResponse } from '@shared/sync';

/** A sync call that takes longer is treated as no connection (a stalled mobile network). */
export const SYNC_TIMEOUT_MS = 30_000;

/** The API answered 2xx with something that is not the contract (a proxy page, an older deploy). */
export class MalformedAnswerError extends Error {
  constructor(route: string) {
    super(`Unexpected answer from ${route}`);
    this.name = 'MalformedAnswerError';
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

function isSyncResponse(value: unknown): value is SyncResponse {
  if (!isObject(value) || typeof value['cursor'] !== 'string' || typeof value['full'] !== 'boolean') {
    return false;
  }
  const docs = value['docs'];
  return isObject(docs) && DOC_KINDS.every(kind => Array.isArray(docs[kind]));
}

function isMutationsResponse(value: unknown): value is MutationsResponse {
  return isObject(value) && Array.isArray(value['results']);
}

/**
 * The two sync routes (`api/src/shared/sync.ts`), thin over HttpClient: the token comes from `tokenInterceptor`,
 * failures stay `HttpErrorResponse` (or a timeout) for `Sync` to classify.
 */
@Service()
export class SyncApi {
  private readonly http = inject(HttpClient);

  /**
   * `GET /api/sync?since=`: what changed after `since`, or everything when null. `low` for the timer-driven poll
   * that nobody waits for (fetch priority, honoured since Safari 17.2), so a tap that fetches at the same moment goes
   * first; every other pull keeps the default.
   */
  pull(since: string | null, priority?: RequestPriority): Promise<SyncResponse> {
    const route = `${API_BASE}/sync`;
    const params: Record<string, string> = since ? { since } : {};
    return firstValueFrom(
      this.http.get<unknown>(route, { params, ...(priority && { priority }) }).pipe(
        timeout(SYNC_TIMEOUT_MS),
        map(body => checked(body, isSyncResponse, route))
      )
    );
  }

  /** `POST /api/mutations`: one ordered chunk of the queue (at most `MAX_MUTATION_OPS`). */
  push(ops: readonly MutationOp[]): Promise<MutationsResponse> {
    const route = `${API_BASE}/mutations`;
    return firstValueFrom(
      this.http.post<unknown>(route, { ops }).pipe(
        timeout(SYNC_TIMEOUT_MS),
        map(body => checked(body, isMutationsResponse, route))
      )
    );
  }
}

function checked<T>(body: unknown, guard: (value: unknown) => value is T, route: string): T {
  if (!guard(body)) {
    throw new MalformedAnswerError(route);
  }
  return body;
}
