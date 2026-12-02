/** The server clock, replaceable in tests so expiry and windows can be checked without waiting. */
type Source = () => number;

const systemNow: Source = () => Date.now();
let source: Source = systemNow;

/** Epoch milliseconds. */
export const now = (): number => source();

export const nowIso = (): string => new Date(source()).toISOString();

/** Tests: freezes or drives the clock. */
export function setClock(next: Source): void {
  source = next;
}

/** Tests: back to the real clock. */
export function resetClock(): void {
  source = systemNow;
}
