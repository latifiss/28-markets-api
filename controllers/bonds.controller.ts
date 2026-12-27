import type { Request, Response } from 'express';
import { resolveHistoryDateRange, filterHistoryByAvailableDays } from '../utils/historyDateRange';
import Bond from '../models/bond.model';
import { getCache, setCache, deleteCacheByPattern } from '../lib/cache';

const invalidateBondCache = async (code?: string): Promise<void> => {
  await deleteCacheByPattern('bonds:*');
  if (code) await deleteCacheByPattern(`bond:${code}:*`);
};
const param = (value: string | string[]): string => Array.isArray(value) ? value[0] : value;
const isNumber = (value: unknown): boolean => value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value));
const parseTerm = (term: string) => {
  const normalized = String(term || '').trim().toUpperCase().replace(/\s+/g, '');
  const match = normalized.match(/^(\d+(?:\.\d+)?)(D|W|M|Y)$/);
  if (!match) return null;
  const amount = Number(match[1]), unit = match[2];
  const days = unit === 'D' ? amount : unit === 'W' ? amount * 7 : unit === 'M' ? amount * 30.4375 : amount * 365.25;
  const years = days / 365.25;
  const maturity_bucket = years <= 1 ? 'bill' : years <= 3 ? 'short_term' : years <= 10 ? 'medium_term' : years <= 30 ? 'long_term' : 'ultra_long_term';
  return { term_to_maturity: normalized, maturity_days: Math.round(days), maturity_years: Number(years.toFixed(4)), maturity_bucket };
};
const periodStart = (period: string): Date | null => {
  if (period === 'all' || period === 'max' || period === 'full') return null;
  const match = period.toLowerCase().match(/^(\d+)(d|w|m|y)$/);
  if (!match) return null;
  const n = Number(match[1]), date = new Date();
  if (match[2] === 'd') date.setDate(date.getDate() - n);
  if (match[2] === 'w') date.setDate(date.getDate() - n * 7);
  if (match[2] === 'm') date.setMonth(date.getMonth() - n);
  if (match[2] === 'y') date.setFullYear(date.getFullYear() - n);
  return date;
};
const normalizeSnapshot = (body: any) => {
  const term = parseTerm(body.term_to_maturity);
  if (!term) throw new Error('Invalid term_to_maturity. Use formats such as 91D, 3M, 6M, 1Y, 5Y, 10Y, 30Y or 40Y.');
  if (!isNumber(body.yield)) throw new Error('yield must be a valid number.');
  if (!body.code || !body.name || !body.country || !body.issuer || !body.category) {
    throw new Error('Required fields: code, name, country, issuer, category, yield, term_to_maturity.');
  }
  const last_updated = body.last_updated ? new Date(body.last_updated) : new Date();
  if (Number.isNaN(last_updated.getTime())) throw new Error('last_updated must be a valid date.');
  const yield_history = Array.isArray(body.yield_history) && body.yield_history.length
    ? body.yield_history.map((point: any) => {
        if (!isNumber(point.yield)) throw new Error('Every yield_history entry must contain a numeric yield.');
        const date = point.date ? new Date(point.date) : last_updated;
        if (Number.isNaN(date.getTime())) throw new Error('yield_history contains an invalid date.');
        return { date, yield: Number(point.yield), percentage_change: isNumber(point.percentage_change) ? Number(point.percentage_change) : undefined };
      })
    : [{ date: last_updated, yield: Number(body.yield), percentage_change: isNumber(body.percentage_change) ? Number(body.percentage_change) : undefined }];
  return {
    code: String(body.code).trim().toLowerCase(), name: String(body.name).trim(),
    country: String(body.country).trim(), country_code: body.country_code ? String(body.country_code).trim().toUpperCase() : undefined, issuer: String(body.issuer).trim(),
    category: String(body.category).trim(), yield: Number(body.yield),
    percentage_change: isNumber(body.percentage_change) ? Number(body.percentage_change) : 0,
    monthly_change: isNumber(body.monthly_change) ? Number(body.monthly_change) : undefined,
    yearly_change: isNumber(body.yearly_change) ? Number(body.yearly_change) : undefined,
    previous_yield: isNumber(body.previous_yield) ? Number(body.previous_yield) : undefined,
    highest_yield: isNumber(body.highest_yield) ? Number(body.highest_yield) : undefined,
    lowest_yield: isNumber(body.lowest_yield) ? Number(body.lowest_yield) : undefined,
    price: body.price === null || body.price === undefined || body.price === '' ? null : Number(body.price),
    coupon: body.coupon === null || body.coupon === undefined || body.coupon === '' ? null : Number(body.coupon),
    maturity_date: body.maturity_date ? new Date(body.maturity_date) : null,
    ...term, yield_history, last_updated,
  };
};

