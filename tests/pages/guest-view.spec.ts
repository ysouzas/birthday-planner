import {
  childHint,
  knownLevels,
  levelFilter,
  matchesFilters,
  matchesSearch,
  normalize,
  parentNames,
  searchLevels,
  telHref,
} from '@pages/guests/guest-view';
import { effectiveLevels, guestsById } from '@shared/guests';

import { guestList } from '../helpers/guests';
import { guest } from '../helpers/sync';

const byId = guestsById(guestList());

const own = (levels: number[]) => ({ everyone: false, levels });
const everyone = { everyone: true, levels: [] };

function find(id: string) {
  const found = byId.get(id);
  if (!found) {
    throw new Error(`No guest ${id}`);
  }
  return found;
}

describe('guest view helpers', () => {
  it('normalizes case and accents', () => {
    expect(normalize('  Nível Sem GLÚTEN ')).toBe('nivel sem gluten');
  });

  it('matches any of the filters, everyone without one', () => {
    const adult = find('g');
    const facts = { rsvp: 'pending' as const, affinity: own([1, 2]) };
    expect(matchesFilters(adult, facts, new Set())).toBe(true);
    expect(matchesFilters(adult, facts, new Set(['children', levelFilter(2)]))).toBe(true);
    expect(matchesFilters(adult, facts, new Set(['children', 'noLevel']))).toBe(false);
    expect(matchesFilters(adult, facts, new Set(['pending']))).toBe(true);
    expect(matchesFilters(find('c'), { rsvp: 'confirmed', affinity: own([]) }, new Set(['children']))).toBe(true);
  });

  it('finds a host under every level and never under "Sem nível"', () => {
    const host = { rsvp: 'confirmed' as const, affinity: everyone };
    expect(matchesFilters(find('a'), host, new Set([levelFilter(2)]))).toBe(true);
    expect(matchesFilters(find('a'), host, new Set([levelFilter(9)]))).toBe(true);
    expect(matchesFilters(find('a'), host, new Set(['noLevel']))).toBe(false);
    expect(matchesFilters(find('a'), { rsvp: 'confirmed', affinity: own([]) }, new Set(['noLevel']))).toBe(true);
  });

  it('filters a child by the levels it takes from its parents', () => {
    const child = find('c');
    const facts = { rsvp: 'confirmed' as const, affinity: effectiveLevels(child, byId) };
    expect(matchesFilters(child, facts, new Set([levelFilter(1)]))).toBe(true);
    expect(matchesFilters(child, facts, new Set(['noLevel']))).toBe(false);
  });

  it('searches the name, dietary restriction, notes and level names', () => {
    const names = (level: number) => [`Nível ${level}`, level === 1 ? 'Família' : ''];
    expect(matchesSearch(find('a'), [1], 'gluten', names)).toBe(true);
    expect(matchesSearch(find('a'), [1], 'familia', names)).toBe(true);
    expect(matchesSearch(find('s'), [], 'fotografia', names)).toBe(true);
    expect(matchesSearch(find('s'), [], 'nivel', names)).toBe(false);
    expect(matchesSearch(find('s'), [], '', names)).toBe(true);
  });

  it('searches a host by every known level', () => {
    expect(searchLevels(everyone, [1, 2, 3])).toEqual([1, 2, 3]);
    expect(searchLevels(own([2]), [1, 2, 3])).toEqual([2]);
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

  it('lists the levels named on the event and used by guests', () => {
    expect(knownLevels([guest('x', { affinityLevels: [4] })], ['Família', 'Amigos'])).toEqual([1, 2, 4]);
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
