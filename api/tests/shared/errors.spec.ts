import { describe, expect, it } from 'vitest';

import { apiErrorBody, readApiErrorBody } from '../../src/shared/errors.js';

describe('api errors', () => {
  it('fills the English text from params', () => {
    expect(apiErrorBody('field-too-long', { field: 'name', max: 60 })).toEqual({
      error: 'name must have at most 60 characters',
      code: 'field-too-long',
      params: { field: 'name', max: 60 },
    });
  });

  it('reads back only real error bodies', () => {
    expect(readApiErrorBody(apiErrorBody('unauthorized'))?.code).toBe('unauthorized');
    expect(readApiErrorBody({ error: 'x', code: 'nope' })).toBeUndefined();
    expect(readApiErrorBody('text')).toBeUndefined();
  });
});
