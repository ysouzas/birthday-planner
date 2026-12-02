import type { ApiErrorCode, ApiErrorParams } from '../shared/errors.js';

/** Why a use case refused: the delivery layer turns it into an HTTP status (lib/http.ts). */
export const REFUSAL_REASONS = ['invalid', 'forbidden', 'not-found', 'conflict'] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

/** Extra keys of an error body (the import's issue list); they never replace `error`, `code` or `params`. */
export type RefusalDetails = Record<string, unknown>;

/** A use case refused the action, with the code the app translates (shared/errors.ts). */
export class Refusal extends Error {
  constructor(
    readonly reason: RefusalReason,
    readonly code: ApiErrorCode,
    readonly params?: ApiErrorParams,
    readonly details?: RefusalDetails
  ) {
    super(code);
    this.name = 'Refusal';
  }
}

/** Stops the use case with a refusal. */
export const refuse = (
  reason: RefusalReason,
  code: ApiErrorCode,
  params?: ApiErrorParams,
  details?: RefusalDetails
): never => {
  throw new Refusal(reason, code, params, details);
};
