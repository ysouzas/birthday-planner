import { listText } from '@core/list-format';

describe('listText', () => {
  it('joins with "e" in Portuguese and "and" in English', () => {
    expect(listText('pt-BR', ['Guest A', 'Guest B', 'Guest C'])).toBe('Guest A, Guest B e Guest C');
    expect(listText('en-GB', ['Guest A', 'Guest B'])).toBe('Guest A and Guest B');
  });

  it('gives one item as it is and nothing for no items', () => {
    expect(listText('pt-BR', ['Guest A'])).toBe('Guest A');
    expect(listText('pt-BR', [])).toBe('');
  });

  it('can join as alternatives', () => {
    expect(listText('pt-BR', ['Venue A', 'Venue B'], 'disjunction')).toBe('Venue A ou Venue B');
  });

  it('keeps each locale and type apart in its cache', () => {
    expect(listText('en-GB', ['a', 'b'])).toBe('a and b');
    expect(listText('en-GB', ['a', 'b'], 'disjunction')).toBe('a or b');
    expect(listText('pt-BR', ['a', 'b'])).toBe('a e b');
  });
});