export const createBond = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = normalizeSnapshot(req.body);
    const bond = await Bond.create(data);
    await invalidateBondCache(data.code);
    res.status(201).json({ success: true, code: 201, message: 'Bond created successfully', data: bond });
  } catch (error: any) {
    const duplicate = error.code === 11000;
    res.status(duplicate ? 409 : error.message?.startsWith('Invalid') || error.message?.startsWith('Required') || error.message?.startsWith('yield') ? 400 : 500).json({
      success: false, code: duplicate ? 409 : 400,
      message: duplicate ? 'A bond with this code already exists.' : error.message || 'Unable to create bond.',
    });
  }
};

export const upsertBondSnapshot = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = normalizeSnapshot(req.body);
    const { yield_history, ...fields } = data;
    const latestPoint = yield_history[yield_history.length - 1];
    const existing = await Bond.findOne({ code: data.code });
    let bond;
    if (!existing) {
      bond = await Bond.create(data);
    } else {
      const { code: _code, ...setFields } = fields;
      bond = await Bond.findOneAndUpdate(
        { code: data.code },
        { $set: setFields, $push: { yield_history: latestPoint } },
        { new: true, runValidators: true },
      );
    }
    await invalidateBondCache(data.code);
    res.status(200).json({ success: true, code: 200, message: existing ? 'Bond snapshot recorded.' : 'Bond created with initial yield history.', data: bond });
  } catch (error: any) {
    res.status(error.code === 11000 ? 409 : 400).json({ success: false, code: error.code === 11000 ? 409 : 400, message: error.message || 'Unable to save bond snapshot.' });
  }
};

export const bulkUpsertBondSnapshots = async (req: Request, res: Response): Promise<void> => {
  const items = Array.isArray(req.body) ? req.body : req.body?.items;
  if (!Array.isArray(items) || !items.length) {
    res.status(400).json({ success: false, code: 400, message: 'Provide a non-empty array of bond snapshots, either as the request body or in items.' });
    return;
  }
  const results: { code: string; status: string; message?: string }[] = [];
  for (const item of items) {
    try {
      const data = normalizeSnapshot(item);
      const existing = await Bond.findOne({ code: data.code });
      if (!existing) await Bond.create(data);
      else {
        const { yield_history, code, ...fields } = data;
        await Bond.findOneAndUpdate(
          { code },
          { $set: fields, $push: { yield_history: yield_history[yield_history.length - 1] } },
          { new: true, runValidators: true },
        );
      }
      results.push({ code: data.code, status: existing ? 'updated' : 'created' });
    } catch (error: any) {
      results.push({ code: String(item?.code || 'unknown'), status: 'failed', message: error.message });
    }
  }
  await invalidateBondCache();
  const succeeded = results.filter((item) => item.status !== 'failed').length;
  res.status(200).json({ success: results.every((item) => item.status !== 'failed'), code: 200, message: `Processed ${succeeded} of ${results.length} bond snapshots.`, data: { total: results.length, succeeded, failed: results.length - succeeded, results } });
};

