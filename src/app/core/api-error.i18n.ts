import { HttpErrorResponse } from '@angular/common/http';

import { formatApiError, readApiErrorBody } from '@shared/errors';

import type { Lang } from './i18n';
import type { ApiErrorCode, Issue } from '@shared/errors';

/**
 * Every API error code in both languages. Typed against `API_ERRORS`, so a code added to the API without its text
 * here does not compile. `{name}` placeholders come from the error's params.
 */
export const API_ERROR_TEXT: Record<ApiErrorCode, Record<Lang, string>> = {
  'server-error': { pt: 'Erro no servidor. Tente de novo.', en: 'Server error. Please try again.' },
  'invalid-json-body': { pt: 'O pedido enviado não é um JSON válido', en: 'Request body is not valid JSON' },
  'body-too-large': { pt: 'O pedido enviado é grande demais', en: 'Request body is too large' },
  'body-not-object': { pt: 'O pedido enviado deve ser um objeto JSON', en: 'The body must be a JSON object' },
  'invalid-id': {
    pt: 'Id inválido: use de 1 a 64 letras, números, - ou _',
    en: 'Invalid id: use 1 to 64 letters, digits, - or _',
  },
  'rate-limited': {
    pt: 'Muitas tentativas. Espere um pouco e tente de novo',
    en: 'Too many attempts. Wait a little and try again',
  },
  'field-invalid': { pt: 'Valor ausente ou inválido: {field}', en: 'Missing or invalid value: {field}' },
  'field-too-long': {
    pt: '{field} deve ter no máximo {max} caracteres',
    en: '{field} must have at most {max} characters',
  },

  unauthorized: {
    pt: 'Este aparelho não tem acesso. Peça acesso de novo',
    en: 'This device has no access. Ask for access again',
  },
  'admin-only': { pt: 'Só um administrador pode fazer isso', en: 'Only an administrator can do this' },
  'name-required': { pt: 'Informe o seu nome', en: 'Enter your name' },
  'device-label-required': { pt: 'Informe um nome para este aparelho', en: 'Enter a name for this device' },
  'invalid-request-secret': { pt: 'Pedido de acesso inválido', en: 'Invalid access request' },
  'request-not-found': {
    pt: 'Pedido de acesso não encontrado ou já resolvido',
    en: 'Access request not found or already handled',
  },
  'request-not-pending': {
    pt: 'Este pedido de acesso não está mais aguardando',
    en: 'This access request is no longer waiting',
  },
  'invalid-admin-key': { pt: 'Chave de administrador errada', en: 'Wrong administrator key' },
  'bootstrap-closed': {
    pt: 'Já existe um administrador. Peça acesso',
    en: 'There is already an administrator. Ask for access instead',
  },
  'device-not-found': { pt: 'Aparelho não encontrado', en: 'Device not found' },
  'last-admin': { pt: 'Mantenha pelo menos um aparelho administrador', en: 'Keep at least one administrator device' },

  'doc-not-found': { pt: 'Não encontrado', en: 'Not found' },
  conflict: {
    pt: 'Outra pessoa mudou o mesmo campo. Escolha qual valor manter',
    en: 'Someone else changed the same field. Choose which value to keep',
  },
};

/** Shown when the call never reached the API (offline, DNS, CORS, aborted). */
export const NETWORK_ERROR_TEXT: Record<Lang, string> = {
  pt: 'Sem conexão. Confira a internet e tente de novo',
  en: 'No connection. Check the internet and try again',
};

/** An API error code in the given language, placeholders filled in. */
export function translateApiError(issue: Issue, lang: Lang): string {
  return formatApiError(API_ERROR_TEXT[issue.code][lang], issue.params);
}

/** A failed call as the screen needs it: what went wrong (to pick a field or a flow) and the text to show. */
export interface ApiFailure {
  /** `network`: never reached the API. `unknown`: answered without our error body (proxy page, crash). */
  code: ApiErrorCode | 'network' | 'unknown';
  status: number;
  message: string;
}

/** Turns anything a call threw into a translated message; never exposes raw server text. */
export function describeApiError(error: unknown, lang: Lang): ApiFailure {
  if (!(error instanceof HttpErrorResponse)) {
    return { code: 'unknown', status: -1, message: API_ERROR_TEXT['server-error'][lang] };
  }
  if (error.status === 0) {
    return { code: 'network', status: 0, message: NETWORK_ERROR_TEXT[lang] };
  }
  const body = readApiErrorBody(error.error);
  if (!body) {
    return { code: 'unknown', status: error.status, message: API_ERROR_TEXT['server-error'][lang] };
  }
  return { code: body.code, status: error.status, message: translateApiError(body, lang) };
}
