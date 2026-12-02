import { relativeTime } from '@core/relative-time';

const NOW = Date.parse('2030-06-01T12:00:00Z');
const ago = (ms: number): string => new Date(NOW - ms).toISOString();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('relativeTime', () => {
  it('says "now" under a minute', () => {
    expect(relativeTime(ago(20_000), NOW, 'pt-BR')).toBe('agora');
    expect(relativeTime(ago(20_000), NOW, 'en-GB')).toBe('now');
  });

  it('picks the largest unit the gap reaches', () => {
    expect(relativeTime(ago(2 * MINUTE), NOW, 'pt-BR')).toBe('há 2 minutos');
    expect(relativeTime(ago(3 * HOUR), NOW, 'en-GB')).toBe('3 hours ago');
    expect(relativeTime(ago(DAY), NOW, 'pt-BR')).toBe('ontem');
    expect(relativeTime(ago(40 * DAY), NOW, 'en-GB')).toBe('last month');
  });

  it('handles the future and unreadable dates', () => {
    expect(relativeTime(ago(-13 * MINUTE), NOW, 'en-GB')).toBe('in 13 minutes');
    expect(relativeTime('not a date', NOW, 'en-GB')).toBe('');
  });
});