export const getBonds = async (req: Request, res: Response): Promise<void> => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const filter: any = {};
    if (req.query.country_code) filter.country_code = String(req.query.country_code).trim().toUpperCase();
    if (req.query.country) filter.country = new RegExp(`^${String(req.query.country).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    if (req.query.category) filter.category = new RegExp(String(req.query.category), 'i');
    if (req.query.term) filter.term_to_maturity = String(req.query.term).toUpperCase();
    if (req.query.maturity_bucket) filter.maturity_bucket = String(req.query.maturity_bucket);
    if (req.query.issuer) filter.issuer = new RegExp(String(req.query.issuer), 'i');
    const sortField = ['yield','country','name','term_to_maturity','last_updated'].includes(String(req.query.sort)) ? String(req.query.sort) : 'country';
    const sort: any = { [sortField]: String(req.query.order).toLowerCase() === 'asc' ? 1 : -1 };
    const [data, total] = await Promise.all([
      Bond.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
      Bond.countDocuments(filter),
    ]);
    res.status(200).json({ success: true, code: 200, data, pagination: { page, limit, total, total_pages: Math.ceil(total / limit), has_next: page * limit < total, has_previous: page > 1 } });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 500, message: 'Unable to fetch bonds.', error: error.message });
  }
};

export const getBondByCode = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = param(req.params.code), key = `bond:${code}:detail`;
    const cached = await getCache(key);
    if (cached) { res.status(200).json({ success: true, code: 200, fromCache: true, data: cached }); return; }
    const bond = await Bond.findOne({ code }).lean();
    if (!bond) { res.status(404).json({ success: false, code: 404, message: 'Bond not found.', details: { code } }); return; }
    await setCache(key, bond, 300);
    res.status(200).json({ success: true, code: 200, fromCache: false, data: bond });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 500, message: 'Unable to fetch bond.', error: error.message });
  }
};

export const updateBond = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = param(req.params.code);
    const existing = await Bond.findOne({ code });
    if (!existing) { res.status(404).json({ success: false, code: 404, message: 'Bond not found.', details: { code } }); return; }
    const body = { ...req.body };
    delete body.q4_forecast;
    delete body.yield_history;
    const update: any = { $set: {} };
    const allowed = ['name','country','issuer','category','percentage_change','monthly_change','yearly_change','previous_yield','highest_yield','lowest_yield','price','coupon','maturity_date','term_to_maturity','last_updated'];
    for (const field of allowed) if (body[field] !== undefined) update.$set[field] = body[field];
    if (body.term_to_maturity) {
      const term = parseTerm(body.term_to_maturity);
      if (!term) { res.status(400).json({ success: false, code: 400, message: 'Invalid term_to_maturity.' }); return; }
      Object.assign(update.$set, term);
    }
    if (body.yield !== undefined) {
      if (!isNumber(body.yield)) { res.status(400).json({ success: false, code: 400, message: 'yield must be numeric.' }); return; }
      update.$set.yield = Number(body.yield);
      const date = body.last_updated ? new Date(body.last_updated) : new Date();
      update.$set.last_updated = date;
      update.$push = { yield_history: { date, yield: Number(body.yield), percentage_change: isNumber(body.percentage_change) ? Number(body.percentage_change) : undefined } };
    }
    const bond = await Bond.findOneAndUpdate({ code }, update, { new: true, runValidators: true });
    await invalidateBondCache(code);
    res.status(200).json({ success: true, code: 200, message: 'Bond updated successfully.', data: bond });
  } catch (error: any) {
    res.status(400).json({ success: false, code: 400, message: error.message || 'Unable to update bond.' });
  }
};

export const deleteBond = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = param(req.params.code), bond = await Bond.findOneAndDelete({ code });
    if (!bond) { res.status(404).json({ success: false, code: 404, message: 'Bond not found.', details: { code } }); return; }
    await invalidateBondCache(code);
    res.status(200).json({ success: true, code: 200, message: 'Bond deleted.', data: { code, name: bond.name } });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 500, message: 'Unable to delete bond.', error: error.message });
  }
};

export const getBondYieldHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = param(req.params.code);
    const bond = await Bond.findOne({ code }).lean();
    if (!bond) { res.status(404).json({ success: false, code: 404, message: 'Bond not found.', details: { code } }); return; }
    const resolved = resolveHistoryDateRange(req.query as Record<string, unknown>);
    if (resolved.error) { res.status(400).json({ success: false, code: 400, message: resolved.error }); return; }
    const limit = Math.min(100000, Math.max(1, Number(req.query.limit) || 100000));
    const cacheKey = `bond:${code}:history:${resolved.range}:${resolved.startDate?.toISOString() || 'all'}:${resolved.endDate.toISOString()}:${limit}`;
    const cached = await getCache(cacheKey);
    if (cached) { res.status(200).json({ success: true, code: 200, fromCache: true, data: cached }); return; }
    const allHistory = (bond.yield_history || []) as any[];
    const history = resolved.range === '1w'
      ? filterHistoryByAvailableDays(allHistory, (point) => point.date, 5, resolved.endExclusive)
      : allHistory.filter((point: any) => {
          const date = new Date(point.date);
          return !Number.isNaN(date.getTime()) && (!resolved.startDate || date >= resolved.startDate) && date < resolved.endExclusive;
        }).sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const data = history.slice(0, limit);
    const responseData = {
      code, name: bond.name, country: bond.country, country_code: bond.country_code, term_to_maturity: bond.term_to_maturity, yield: bond.yield,
      yield_history: data, range: resolved.range,
      start_date: resolved.startDate?.toISOString().slice(0,10) ?? (data[0]?.date ? new Date(data[0].date).toISOString().slice(0,10) : null),
      end_date: resolved.endDate.toISOString().slice(0,10),
      pagination: { returned: data.length, total: history.length, truncated: history.length > data.length },
    };
    await setCache(cacheKey, responseData, 300);
    res.status(200).json({ success: true, code: 200, fromCache: false, data: responseData });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 500, message: 'Unable to fetch yield history.', error: error.message });
  }
};

export const addBondYieldHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = param(req.params.code), { date, yield: bondYield, percentage_change } = req.body;
    if (!isNumber(bondYield)) { res.status(400).json({ success: false, code: 400, message: 'yield must be numeric.' }); return; }
    const timestamp = date ? new Date(date) : new Date();
    if (Number.isNaN(timestamp.getTime())) { res.status(400).json({ success: false, code: 400, message: 'date must be valid.' }); return; }
    const bond = await Bond.findOneAndUpdate({ code }, { $push: { yield_history: { date: timestamp, yield: Number(bondYield), percentage_change: isNumber(percentage_change) ? Number(percentage_change) : undefined } } }, { new: true, runValidators: true });
    if (!bond) { res.status(404).json({ success: false, code: 404, message: 'Bond not found.' }); return; }
    await invalidateBondCache(code);
    res.status(201).json({ success: true, code: 201, message: 'Yield history entry appended.', data: { code, entry: bond.yield_history[bond.yield_history.length - 1], total_entries: bond.yield_history.length } });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 500, message: 'Unable to append yield history.', error: error.message });
  }
};

export const getBondCountries = async (_req: Request, res: Response): Promise<void> => {
  const countries = await Bond.distinct('country');
  res.status(200).json({ success: true, code: 200, data: countries.sort() });
};

export const getBondTerms = async (_req: Request, res: Response): Promise<void> => {
  const terms = await Bond.distinct('term_to_maturity');
  res.status(200).json({ success: true, code: 200, data: terms.sort() });
};

export const getBondMaturityBuckets = async (_req: Request, res: Response): Promise<void> => {
  res.status(200).json({ success: true, code: 200, data: [
    { value: 'bill', label: 'Bills / up to 1 year' },
    { value: 'short_term', label: 'Short-term / over 1 to 3 years' },
    { value: 'medium_term', label: 'Medium-term / over 3 to 10 years' },
    { value: 'long_term', label: 'Long-term / over 10 to 30 years' },
    { value: 'ultra_long_term', label: 'Ultra-long-term / over 30 years' },
  ] });
};

export const getBondYieldCurve = async (req: Request, res: Response): Promise<void> => {
  try {
    const country = String(req.query.country || '');
    if (!country) { res.status(400).json({ success: false, code: 400, message: 'country query parameter is required.' }); return; }
    const bonds = await Bond.find(req.query.country_code ? { country_code: String(req.query.country_code).trim().toUpperCase() } : { country: new RegExp(`^${country.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}import type { Request, Response } from 'express';
import { resolveHistoryDateRange, filterHistoryByAvailableDays } from '../utils/historyDateRange';
import Bond from '../models/bond.model';
import { getCache, setCache, deleteCacheByPattern } from '../lib/cache';

const invalidateBondCache = async (code?: string): Promise<void> => {
  await deleteCacheByPattern('bonds:*');
  if (code) await deleteCacheByPattern(`bond:${code}:*`);
};
const param = (value: string | string[]): string => Array.isArray(value) ? value[0] : value;
const isNumber = (value: unknown): boolean => value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value));
const parseTerm = (term: string) => {
  const normalized = String(term || '').trim().toUpperCase().replace(/\s+/g, '');
  const match = normalized.match(/^(\d+(?:\.\d+)?)(D|W|M|Y)$/);
  if (!match) return null;
  const amount = Number(match[1]), unit = match[2];
  const days = unit === 'D' ? amount : unit === 'W' ? amount * 7 : unit === 'M' ? amount * 30.4375 : amount * 365.25;
  const years = days / 365.25;
  const maturity_bucket = years <= 1 ? 'bill' : years <= 3 ? 'short_term' : years <= 10 ? 'medium_term' : years <= 30 ? 'long_term' : 'ultra_long_term';
  return { term_to_maturity: normalized, maturity_days: Math.round(days), maturity_years: Number(years.toFixed(4)), maturity_bucket };
};
const periodStart = (period: string): Date | null => {
  if (period === 'all' || period === 'max' || period === 'full') return null;
  const match = period.toLowerCase().match(/^(\d+)(d|w|m|y)$/);
  if (!match) return null;
  const n = Number(match[1]), date = new Date();
  if (match[2] === 'd') date.setDate(date.getDate() - n);
  if (match[2] === 'w') date.setDate(date.getDate() - n * 7);
  if (match[2] === 'm') date.setMonth(date.getMonth() - n);
  if (match[2] === 'y') date.setFullYear(date.getFullYear() - n);
  return date;
};
const normalizeSnapshot = (body: any) => {
  const term = parseTerm(body.term_to_maturity);
  if (!term) throw new Error('Invalid term_to_maturity. Use formats such as 91D, 3M, 6M, 1Y, 5Y, 10Y, 30Y or 40Y.');
  if (!isNumber(body.yield)) throw new Error('yield must be a valid number.');
  if (!body.code || !body.name || !body.country || !body.issuer || !body.category) {
    throw new Error('Required fields: code, name, country, issuer, category, yield, term_to_maturity.');
  }
  const last_updated = body.last_updated ? new Date(body.last_updated) : new Date();
  if (Number.isNaN(last_updated.getTime())) throw new Error('last_updated must be a valid date.');
  const yield_history = Array.isArray(body.yield_history) && body.yield_history.length
    ? body.yield_history.map((point: any) => {
        if (!isNumber(point.yield)) throw new Error('Every yield_history entry must contain a numeric yield.');
        const date = point.date ? new Date(point.date) : last_updated;
        if (Number.isNaN(date.getTime())) throw new Error('yield_history contains an invalid date.');
        return { date, yield: Number(point.yield), percentage_change: isNumber(point.percentage_change) ? Number(point.percentage_change) : undefined };
      })
    : [{ date: last_updated, yield: Number(body.yield), percentage_change: isNumber(body.percentage_change) ? Number(body.percentage_change) : undefined }];
  return {
    code: String(body.code).trim().toLowerCase(), name: String(body.name).trim(),
    country: String(body.country).trim(), country_code: body.country_code ? String(body.country_code).trim().toUpperCase() : undefined, issuer: String(body.issuer).trim(),
    category: String(body.category).trim(), yield: Number(body.yield),
    percentage_change: isNumber(body.percentage_change) ? Number(body.percentage_change) : 0,
    monthly_change: isNumber(body.monthly_change) ? Number(body.monthly_change) : undefined,
    yearly_change: isNumber(body.yearly_change) ? Number(body.yearly_change) : undefined,
    previous_yield: isNumber(body.previous_yield) ? Number(body.previous_yield) : undefined,
    highest_yield: isNumber(body.highest_yield) ? Number(body.highest_yield) : undefined,
    lowest_yield: isNumber(body.lowest_yield) ? Number(body.lowest_yield) : undefined,
    price: body.price === null || body.price === undefined || body.price === '' ? null : Number(body.price),
    coupon: body.coupon === null || body.coupon === undefined || body.coupon === '' ? null : Number(body.coupon),
    maturity_date: body.maturity_date ? new Date(body.maturity_date) : null,
    ...term, yield_history, last_updated,
  };
};

