import { Refusal } from '../app/errors.js';
import { apiErrorBody } from '../shared/errors.js';
import { isDocId } from '../shared/models.js';

import type { RefusalDetails, RefusalReason } from '../app/errors.js';
import type { ApiErrorCode, ApiErrorParams } from '../shared/errors.js';

import type { HttpHandler, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';

type HeaderMap = Record<string, string>;

const JSON_HEADERS: HeaderMap = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

export function json(status: number, body: unknown, headers: HeaderMap = {}): HttpResponseInit {
  return { status, headers: { ...JSON_HEADERS, ...headers }, body: JSON.stringify(body) };
}

export const noContent = (): HttpResponseInit => ({ status: 204, headers: { 'cache-control': 'no-store' } });

/** Error with a code: becomes `{ error, code, params? }` (see shared/errors.ts). */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    readonly params?: ApiErrorParams,
    readonly headers: HeaderMap = {}
  ) {
    super(code);
    this.name = 'HttpError';
  }
}

/** Stops the handler with an error response. */
export const fail = (status: number, code: ApiErrorCode, params?: ApiErrorParams, headers?: HeaderMap): never => {
  throw new HttpError(status, code, params, headers);
};

/** The error body of `code`; `extra` keys (an issue list) are added but never replace error / code / params. */
export const errorResponse = (
  status: number,
  code: ApiErrorCode,
  params?: ApiErrorParams,
  headers?: HeaderMap,
  extra?: RefusalDetails
) => json(status, { ...extra, ...apiErrorBody(code, params) }, headers);

const REFUSAL_STATUS: Record<RefusalReason, number> = {
  invalid: 400,
  forbidden: 403,
  'not-found': 404,
  conflict: 409,
};

/** Largest request body accepted (2 MB). */
export const MAX_BODY_BYTES = 2_000_000;

/**
 * The body as text. A declared Content-Length above the limit is refused before the body is read; bodies sent
 * without a length (chunked) are still checked after reading.
 */
async function readText(request: HttpRequest): Promise<string> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) {
    fail(413, 'body-too-large');
  }
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) {
    fail(413, 'body-too-large');
  }
  return text;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return fail(400, 'invalid-json-body');
  }
}

export const readJson = async (request: HttpRequest): Promise<unknown> => parseJson(await readText(request));

export function readObject(body: unknown): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    fail(400, 'body-not-object');
  }
  return body as Record<string, unknown>;
}

/** The JSON body, which must be an object. */
export const readBody = async (request: HttpRequest) => readObject(await readJson(request));

/** Like readBody, but a request sent without a body reads as `{}`. */
export async function readOptionalBody(request: HttpRequest): Promise<Record<string, unknown>> {
  const text = await readText(request);
  return text.trim() ? readObject(parseJson(text)) : {};
}

/** Route parameter, decoded (SWA may forward `%3A` without decoding it). */
export function param(request: HttpRequest, name: string): string {
  const raw = request.params[name] ?? '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** A route id: 1-64 of [A-Za-z0-9_-], else 400 `invalid-id` (never reaches Table Storage as a key). */
export function idParam(request: HttpRequest, name: string): string {
  const value = param(request, name);
  return isDocId(value) ? value : fail(400, 'invalid-id');
}

const MAX_IP_LENGTH = 64;

/** Approximate client address: the first one of x-forwarded-for (set by the Static Web App front end). */
export function clientIp(request: HttpRequest): string {
  const first = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  return first.slice(0, MAX_IP_LENGTH);
}

/** The answer for a thrown error: its code for ours, a 500 that hides the details for anything else. */
export function responseFor(err: unknown, context: InvocationContext): HttpResponseInit {
  if (err instanceof HttpError) {
    return errorResponse(err.status, err.code, err.params, err.headers);
  }
  if (err instanceof Refusal) {
    return errorResponse(REFUSAL_STATUS[err.reason], err.code, err.params, undefined, err.details);
  }
  context.error('Unhandled error', err);
  return errorResponse(500, 'server-error');
}

/** Error boundary for a handler: `HttpError` / `Refusal` become their error body, anything else a bare 500. */
export function handle(
  fn: (request: HttpRequest, context: InvocationContext) => Promise<HttpResponseInit>
): HttpHandler {
  return async (request, context) => {
    try {
      return await fn(request, context);
    } catch (err) {
      return responseFor(err, context);
    }
  };
}
