import type { IsoDate } from '@shared/models';

const PAD = 2;
const pad = (n: number): string => String(n).padStart(PAD, '0');

/**
 * Today on this device's calendar as yyyy-MM-dd, from local fields, not UTC: a task due today is due here, a payment
 * marked paid tonight is paid today, and a file name carries the date people see on their phone.
 */
export function todayIso(now: Date = new Date()): IsoDate {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