export const createBond = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = normalizeSnapshot(req.body);
    const bond = await Bond.create(data);
    await invalidateBondCache(data.code);
    res.status(201).json({ success: true, code: 201, message: 'Bond created successfully', data: bond });
  } catch (error: any) {
    const duplicate = error.code === 11000;
    res.status(duplicate ? 409 : error.message?.startsWith('Invalid') || error.message?.startsWith('Required') || error.message?.startsWith('yield') ? 400 : 500).json({
      success: false, code: duplicate ? 409 : 400,
      message: duplicate ? 'A bond with this code already exists.' : error.message || 'Unable to create bond.',
    });
  }
};

export const upsertBondSnapshot = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = normalizeSnapshot(req.body);
    const { yield_history, ...fields } = data;
    const latestPoint = yield_history[yield_history.length - 1];
    const existing = await Bond.findOne({ code: data.code });
    let bond;
    if (!existing) {
      bond = await Bond.create(data);
    } else {
      const { code: _code, ...setFields } = fields;
      bond = await Bond.findOneAndUpdate(
        { code: data.code },
        { $set: setFields, $push: { yield_history: latestPoint } },
        { new: true, runValidators: true },
      );
    }
    await invalidateBondCache(data.code);
    res.status(200).json({ success: true, code: 200, message: existing ? 'Bond snapshot recorded.' : 'Bond created with initial yield history.', data: bond });
  } catch (error: any) {
    res.status(error.code === 11000 ? 409 : 400).json({ success: false, code: error.code === 11000 ? 409 : 400, message: error.message || 'Unable to save bond snapshot.' });
  }
};

