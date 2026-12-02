/**
 * Every message the API can answer with, by code, with its English text. The API sends `{ error, code, params? }`:
 * `error` is the English text filled in, `code` + `params` let the app show it in the device language (the app's
 * `core/api-error.i18n.ts` holds the translations, typed against these codes). `{name}` placeholders come from
 * `params`. Add a code here and its pt/en text in the app in the same change.
 *
 * This file imports nothing: it is compiled by both the API and the app (`@shared/errors`).
 */
export const API_ERRORS = {
  // Generic
  'server-error': 'Server error. Please try again.',
  'invalid-json-body': 'Request body is not valid JSON',
  'body-too-large': 'Request body is too large',
  'body-not-object': 'The body must be a JSON object',
  'invalid-id': 'Invalid id: use 1 to 64 letters, digits, - or _',
  'rate-limited': 'Too many attempts. Wait a little and try again',
  'field-invalid': 'Missing or invalid value: {field}',
  'field-too-long': '{field} must have at most {max} characters',

  // Access
  unauthorized: 'This device has no access. Ask for access again',
  'admin-only': 'Only an administrator can do this',
  'name-required': 'Enter your name',
  'device-label-required': 'Enter a name for this device',
  'invalid-request-secret': 'Invalid access request',
  'request-not-found': 'Access request not found or already handled',
  'request-not-pending': 'This access request is no longer waiting',
  'invalid-admin-key': 'Wrong administrator key',
  'bootstrap-closed': 'There is already an administrator. Ask for access instead',
  'device-not-found': 'Device not found',
  'last-admin': 'Keep at least one administrator device',

  // Documents
  'doc-not-found': 'Not found',
  conflict: 'Someone else changed the same field. Choose which value to keep',

  // Validation
  'field-too-many': '{field} can have at most {max} items',
  'field-repeated': '{field} has repeated values',

  // Guests
  'guest-partner-invalid': 'A couple is two different adults on the list',
  'guest-parents-staff': 'The crew does not have parents on the list',
  'guest-parent-invalid': 'A parent must be another adult on the list',
  'guest-parent-partner': 'A parent cannot also be the partner',
  'guest-parent-cycle': "Two guests cannot be each other's parents",
  'guest-group-invalid': 'This family box does not exist (it may have been deleted)',

  // Affinity families
  'group-link-invalid': 'A line joins two different family boxes',

  // Budgets
  'budget-tier-required': 'A per-person budget needs at least one price tier',
  'budget-tiers-repeated': 'Two price tiers start at the same number of adults',
  'budget-fixed-amount-required': 'A fixed-price budget needs its amount',
  'budget-choose-required': 'Use "Choose" to pick a budget',
  'budget-remainder-repeated': 'Only one payment can be "whatever is left"',

  // Import
  'import-not-object': 'This file is not a Birthday Planner export',
  'import-schema-version': 'This file version is not supported: {version}',
  'import-list-invalid': '{collection} must be a list',
  'import-too-many': 'Too many {collection}: at most {max}',
  'import-duplicate-id': 'The id {id} appears more than once in {collection}',
  'import-partner-missing': 'Guest {id}: partner {partnerId} is not in the file',
  'import-partner-not-mutual': 'Guests {id} and {partnerId} do not point at each other as partners',
  'import-parent-invalid':
    'Guest {id}: parent {parentId} must be another adult in the file, not the partner or a child',
  'import-chosen-repeated': 'More than one chosen budget for {category}',
  'import-parents-ignored': 'Guest {id} is on the crew: its parents were ignored',
  'import-table-ignored': 'Guest {id}: table {tableId} is not in the file, the pin was ignored',
  'import-group-ignored': 'Guest {id}: family box {groupId} is not in the file, it was ignored',
  'import-group-link-invalid': 'Family {id}: line to {groupId} must point at another family in the file',
  'import-group-link-not-mutual': 'Families {id} and {groupId} do not show the same line on both sides',

  // Sync
  'doc-deleted': 'This item was deleted. Restore it from the trash first',
  'doc-busy': 'Someone else is saving the same item. Try again',
  'doc-too-large': 'This item is too large to save',
  'event-not-deletable': 'The event itself cannot be deleted',
  'event-admin-only': 'Only an administrator can change the party settings',
  'trash-not-found': 'This item is no longer in the trash',
  'import-invalid': 'The file has problems: nothing was imported',
  'import-replace-empty': 'An empty file cannot replace the data: nothing was imported',
} as const;

export type ApiErrorCode = keyof typeof API_ERRORS;
export type ApiErrorParams = Record<string, string | number>;

/** A message by code: the text is built in the reader's language. */
export interface Issue {
  code: ApiErrorCode;
  params?: ApiErrorParams;
}

/** The body of every 4xx/5xx the API sends. */
export interface ApiErrorBody extends Issue {
  /** English text, filled in (for logs and scripts). */
  error: string;
}

export const isApiErrorCode = (value: unknown): value is ApiErrorCode =>
  typeof value === 'string' && Object.hasOwn(API_ERRORS, value);

/** A message template filled in: `{name}` from params (unknown ones stay). */
export function formatApiError(template: string, params?: ApiErrorParams): string {
  return params
    ? template.replace(/\{(\w+)\}/g, (match, key: string) => (key in params ? String(params[key]) : match))
    : template;
}

/** The error body for a code, with its English text. */
export function apiErrorBody(code: ApiErrorCode, params?: ApiErrorParams): ApiErrorBody {
  return { error: formatApiError(API_ERRORS[code], params), code, ...(params && { params }) };
}

/** The error body inside an unknown JSON value, or undefined when it is not one. */
export function readApiErrorBody(value: unknown): ApiErrorBody | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const body = value as Partial<Record<keyof ApiErrorBody, unknown>>;
  if (typeof body.error !== 'string' || !isApiErrorCode(body.code)) {
    return undefined;
  }
  const params =
    typeof body.params === 'object' && body.params !== null
      ? Object.fromEntries(
          Object.entries(body.params).filter((entry): entry is [string, string | number] =>
            ['string', 'number'].includes(typeof entry[1])
          )
        )
      : undefined;
  return { error: body.error, code: body.code, ...(params && { params }) };
}
