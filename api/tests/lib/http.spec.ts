import { describe, expect, it } from 'vitest';

import { refuse } from '../../src/app/errors.js';
import {
  clientIp,
  fail,
  handle,
  idParam,
  MAX_BODY_BYTES,
  param,
  readBody,
  readJson,
  readOptionalBody,
} from '../../src/lib/http.js';
import { context, request } from '../support/fake-functions.js';

const bodyOf = (res: { body?: unknown }) => JSON.parse(String(res.body));

describe('lib/http', () => {
  it('reads a JSON object body', async () => {
    expect(await readBody(request({ body: { a: 1 } }))).toEqual({ a: 1 });
  });

  it('refuses invalid JSON, non-objects and an empty body', async () => {
    await expect(readJson(request({ body: '{oops' }))).rejects.toMatchObject({
      status: 400,
      code: 'invalid-json-body',
    });
    await expect(readJson(request())).rejects.toMatchObject({ code: 'invalid-json-body' });
    await expect(readBody(request({ body: [1] }))).rejects.toMatchObject({ status: 400, code: 'body-not-object' });
    await expect(readBody(request({ body: 'null' }))).rejects.toMatchObject({ code: 'body-not-object' });
  });

  it('reads a missing optional body as {}', async () => {
    expect(await readOptionalBody(request())).toEqual({});
    expect(await readOptionalBody(request({ body: { role: 'admin' } }))).toEqual({ role: 'admin' });
    await expect(readOptionalBody(request({ body: '[' }))).rejects.toMatchObject({ code: 'invalid-json-body' });
  });

  it('refuses bodies over 2 MB, declared or read', async () => {
    const declared = request({ headers: { 'content-length': String(MAX_BODY_BYTES + 1) }, body: {} });
    await expect(readJson(declared)).rejects.toMatchObject({ status: 413, code: 'body-too-large' });
    const big = request({ body: JSON.stringify({ text: 'x'.repeat(MAX_BODY_BYTES) }) });
    await expect(readJson(big)).rejects.toMatchObject({ status: 413, code: 'body-too-large' });
  });

  it('decodes route params and checks ids', () => {
    const req = request({ params: { id: 'a%3Ab', bad: '%E0%A4%A', ok: 'abc-123_X' } });
    expect(param(req, 'id')).toBe('a:b');
    expect(param(req, 'bad')).toBe('%E0%A4%A');
    expect(param(req, 'missing')).toBe('');
    expect(idParam(req, 'ok')).toBe('abc-123_X');
    expect(() => idParam(req, 'id')).toThrow(expect.objectContaining({ status: 400, code: 'invalid-id' }));
  });

  it('takes the first x-forwarded-for address', () => {
    expect(clientIp(request({ headers: { 'x-forwarded-for': ' 198.51.100.1 , 10.0.0.1' } }))).toBe('198.51.100.1');
    expect(clientIp(request())).toBe('');
  });

  it('turns errors into the API error shape, hiding unexpected ones', async () => {
    const ctx = context();
    const httpError = await handle(async () => fail(429, 'rate-limited', { seconds: 3 }, { 'Retry-After': '3' }))(
      request(),
      ctx
    );
    expect(httpError.status).toBe(429);
    expect(httpError.headers).toMatchObject({ 'Retry-After': '3', 'cache-control': 'no-store' });
    expect(bodyOf(httpError)).toMatchObject({ code: 'rate-limited', params: { seconds: 3 } });

    const refusals = [
      ['invalid', 400],
      ['forbidden', 403],
      ['not-found', 404],
      ['conflict', 409],
    ] as const;
    for (const [reason, status] of refusals) {
      const res = await handle(async () => refuse(reason, 'last-admin'))(request(), ctx);
      expect(res.status).toBe(status);
    }

    const crash = await handle(async () => {
      throw new Error('secret detail in a stack');
    })(request(), ctx);
    expect(crash.status).toBe(500);
    expect(bodyOf(crash)).toEqual({ error: 'Server error. Please try again.', code: 'server-error' });
    expect(String(crash.body)).not.toContain('secret detail');
    expect(ctx.error).toHaveBeenCalled();
  });
});