export const bulkUpsertBondSnapshots = async (req: Request, res: Response): Promise<void> => {
  const items = Array.isArray(req.body) ? req.body : req.body?.items;
  if (!Array.isArray(items) || !items.length) {
    res.status(400).json({ success: false, code: 400, message: 'Provide a non-empty array of bond snapshots, either as the request body or in items.' });
    return;
  }
  const results: { code: string; status: string; message?: string }[] = [];
  for (const item of items) {
    try {
      const data = normalizeSnapshot(item);
      const existing = await Bond.findOne({ code: data.code });
      if (!existing) await Bond.create(data);
      else {
        const { yield_history, code, ...fields } = data;
        await Bond.findOneAndUpdate(
          { code },
          { $set: fields, $push: { yield_history: yield_history[yield_history.length - 1] } },
          { new: true, runValidators: true },
        );
      }
      results.push({ code: data.code, status: existing ? 'updated' : 'created' });
    } catch (error: any) {
      results.push({ code: String(item?.code || 'unknown'), status: 'failed', message: error.message });
    }
  }
  await invalidateBondCache();
  const succeeded = results.filter((item) => item.status !== 'failed').length;
  res.status(200).json({ success: results.every((item) => item.status !== 'failed'), code: 200, message: `Processed ${succeeded} of ${results.length} bond snapshots.`, data: { total: results.length, succeeded, failed: results.length - succeeded, results } });
};

