/**
 * Stand-in for `@azure/functions`, used with `vi.mock('@azure/functions', () => import('../support/fake-functions.js'))`.
 * `app.http(name, options)` only records the registration, so a spec can call the handler directly.
 */
import { vi } from 'vitest';

import type { HttpFunctionOptions, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';

export const registrations = new Map<string, HttpFunctionOptions>();

export const app = {
  http: (name: string, options: HttpFunctionOptions) => {
    registrations.set(name, options);
  },
};

export interface FakeRequest {
  method?: string;
  params?: Record<string, string>;
  headers?: Record<string, string>;
  body?: unknown;
}

/** A minimal HttpRequest: method, params, headers.get and text(). A non-string body is sent as JSON. */
export function request({ method = 'GET', params = {}, headers = {}, body }: FakeRequest = {}): HttpRequest {
  const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  return {
    method,
    params,
    headers: new Headers(headers),
    text: async () => text,
  } as unknown as HttpRequest;
}

export function context(): InvocationContext {
  return { error: vi.fn(), log: vi.fn(), warn: vi.fn() } as unknown as InvocationContext;
}

export interface CallResult {
  status: number;
  headers: Record<string, string>;
  /** Parsed JSON body, or undefined when there is none. */
  body: any;
  ctx: InvocationContext;
}

/** Calls a registered handler and parses its JSON body. */
export async function call(name: string, req: FakeRequest = {}): Promise<CallResult> {
  const reg = registrations.get(name);
  if (!reg) {
    throw new Error(`No handler registered as ${name}`);
  }
  const allowed = reg.methods ?? [];
  const method = req.method ?? 'GET';
  if (!allowed.includes(method as never)) {
    throw new Error(`${name} does not accept ${method}`);
  }
  const ctx = context();
  const res = (await reg.handler(request(req), ctx)) as HttpResponseInit;
  const raw = typeof res.body === 'string' ? res.body : undefined;
  return {
    status: res.status ?? 200,
    headers: (res.headers ?? {}) as Record<string, string>,
    body: raw ? JSON.parse(raw) : undefined,
    ctx,
  };
}
