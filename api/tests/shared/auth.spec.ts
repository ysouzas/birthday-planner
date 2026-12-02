import { describe, expect, it } from 'vitest';

import {
  ACCESS_CODE_ALPHABET,
  cleanName,
  formatAccessCode,
  isRole,
  normalizeAccessCode,
} from '../../src/shared/auth.js';

describe('access code', () => {
  it('has no look-alike characters', () => {
    for (const ch of '01OIL') {
      expect(ACCESS_CODE_ALPHABET).not.toContain(ch);
    }
  });

  it('is shown as XXXX-XXXX and read back the same', () => {
    expect(formatAccessCode('ABCDEFGH')).toBe('ABCD-EFGH');
    expect(normalizeAccessCode(' abcd-efgh ')).toBe('ABCDEFGH');
    expect(formatAccessCode('SHORT')).toBe('SHORT');
  });
});

describe('helpers', () => {
  it('knows the roles', () => {
    expect(isRole('admin')).toBe(true);
    expect(isRole('owner')).toBe(false);
  });

  it('cleans names', () => {
    expect(cleanName('  Guest   A ')).toBe('Guest A');
  });
});