export const getBonds = async (req: Request, res: Response): Promise<void> => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const filter: any = {};
    if (req.query.country_code) filter.country_code = String(req.query.country_code).trim().toUpperCase();
    if (req.query.country) filter.country = new RegExp(`^${String(req.query.country).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    if (req.query.category) filter.category = new RegExp(String(req.query.category), 'i');
    if (req.query.term) filter.term_to_maturity = String(req.query.term).toUpperCase();
    if (req.query.maturity_bucket) filter.maturity_bucket = String(req.query.maturity_bucket);
    if (req.query.issuer) filter.issuer = new RegExp(String(req.query.issuer), 'i');
    const sortField = ['yield','country','name','term_to_maturity','last_updated'].includes(String(req.query.sort)) ? String(req.query.sort) : 'country';
    const sort: any = { [sortField]: String(req.query.order).toLowerCase() === 'asc' ? 1 : -1 };
    const [data, total] = await Promise.all([
      Bond.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
      Bond.countDocuments(filter),
    ]);
    res.status(200).json({ success: true, code: 200, data, pagination: { page, limit, total, total_pages: Math.ceil(total / limit), has_next: page * limit < total, has_previous: page > 1 } });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 500, message: 'Unable to fetch bonds.', error: error.message });
  }
};

export const getBondByCode = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = param(req.params.code), key = `bond:${code}:detail`;
    const cached = await getCache(key);
    if (cached) { res.status(200).json({ success: true, code: 200, fromCache: true, data: cached }); return; }
    const bond = await Bond.findOne({ code }).lean();
    if (!bond) { res.status(404).json({ success: false, code: 404, message: 'Bond not found.', details: { code } }); return; }
    await setCache(key, bond, 300);
    res.status(200).json({ success: true, code: 200, fromCache: false, data: bond });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 500, message: 'Unable to fetch bond.', error: error.message });
  }
};

export const updateBond = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = param(req.params.code);
    const existing = await Bond.findOne({ code });
    if (!existing) { res.status(404).json({ success: false, code: 404, message: 'Bond not found.', details: { code } }); return; }
    const body = { ...req.body };
    delete body.q4_forecast;
    delete body.yield_history;
    const update: any = { $set: {} };
    const allowed = ['name','country','issuer','category','percentage_change','monthly_change','yearly_change','previous_yield','highest_yield','lowest_yield','price','coupon','maturity_date','term_to_maturity','last_updated'];
    for (const field of allowed) if (body[field] !== undefined) update.$set[field] = body[field];
    if (body.term_to_maturity) {
      const term = parseTerm(body.term_to_maturity);
      if (!term) { res.status(400).json({ success: false, code: 400, message: 'Invalid term_to_maturity.' }); return; }
      Object.assign(update.$set, term);
    }
    if (body.yield !== undefined) {
      if (!isNumber(body.yield)) { res.status(400).json({ success: false, code: 400, message: 'yield must be numeric.' }); return; }
      update.$set.yield = Number(body.yield);
      const date = body.last_updated ? new Date(body.last_updated) : new Date();
      update.$set.last_updated = date;
      update.$push = { yield_history: { date, yield: Number(body.yield), percentage_change: isNumber(body.percentage_change) ? Number(body.percentage_change) : undefined } };
    }
    const bond = await Bond.findOneAndUpdate({ code }, update, { new: true, runValidators: true });
    await invalidateBondCache(code);
    res.status(200).json({ success: true, code: 200, message: 'Bond updated successfully.', data: bond });
  } catch (error: any) {
    res.status(400).json({ success: false, code: 400, message: error.message || 'Unable to update bond.' });
  }
};

export const deleteBond = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = param(req.params.code), bond = await Bond.findOneAndDelete({ code });
    if (!bond) { res.status(404).json({ success: false, code: 404, message: 'Bond not found.', details: { code } }); return; }
    await invalidateBondCache(code);
    res.status(200).json({ success: true, code: 200, message: 'Bond deleted.', data: { code, name: bond.name } });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 500, message: 'Unable to delete bond.', error: error.message });
  }
};

export const getBondYieldHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = param(req.params.code);
    const bond = await Bond.findOne({ code }).lean();
    if (!bond) { res.status(404).json({ success: false, code: 404, message: 'Bond not found.', details: { code } }); return; }
    const resolved = resolveHistoryDateRange(req.query as Record<string, unknown>);
    if (resolved.error) { res.status(400).json({ success: false, code: 400, message: resolved.error }); return; }
    const limit = Math.min(100000, Math.max(1, Number(req.query.limit) || 100000));
    const cacheKey = `bond:${code}:history:${resolved.range}:${resolved.startDate?.toISOString() || 'all'}:${resolved.endDate.toISOString()}:${limit}`;
    const cached = await getCache(cacheKey);
    if (cached) { res.status(200).json({ success: true, code: 200, fromCache: true, data: cached }); return; }
    const allHistory = (bond.yield_history || []) as any[];
    const history = resolved.range === '1w'
      ? filterHistoryByAvailableDays(allHistory, (point) => point.date, 5, resolved.endExclusive)
      : allHistory.filter((point: any) => {
          const date = new Date(point.date);
          return !Number.isNaN(date.getTime()) && (!resolved.startDate || date >= resolved.startDate) && date < resolved.endExclusive;
        }).sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime());
    const data = history.slice(0, limit);
    const responseData = {
      code, name: bond.name, country: bond.country, country_code: bond.country_code, term_to_maturity: bond.term_to_maturity, yield: bond.yield,
      yield_history: data, range: resolved.range,
      start_date: resolved.startDate?.toISOString().slice(0,10) ?? (data[0]?.date ? new Date(data[0].date).toISOString().slice(0,10) : null),
      end_date: resolved.endDate.toISOString().slice(0,10),
      pagination: { returned: data.length, total: history.length, truncated: history.length > data.length },
    };
    await setCache(cacheKey, responseData, 300);
    res.status(200).json({ success: true, code: 200, fromCache: false, data: responseData });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 500, message: 'Unable to fetch yield history.', error: error.message });
  }
};

export const addBondYieldHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = param(req.params.code), { date, yield: bondYield, percentage_change } = req.body;
    if (!isNumber(bondYield)) { res.status(400).json({ success: false, code: 400, message: 'yield must be numeric.' }); return; }
    const timestamp = date ? new Date(date) : new Date();
    if (Number.isNaN(timestamp.getTime())) { res.status(400).json({ success: false, code: 400, message: 'date must be valid.' }); return; }
    const bond = await Bond.findOneAndUpdate({ code }, { $push: { yield_history: { date: timestamp, yield: Number(bondYield), percentage_change: isNumber(percentage_change) ? Number(percentage_change) : undefined } } }, { new: true, runValidators: true });
    if (!bond) { res.status(404).json({ success: false, code: 404, message: 'Bond not found.' }); return; }
    await invalidateBondCache(code);
    res.status(201).json({ success: true, code: 201, message: 'Yield history entry appended.', data: { code, entry: bond.yield_history[bond.yield_history.length - 1], total_entries: bond.yield_history.length } });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 500, message: 'Unable to append yield history.', error: error.message });
  }
};

export const getBondCountries = async (_req: Request, res: Response): Promise<void> => {
  const countries = await Bond.distinct('country');
  res.status(200).json({ success: true, code: 200, data: countries.sort() });
};

export const getBondTerms = async (_req: Request, res: Response): Promise<void> => {
  const terms = await Bond.distinct('term_to_maturity');
  res.status(200).json({ success: true, code: 200, data: terms.sort() });
};

export const getBondMaturityBuckets = async (_req: Request, res: Response): Promise<void> => {
  res.status(200).json({ success: true, code: 200, data: [
    { value: 'bill', label: 'Bills / up to 1 year' },
    { value: 'short_term', label: 'Short-term / over 1 to 3 years' },
    { value: 'medium_term', label: 'Medium-term / over 3 to 10 years' },
    { value: 'long_term', label: 'Long-term / over 10 to 30 years' },
    { value: 'ultra_long_term', label: 'Ultra-long-term / over 30 years' },
  ] });
};

export const getBondYieldCurve = async (req: Request, res: Response): Promise<void> => {
  try {
    const country = String(req.query.country || '');
    if (!country) { res.status(400).json({ success: false, code: 400, message: 'country query parameter is required.' }); return; }
    const bonds = await Bond.find(req.query.country_code ? { country_code: String(req.query.country_code).trim().toUpperCase() } : { country: new RegExp(`^${country.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).sort({ maturity_days: 1 }).lean();
    res.status(200).json({ success: true, code: 200, data: { country, points: bonds.map((bond: any) => ({ code: bond.code, name: bond.name, term_to_maturity: bond.term_to_maturity, maturity_days: bond.maturity_days, maturity_years: bond.maturity_years, yield: bond.yield, last_updated: bond.last_updated })) } });
  } catch (error: any) {
    res.status(500).json({ success: false, code: 500, message: 'Unable to build yield curve.', error: error.message });
  }
};
