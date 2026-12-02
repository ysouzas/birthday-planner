import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { resetClock, setClock } from '../../src/lib/clock.js';
import { allow, resetThrottle, throttle } from '../../src/lib/rate-limit.js';

const MINUTE = 60_000;

describe('lib/rate-limit', () => {
  let clock = 0;

  beforeEach(() => {
    clock = Date.parse('2026-12-01T10:00:00.000Z');
    setClock(() => clock);
    resetThrottle();
  });

  afterEach(() => resetClock());

  const attempt = (...checks: Parameters<typeof throttle>) => {
    try {
      throttle(...checks);
      return 'ok';
    } catch (err) {
      return err as { status: number; code: string; headers: Record<string, string> };
    }
  };

  it('allows 5 requests per address per 15 minutes, then 429 with Retry-After', () => {
    for (let i = 0; i < 5; i++) {
      expect(attempt(['requestPerIp', 'a'], ['requestTotal', '*'])).toBe('ok');
    }
    clock += MINUTE;
    expect(attempt(['requestPerIp', 'a'], ['requestTotal', '*'])).toMatchObject({
      status: 429,
      code: 'rate-limited',
      headers: { 'Retry-After': String(14 * 60) },
    });
    expect(attempt(['requestPerIp', 'b'], ['requestTotal', '*'])).toBe('ok');
    clock += 14 * MINUTE;
    expect(attempt(['requestPerIp', 'a'], ['requestTotal', '*'])).toBe('ok');
  });

  it('caps everyone together at 20 requests per hour, and a refused call counts nowhere', () => {
    for (let i = 0; i < 20; i++) {
      expect(attempt(['requestPerIp', `ip-${i}`], ['requestTotal', '*'])).toBe('ok');
    }
    expect(attempt(['requestPerIp', 'fresh'], ['requestTotal', '*'])).toMatchObject({ status: 429 });
    clock += 60 * MINUTE;
    for (let i = 0; i < 5; i++) {
      expect(attempt(['requestPerIp', 'fresh'], ['requestTotal', '*'])).toBe('ok');
    }
  });

  it('allows one status call per second per request', () => {
    expect(attempt(['requestStatus', 'r1'])).toBe('ok');
    expect(attempt(['requestStatus', 'r1'])).toMatchObject({ status: 429, headers: { 'Retry-After': '1' } });
    expect(attempt(['requestStatus', 'r2'])).toBe('ok');
    clock += 1000;
    expect(attempt(['requestStatus', 'r1'])).toBe('ok');
  });

  it('allows 5 bootstrap attempts per address per hour', () => {
    for (let i = 0; i < 5; i++) {
      expect(attempt(['bootstrapPerIp', 'a'])).toBe('ok');
    }
    expect(attempt(['bootstrapPerIp', 'a'])).toMatchObject({ status: 429 });
  });

  it('caps bootstrap attempts from everyone together at 30 per hour', () => {
    for (let i = 0; i < 30; i++) {
      expect(attempt(['bootstrapPerIp', `ip-${i}`], ['bootstrapTotal', '*'])).toBe('ok');
    }
    expect(attempt(['bootstrapPerIp', 'fresh'], ['bootstrapTotal', '*'])).toMatchObject({ status: 429 });
  });

  it('answers allow() without throwing, counting only allowed calls', () => {
    for (let i = 0; i < 20; i++) {
      expect(allow(['anonymousLogPerIp', 'a'], ['anonymousLogTotal', '*'])).toBe(true);
    }
    expect(allow(['anonymousLogPerIp', 'a'], ['anonymousLogTotal', '*'])).toBe(false);
    expect(allow(['anonymousLogPerIp', 'b'], ['anonymousLogTotal', '*'])).toBe(true);
  });
});
