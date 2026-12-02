import type { ApiErrorCode, ApiErrorParams } from '../shared/errors.js';

/** Why a use case refused: the delivery layer turns it into an HTTP status (lib/http.ts). */
export const REFUSAL_REASONS = ['invalid', 'forbidden', 'not-found', 'conflict'] as const;
export type RefusalReason = (typeof REFUSAL_REASONS)[number];

/** A use case refused the action, with the code the app translates (shared/errors.ts). */
export class Refusal extends Error {
  constructor(
    readonly reason: RefusalReason,
    readonly code: ApiErrorCode,
    readonly params?: ApiErrorParams
  ) {
    super(code);
    this.name = 'Refusal';
  }
}

/** Stops the use case with a refusal. */
export const refuse = (reason: RefusalReason, code: ApiErrorCode, params?: ApiErrorParams): never => {
  throw new Refusal(reason, code, params);
};
