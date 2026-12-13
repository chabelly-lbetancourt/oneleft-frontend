import {
  atDayAndTime,
  clockTime,
  daysAhead,
  happenedAgo,
  relativeStart,
  spotsKey,
  startsIn,
  startsInRange,
} from './plan-time';

describe('plan-time', () => {
  const now = new Date(2026, 8, 28, 17, 0, 0);

  it('should put a time on today, tomorrow or the day after', () => {
    expect(atDayAndTime(0, '18:30', now)).toEqual(new Date(2026, 8, 28, 18, 30));
    expect(atDayAndTime(1, '00:30', now)).toEqual(new Date(2026, 8, 29, 0, 30));
    // Across the end of the month
    expect(atDayAndTime(2, '09:05', now)).toEqual(new Date(2026, 8, 30, 9, 5));
    expect(atDayAndTime(3, '09:05', now)).toEqual(new Date(2026, 9, 1, 9, 5));
  });

  it('should count the days from today, whatever the time', () => {
    const late = new Date(2026, 8, 28, 23, 50);
    expect(daysAhead(new Date(2026, 8, 28, 23, 59), late)).toBe(0);
    expect(daysAhead(new Date(2026, 8, 29, 0, 10), late)).toBe(1);
    expect(daysAhead(new Date(2026, 8, 30, 22, 0), now)).toBe(2);
    // The night the clocks go back in Spain lasts 25 hours
    expect(daysAhead(new Date(2026, 9, 26, 0, 30), new Date(2026, 9, 25, 0, 30))).toBe(1);
  });

  it('should accept starts between 5 minutes and 48 hours', () => {
    const minutes = (m: number) => new Date(now.getTime() + m * 60_000);
    expect(startsInRange(minutes(4), now)).toBe(false);
    expect(startsInRange(minutes(5), now)).toBe(true);
    expect(startsInRange(minutes(48 * 60), now)).toBe(true);
    expect(startsInRange(minutes(48 * 60 + 1), now)).toBe(false);
  });

  it('should describe the time left', () => {
    const minutes = (m: number) => new Date(now.getTime() + m * 60_000);
    expect(startsIn(minutes(-1), now)).toEqual({ key: 'time.started', params: {} });
    expect(startsIn(minutes(45), now)).toEqual({ key: 'time.inMinutes', params: { minutes: 45 } });
    expect(startsIn(minutes(120), now)).toEqual({ key: 'time.inHours', params: { hours: 2 } });
    expect(startsIn(minutes(90), now)).toEqual({
      key: 'time.inHoursMinutes',
      params: { hours: 1, minutes: 30 },
    });
  });

  it('should describe the start according to the status of the plan', () => {
    const past = new Date(now.getTime() - 3 * 60 * 60_000);
    const soon = new Date(now.getTime() + 45 * 60_000);
    expect(relativeStart(past, 'FINISHED', now)).toEqual({ key: 'time.finished', params: {} });
    expect(relativeStart(past, 'IN_PROGRESS', now)).toEqual({ key: 'time.started', params: {} });
    expect(relativeStart(past, 'CANCELLED', now)).toBeNull();
    expect(relativeStart(soon, 'CANCELLED', now)).toBeNull();
    expect(relativeStart(soon, 'OPEN', now)).toEqual({
      key: 'time.inMinutes',
      params: { minutes: 45 },
    });
    expect(relativeStart(soon, 'FULL', now)).toEqual(startsIn(soon, now));
  });

  it('should describe how long ago something happened', () => {
    const minutes = (m: number) => new Date(now.getTime() - m * 60_000);
    expect(happenedAgo(minutes(0), now)).toEqual({ key: 'time.justNow', params: {} });
    expect(happenedAgo(new Date(now.getTime() + 5_000), now)).toEqual({
      key: 'time.justNow',
      params: {},
    });
    expect(happenedAgo(minutes(5), now)).toEqual({
      key: 'time.minutesAgo',
      params: { minutes: 5 },
    });
    expect(happenedAgo(minutes(59), now)).toEqual({
      key: 'time.minutesAgo',
      params: { minutes: 59 },
    });
    expect(happenedAgo(minutes(150), now)).toEqual({ key: 'time.hoursAgo', params: { hours: 2 } });
    expect(happenedAgo(minutes(60 * 49), now)).toEqual({
      key: 'time.daysAgo',
      params: { days: 2 },
    });
  });

  it('should format the clock time in the locale of the language', () => {
    expect(clockTime(new Date(2026, 8, 28, 9, 5))).toBe('09:05');
    expect(clockTime(new Date(2026, 8, 28, 21, 5), 'en-GB')).toBe('21:05');
  });

  it('should choose the singular or plural spots label', () => {
    expect(spotsKey(1)).toBe('spots.one');
    expect(spotsKey(3)).toBe('spots.other');
    expect(spotsKey(0)).toBe('spots.none');
  });
});
