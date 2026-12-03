import { todayIso } from '@core/local-date';

describe('todayIso', () => {
  it('is the device date as yyyy-MM-dd, zero padded', () => {
    expect(todayIso(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(todayIso(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31');
  });

  it('defaults to now', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 2, 9, 30));
    expect(todayIso()).toBe('2026-12-02');
    vi.useRealTimers();
  });
});
