import { childHint, matchesFilters, matchesSearch, normalize, parentNames, telHref } from '@pages/guests/guest-view';
import { guestsById } from '@shared/guests';

import { guestList } from '../helpers/guests';
import { guest } from '../helpers/sync';

const byId = guestsById(guestList());

function find(id: string) {
  const found = byId.get(id);
  if (!found) {
    throw new Error(`No guest ${id}`);
  }
  return found;
}

describe('guest view helpers', () => {
  it('normalizes case and accents', () => {
    expect(normalize('  Família Sem GLÚTEN ')).toBe('familia sem gluten');
  });

  it('matches any of the filters, everyone without one', () => {
    const adult = find('g');
    const facts = { rsvp: 'pending' as const, box: null, hostFamily: false };
    expect(matchesFilters(adult, facts, new Set())).toBe(true);
    expect(matchesFilters(adult, facts, new Set(['children', 'noFamily']))).toBe(true);
    expect(matchesFilters(adult, { ...facts, box: 'Família A' }, new Set(['children', 'noFamily']))).toBe(false);
    expect(matchesFilters(adult, facts, new Set(['pending']))).toBe(true);
    expect(matchesFilters(find('c'), { ...facts, rsvp: 'confirmed' }, new Set(['children']))).toBe(true);
  });

  it('never lists the hosts’ family under "Sem família"', () => {
    const host = { rsvp: 'confirmed' as const, box: null, hostFamily: true };
    expect(matchesFilters(find('a'), host, new Set(['noFamily']))).toBe(false);
  });

  it('searches the name, dietary restriction, notes and family box', () => {
    expect(matchesSearch(find('a'), 'Família A', 'gluten')).toBe(true);
    expect(matchesSearch(find('a'), 'Família A', 'familia a')).toBe(true);
    expect(matchesSearch(find('a'), 'Família A', 'familia b')).toBe(false);
    expect(matchesSearch(find('s'), null, 'fotografia')).toBe(true);
    expect(matchesSearch(find('s'), null, 'familia')).toBe(false);
    expect(matchesSearch(find('s'), null, '')).toBe(true);
  });

  it('says why a child counts the way it does', () => {
    expect(childHint(find('c'), byId)).toBe('withParent');
    expect(childHint(find('f'), byId)).toBe('parentsDeclined');
    const waiting = guest('w', { ageGroup: 'child', rsvp: 'confirmed', parentIds: ['g'] });
    expect(childHint(waiting, byId)).toBe('waitsForParent');
    expect(childHint(guest('x', { ageGroup: 'child' }), byId)).toBe('alone');
  });

  it('names the parents still on the list', () => {
    expect(parentNames(find('c'), byId)).toEqual(['Guest A', 'Guest B']);
    expect(parentNames(guest('x', { ageGroup: 'child', parentIds: ['gone'] }), byId)).toEqual([]);
  });

  it('links only phones that look like one, with digits and the leading + only', () => {
    expect(telHref('+1 (202) 555-0100')).toBe('tel:+12025550100');
    expect(telHref('202.555.0100')).toBe('tel:2025550100');
    expect(telHref('12345')).toBeNull();
    expect(telHref('javascript:alert(1)')).toBeNull();
    expect(telHref('+1 202 555 0100?x=1')).toBeNull();
    expect(telHref(undefined)).toBeNull();
  });
});
