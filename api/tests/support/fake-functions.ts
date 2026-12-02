/**
 * Stand-in for `@azure/functions`, used with `vi.mock('@azure/functions', () => import('../support/fake-functions.js'))`.
 * `app.http(name, options)` only records the registration and `app.hook.preInvocation` records the hook, so a spec
 * can call the handler directly; `call()` runs it through the recorded hooks, like the host (the guard included).
 */
import { vi } from 'vitest';

import type { HttpFunctionOptions, HttpRequest, HttpResponseInit, InvocationContext } from '@azure/functions';

export const registrations = new Map<string, HttpFunctionOptions>();

/** What a preInvocation hook sees (the part the API uses). */
export interface FakeHookContext {
  invocationContext: { functionName: string; options: { trigger: { type: string } } };
  functionHandler: (...args: any[]) => unknown;
  inputs: unknown[];
}
export type FakePreHook = (context: FakeHookContext) => void | Promise<void>;

export const preInvocationHooks: FakePreHook[] = [];

export const app = {
  http: (name: string, options: HttpFunctionOptions) => {
    registrations.set(name, options);
  },
  hook: {
    preInvocation: (handler: FakePreHook) => {
      preInvocationHooks.push(handler);
      return { dispose: () => preInvocationHooks.splice(preInvocationHooks.indexOf(handler), 1) };
    },
  },
};

export interface FakeRequest {
  method?: string;
  params?: Record<string, string>;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: unknown;
  url?: string;
}

/** A minimal HttpRequest: method, url, params, query, headers.get and text(). A non-string body is sent as JSON. */
export function request({
  method = 'GET',
  params = {},
  query = {},
  headers = {},
  body,
  url = 'http://localhost/api/',
}: FakeRequest = {}): HttpRequest {
  const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  return {
    method,
    url,
    params,
    query: new URLSearchParams(query),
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

/** The URL the host would see for a registered route, `{name}` filled from params. */
function urlOf(options: HttpFunctionOptions, params: Record<string, string>): string {
  const route = (options.route ?? '').replace(/\{(\w+)\}/g, (_match, key: string) => params[key] ?? '');
  return `http://localhost/api/${route}`;
}

/** Calls a registered handler through the recorded preInvocation hooks and parses its JSON body. */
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
  const hookContext: FakeHookContext = {
    invocationContext: { functionName: name, options: { trigger: { type: 'httpTrigger' } } },
    functionHandler: reg.handler,
    inputs: [],
  };
  for (const hook of preInvocationHooks) {
    await hook(hookContext);
  }
  const ctx = context();
  const httpRequest = request({ ...req, method, url: req.url ?? urlOf(reg, req.params ?? {}) });
  const res = (await hookContext.functionHandler(httpRequest, ctx)) as HttpResponseInit;
  const raw = typeof res.body === 'string' ? res.body : undefined;
  return {
    status: res.status ?? 200,
    headers: (res.headers ?? {}) as Record<string, string>,
    body: raw ? JSON.parse(raw) : undefined,
    ctx,
  };
}
