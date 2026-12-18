import { filterHistoryByRange, filterHistoryByAvailableDays, resolveHistoryDateRange } from '../../utils/historyDateRange';

describe('history date ranges', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date('2026-12-18T16:30:00.000Z'));
  });

  afterEach(() => jest.useRealTimers());

  it.each([
    ['1d', '2026-12-18'],
    ['1w', '2026-12-12'],
    ['1m', '2026-11-18'],
    ['3m', '2026-09-18'],
    ['6m', '2026-06-18'],
    ['ytd', '2026-01-01'],
    ['1y', '2025-12-18'],
    ['2y', '2024-12-18'],
    ['5y', '2021-12-18'],
    ['10y', '2016-12-18'],
    ['20y', '2006-12-18'],
  ])('resolves %s from the UTC calendar date', (range, expectedStart) => {
    const resolved = resolveHistoryDateRange({ range });
    expect(resolved.error).toBeUndefined();
    expect(resolved.startDate?.toISOString().slice(0, 10)).toBe(expectedStart);
    expect(resolved.endDate.toISOString().slice(0, 10)).toBe('2026-12-18');
  });

  it('supports custom inclusive date bounds', () => {
    const resolved = resolveHistoryDateRange({ start_date: '2026-05-20', end_date: '2026-10-30' });
    expect(resolved.range).toBe('custom');
    expect(resolved.startDate?.toISOString()).toBe('2026-05-20T00:00:00.000Z');
    expect(resolved.endExclusive.toISOString()).toBe('2026-10-31T00:00:00.000Z');
  });

  it.each([
    [{ range: 'bad' }],
    [{ start_date: '2026-02-30', end_date: '2026-03-01' }],
    [{ start_date: '2026-03-02', end_date: '2026-03-01' }],
    [{ start_date: '2026-12-01', end_date: '2026-12-19' }],
    [{ start_date: '2026-01-01' }],
    [{ range: '1m', start_date: '2026-01-01', end_date: '2026-02-01' }],
  ])('rejects invalid range input %j', (query) => {
    expect(resolveHistoryDateRange(query as Record<string, unknown>).error).toBeTruthy();
  });

  it('filters and sorts records oldest first without creating missing dates', () => {
    const resolved = resolveHistoryDateRange({ range: '1w' });
    const result = filterHistoryByRange([
      { date: '2026-12-18T10:00:00.000Z', price: 3 },
      { date: '2026-12-11T10:00:00.000Z', price: 1 },
      { date: '2026-12-12T10:00:00.000Z', price: 2 },
    ], resolved);
    expect(result.map((point) => point.price)).toEqual([2, 3]);
  });

  it('selects the latest five available UTC dates for weekday-traded markets', () => {
    const history = [
      { date: '2026-12-18T10:00:00.000Z', price: 5 },
      { date: '2026-12-17T10:00:00.000Z', price: 4 },
      { date: '2026-12-16T10:00:00.000Z', price: 3 },
      { date: '2026-12-15T10:00:00.000Z', price: 2 },
      { date: '2026-12-14T10:00:00.000Z', price: 1 },
      { date: '2026-12-11T10:00:00.000Z', price: 0 },
    ];
    const result = filterHistoryByAvailableDays(history, (point) => point.date, 5);
    expect(result.map((point) => point.price)).toEqual([1, 2, 3, 4, 5]);
  });

  it('preserves multiple observations on each of the selected trading dates', () => {
    const result = filterHistoryByAvailableDays([
      { date: '2026-12-18T15:00:00.000Z', price: 2 },
      { date: '2026-12-18T09:00:00.000Z', price: 1 },
      { date: '2026-12-17T09:00:00.000Z', price: 3 },
    ], (point) => point.date, 1);
    expect(result.map((point) => point.price)).toEqual([1, 2]);
  });

  it('clamps month arithmetic at the end of shorter months', () => {
    jest.setSystemTime(new Date('2026-03-31T08:00:00.000Z'));
    const resolved = resolveHistoryDateRange({ range: '1m' });
    expect(resolved.startDate?.toISOString().slice(0, 10)).toBe('2026-02-28');
  });
});
