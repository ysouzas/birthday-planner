import { describe, expect, it } from 'vitest';

import { conflictsOf, mergePatch, rememberOp, restamp, sameData, sameValue } from '../../src/app/docs/fields.js';
import { DEVICE_A, DEVICE_B, guest, IMPORTED_AT } from '../support/docs.js';

import type { StoredDoc } from '../../src/app/docs/ports.js';

const LATER = '2026-12-01T10:00:00.000Z';

describe('app/docs fields', () => {
  it('compares JSON values deeply, ignoring key order and missing vs undefined', () => {
    expect(sameValue({ a: [1, { b: 2 }], c: undefined }, { a: [1, { b: 2 }] })).toBe(true);
    expect(sameValue([1, 2], [2, 1])).toBe(false);
    expect(sameValue(JSON.parse('{"__proto__": 1}'), {})).toBe(false);
    expect(sameValue({}, JSON.parse('{"__proto__": {}}'))).toBe(false);
    expect(sameData(guest('g01'), guest('g01', { updatedAt: LATER, updatedBy: 'Guest A' }))).toBe(true);
  });

  it('applies a patch; undefined clears a field', () => {
    expect(mergePatch(guest('g01', { phone: '1' }), { phone: undefined, rsvp: 'confirmed' })).toEqual(
      guest('g01', { rsvp: 'confirmed' })
    );
  });

  it('stamps every known field, keeping the old stamp where nothing changed', () => {
    const old: StoredDoc = { doc: guest('g01'), stamps: null, appliedOps: [] };
    const stamp = { at: LATER, by: 'Guest A' };
    const stamps = restamp(old, guest('g01', { rsvp: 'confirmed' }), ['rsvp', 'phone'], stamp);
    expect(stamps.get('rsvp')).toEqual(stamp);
    expect(stamps.get('phone')).toEqual({ at: IMPORTED_AT, by: 'Import' });
    expect(stamps.get('name')).toEqual({ at: IMPORTED_AT, by: 'Import' });
  });

  it("finds conflicts only on fields changed after the base by someone else's device", () => {
    const row: StoredDoc = {
      doc: guest('g01', { rsvp: 'confirmed' }),
      stamps: new Map([['rsvp', { at: LATER, by: 'Guest A', deviceId: 'dev-a' }]]),
      appliedOps: [],
    };
    const base = Date.parse(IMPORTED_AT);
    expect(conflictsOf(row, { rsvp: 'declined' }, base, DEVICE_B)).toEqual([
      { field: 'rsvp', mine: 'declined', server: 'confirmed', serverBy: 'Guest A', serverAt: LATER },
    ]);
    expect(conflictsOf(row, { rsvp: 'declined' }, base, DEVICE_A)).toEqual([]);
    expect(conflictsOf(row, { rsvp: 'confirmed' }, base, DEVICE_B)).toEqual([]);
    expect(conflictsOf(row, { rsvp: 'declined' }, Date.parse(LATER), DEVICE_B)).toEqual([]);
    expect(conflictsOf(row, { phone: undefined }, base, DEVICE_B)).toEqual([]);
  });

  it('remembers opIds once each, oldest dropped first', () => {
    expect(rememberOp(['a', 'b'], 'a')).toEqual(['b', 'a']);
  });
});
