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

  // Validation
  'field-too-many': { pt: '{field} pode ter no máximo {max} itens', en: '{field} can have at most {max} items' },
  'field-repeated': { pt: '{field} tem valores repetidos', en: '{field} has repeated values' },

  // Guests
  'guest-partner-invalid': {
    pt: 'Um casal são dois adultos diferentes da lista',
    en: 'A couple is two different adults on the list',
  },
  'guest-parents-staff': {
    pt: 'A equipe não tem pais na lista',
    en: 'The crew does not have parents on the list',
  },
  'guest-parent-invalid': {
    pt: 'O pai ou a mãe precisa ser outro adulto da lista',
    en: 'A parent must be another adult on the list',
  },
  'guest-parent-partner': {
    pt: 'O pai ou a mãe não pode ser também o par',
    en: 'A parent cannot also be the partner',
  },
  'guest-parent-cycle': {
    pt: 'Dois convidados não podem ser pais um do outro',
    en: "Two guests cannot be each other's parents",
  },
  'guest-group-invalid': {
    pt: 'Esta família não existe (pode ter sido excluída)',
    en: 'This family box does not exist (it may have been deleted)',
  },

  // Affinity families
  'group-link-invalid': {
    pt: 'Uma ligação une duas famílias diferentes',
    en: 'A line joins two different family boxes',
  },

  // Budgets
  'budget-tier-required': {
    pt: 'Um orçamento por pessoa precisa de pelo menos uma faixa de preço',
    en: 'A per-person budget needs at least one price tier',
  },
  'budget-tiers-repeated': {
    pt: 'Duas faixas de preço começam no mesmo número de adultos',
    en: 'Two price tiers start at the same number of adults',
  },
  'budget-fixed-amount-required': {
    pt: 'Um orçamento de preço fechado precisa do valor',
    en: 'A fixed-price budget needs its amount',
  },
  'budget-choose-required': {
    pt: 'Use "Escolher" para escolher um orçamento',
    en: 'Use "Choose" to pick a budget',
  },
  'budget-remainder-repeated': {
    pt: 'Só um pagamento pode ser "o que faltar"',
    en: 'Only one payment can be "whatever is left"',
  },

  // Import
  'import-not-object': {
    pt: 'Este arquivo não é uma exportação da Festa de 1 ano',
    en: 'This file is not a Birthday Planner export',
  },
  'import-schema-version': {
    pt: 'Esta versão de arquivo não é suportada: {version}',
    en: 'This file version is not supported: {version}',
  },
  'import-list-invalid': { pt: '{collection} precisa ser uma lista', en: '{collection} must be a list' },
  'import-too-many': { pt: '{collection} demais: no máximo {max}', en: 'Too many {collection}: at most {max}' },
  'import-duplicate-id': {
    pt: 'O id {id} aparece mais de uma vez em {collection}',
    en: 'The id {id} appears more than once in {collection}',
  },
  'import-partner-missing': {
    pt: 'Convidado {id}: o par {partnerId} não está no arquivo',
    en: 'Guest {id}: partner {partnerId} is not in the file',
  },
  'import-partner-not-mutual': {
    pt: 'Os convidados {id} e {partnerId} não apontam um para o outro como casal',
    en: 'Guests {id} and {partnerId} do not point at each other as partners',
  },
  'import-parent-invalid': {
    pt: 'Convidado {id}: o pai ou a mãe {parentId} precisa ser outro adulto do arquivo, nem o par nem um filho',
    en: 'Guest {id}: parent {parentId} must be another adult in the file, not the partner or a child',
  },
  'import-chosen-repeated': {
    pt: 'Mais de um orçamento escolhido em {category}',
    en: 'More than one chosen budget for {category}',
  },
  'import-parents-ignored': {
    pt: 'Convidado {id} é da equipe: os pais foram ignorados',
    en: 'Guest {id} is on the crew: its parents were ignored',
  },
  'import-table-ignored': {
    pt: 'Convidado {id}: a mesa {tableId} não está no arquivo, a fixação foi ignorada',
    en: 'Guest {id}: table {tableId} is not in the file, the pin was ignored',
  },
  'import-group-ignored': {
    pt: 'Convidado {id}: a família {groupId} não está no arquivo e foi ignorada',
    en: 'Guest {id}: family box {groupId} is not in the file, it was ignored',
  },
  'import-group-link-invalid': {
    pt: 'Família {id}: a ligação com {groupId} precisa apontar para outra família do arquivo',
    en: 'Family {id}: line to {groupId} must point at another family in the file',
  },
  'import-group-link-not-mutual': {
    pt: 'As famílias {id} e {groupId} não mostram a mesma ligação dos dois lados',
    en: 'Families {id} and {groupId} do not show the same line on both sides',
  },

  'doc-deleted': {
    pt: 'Este item foi excluído. Restaure-o da lixeira primeiro',
    en: 'This item was deleted. Restore it from the trash first',
  },
  'doc-busy': {
    pt: 'Outra pessoa está salvando o mesmo item. Tente de novo',
    en: 'Someone else is saving the same item. Try again',
  },
  'doc-too-large': { pt: 'Este item é grande demais para salvar', en: 'This item is too large to save' },
  'event-not-deletable': { pt: 'A festa em si não pode ser excluída', en: 'The event itself cannot be deleted' },
  'event-admin-only': {
    pt: 'Só um administrador muda as configurações da festa',
    en: 'Only an administrator can change the party settings',
  },
  'trash-not-found': { pt: 'Este item não está mais na lixeira', en: 'This item is no longer in the trash' },
  'import-invalid': {
    pt: 'O arquivo tem problemas: nada foi importado',
    en: 'The file has problems: nothing was imported',
  },
  'import-replace-empty': {
    pt: 'Um arquivo vazio não pode substituir os dados: nada foi importado',
    en: 'An empty file cannot replace the data: nothing was imported',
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
