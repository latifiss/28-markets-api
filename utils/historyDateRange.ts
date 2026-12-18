export type HistoryRange = '1d' | '5d' | '1w' | '1m' | '3m' | '6m' | 'ytd' | '1y' | '2y' | '5y' | '10y' | '20y' | 'all';

export interface ResolvedHistoryRange {
  range: HistoryRange | 'custom';
  startDate: Date | null;
  endDate: Date;
  endExclusive: Date;
  error?: string;
}

const parseDate = (value: unknown): Date | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : parsed;
};

const addUtcMonths = (date: Date, months: number): Date => {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
};

export const resolveHistoryDateRange = (query: Record<string, unknown>): ResolvedHistoryRange => {
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const rangeValue = typeof query.range === 'string' ? query.range.toLowerCase()
    : typeof query.period === 'string' ? query.period.toLowerCase() : undefined;
  const startValue = query.start_date ?? query.startDate ?? query.from;
  const endValue = query.end_date ?? query.endDate ?? query.to;

  let range: HistoryRange | 'custom' = 'all';
  let startDate: Date | null = null;
  let endDate = today;

  if (startValue !== undefined || endValue !== undefined) {
    if (rangeValue !== undefined) return { range: 'custom', startDate: null, endDate, endExclusive: new Date(endDate.getTime() + 86400000), error: 'Use either range/period or a custom start_date and end_date, not both' };
    const parsedStart = parseDate(startValue);
    const parsedEnd = parseDate(endValue);
    if (!parsedStart || !parsedEnd) return { range: 'custom', startDate: null, endDate, endExclusive: new Date(endDate.getTime() + 86400000), error: 'Both start_date and end_date are required as valid YYYY-MM-DD dates' };
    if (parsedStart > parsedEnd) return { range: 'custom', startDate: parsedStart, endDate: parsedEnd, endExclusive: new Date(parsedEnd.getTime() + 86400000), error: 'start_date must be on or before end_date' };
    if (parsedEnd > today) return { range: 'custom', startDate: parsedStart, endDate: parsedEnd, endExclusive: new Date(parsedEnd.getTime() + 86400000), error: 'end_date cannot be in the future' };
    range = 'custom';
    startDate = parsedStart;
    endDate = parsedEnd;
  } else if (rangeValue !== undefined) {
    const allowed: HistoryRange[] = ['1d', '5d', '1w', '1m', '3m', '6m', 'ytd', '1y', '2y', '5y', '10y', '20y', 'all'];
    if (!allowed.includes(rangeValue as HistoryRange)) return { range: 'all', startDate: null, endDate: today, endExclusive: new Date(today.getTime() + 86400000), error: 'Invalid range. Use 1d, 5d, 1w, 1m, 3m, 6m, ytd, 1y, 2y, 5y, 10y, 20y or all' };
    range = rangeValue as HistoryRange;
    switch (range) {
      case '1d': startDate = today; break;
      case '5d': startDate = new Date(today.getTime() - 4 * 86400000); break;
      case '1w': startDate = new Date(today.getTime() - 6 * 86400000); break;
      case '1m': startDate = addUtcMonths(today, -1); break;
      case '3m': startDate = addUtcMonths(today, -3); break;
      case '6m': startDate = addUtcMonths(today, -6); break;
      case 'ytd': startDate = new Date(Date.UTC(today.getUTCFullYear(), 0, 1)); break;
      case '1y': startDate = addUtcMonths(today, -12); break;
      case '2y': startDate = addUtcMonths(today, -24); break;
      case '5y': startDate = addUtcMonths(today, -60); break;
      case '10y': startDate = addUtcMonths(today, -120); break;
      case '20y': startDate = addUtcMonths(today, -240); break;
      case 'all': startDate = null; break;
    }
  }

  return { range, startDate, endDate, endExclusive: new Date(endDate.getTime() + 86400000) };
};

export const filterHistoryByRange = <T extends { date: unknown }>(history: T[], resolved: ResolvedHistoryRange): T[] =>
  history.filter((entry) => {
    const date = new Date(entry.date as any);
    return !Number.isNaN(date.getTime()) &&
      (!resolved.startDate || date >= resolved.startDate) &&
      date < resolved.endExclusive;
  }).sort((a, b) => new Date(a.date as any).getTime() - new Date(b.date as any).getTime());


/**
 * For markets that publish on trading days, select every record belonging to
 * the latest N UTC dates that actually contain observations. Multiple intraday
 * records on a selected date are preserved.
 */
export const filterHistoryByAvailableDays = <T>(
  history: T[],
  getDate: (entry: T) => unknown,
  days = 5,
  endExclusive?: Date,
): T[] => {
  const dated = history.map((entry) => ({ entry, date: new Date(getDate(entry) as any) }))
    .filter((item) => !Number.isNaN(item.date.getTime()) && (!endExclusive || item.date < endExclusive));
  const availableDates = Array.from(new Set(dated.map(({ date }) => date.toISOString().slice(0, 10))))
    .sort((a, b) => b.localeCompare(a))
    .slice(0, Math.max(1, Math.floor(days)));
  const selected = new Set(availableDates);
  return dated.filter(({ date }) => selected.has(date.toISOString().slice(0, 10)))
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .map(({ entry }) => entry);
};
