import { HttpErrorResponse } from '@angular/common/http';

import { API_ERROR_TEXT, describeApiError, NETWORK_ERROR_TEXT, translateApiError } from '@core/api-error.i18n';
import { API_ERRORS, apiErrorBody } from '@shared/errors';

import type { ApiErrorCode } from '@shared/errors';

const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

describe('API error texts', () => {
  const codes = Object.keys(API_ERRORS) as ApiErrorCode[];

  it.each(codes)('%s has Portuguese and English with the same placeholders as the API', code => {
    const text = API_ERROR_TEXT[code];
    expect(text.pt.trim()).not.toBe('');
    expect(text.en.trim()).not.toBe('');
    expect(placeholders(text.pt)).toEqual(placeholders(API_ERRORS[code]));
    expect(placeholders(text.en)).toEqual(placeholders(API_ERRORS[code]));
  });

  it('has no text for a code the API does not know', () => {
    expect(Object.keys(API_ERROR_TEXT).sort()).toEqual([...codes].sort());
  });

  it('fills in params', () => {
    expect(translateApiError({ code: 'field-too-long', params: { field: 'name', max: 60 } }, 'pt')).toBe(
      'name deve ter no máximo 60 caracteres'
    );
  });
});

describe('describeApiError', () => {
  it('translates an API error body by its code', () => {
    const error = new HttpErrorResponse({ status: 429, error: apiErrorBody('rate-limited') });
    expect(describeApiError(error, 'pt')).toEqual({
      code: 'rate-limited',
      status: 429,
      message: 'Muitas tentativas. Espere um pouco e tente de novo',
    });
  });

  it('has its own message when the API was never reached', () => {
    const error = new HttpErrorResponse({ status: 0, error: new ProgressEvent('error') });
    expect(describeApiError(error, 'en')).toMatchObject({ code: 'network', message: NETWORK_ERROR_TEXT.en });
  });

  it('never shows a body that is not ours', () => {
    const error = new HttpErrorResponse({ status: 502, error: '<html>Bad gateway</html>' });
    expect(describeApiError(error, 'en')).toMatchObject({
      code: 'unknown',
      message: API_ERROR_TEXT['server-error'].en,
    });
    expect(describeApiError(new Error('boom'), 'pt').code).toBe('unknown');
  });
});
