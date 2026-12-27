import type { Request, Response } from 'express';
import MutualFund from '../models/mutualFunds.model';
import { normalizeRegionCode } from '../utils/countryRegion';
import { getCache, setCache, deleteCacheByPattern } from '../lib/cache';

const CACHE = 'mutual-funds';
const numeric = (value: unknown): boolean => value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value));
const countryFilter = (country: string) => new RegExp('^' + country.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i');
const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const getPeriodStart = (period: string): Date | null | undefined => {
  const normalized = period.toLowerCase();
  if (['all', 'max', 'full'].includes(normalized)) return null;
  const now = new Date();
  if (normalized === 'ytd') return new Date(now.getFullYear(), 0, 1);
  const match = normalized.match(/^(\d+)(d|w|m|y)$/);
  if (!match) return undefined;
  const amount = Number(match[1]);
  if (match[2] === 'd') now.setDate(now.getDate() - amount);
  if (match[2] === 'w') {
    let remaining = amount * 5;
    while (remaining > 0) {
      now.setDate(now.getDate() - 1);
      if (now.getDay() !== 0 && now.getDay() !== 6) remaining -= 1;
    }
  }
  if (match[2] === 'm') now.setMonth(now.getMonth() - amount);
  if (match[2] === 'y') now.setFullYear(now.getFullYear() - amount);
  return now;
};
const codeValue = (value: unknown) => String(value || '').trim().toLowerCase();
const invalidateCache = async (country?: string, code?: string): Promise<void> => {
  await deleteCacheByPattern(`${CACHE}:*`);
  if (country && code) await deleteCacheByPattern(`${CACHE}:${country.toLowerCase()}:${code.toLowerCase()}:*`);
};

function normalize(input: any) {
  const country = String(input.country || '').trim();
  const code = codeValue(input.code);
  const name = String(input.name || '').trim();
  const provider = String(input.provider || '').trim();
  const category = String(input.category || '').trim();
  const currency = String(input.currency || '').trim().toUpperCase();
  if (!country || !code || !name || !provider || !category || !currency || !numeric(input.nav) || Number(input.nav) < 0) {
    throw new Error('Required fields: country, code, name, provider, category, currency, and non-negative nav.');
  }
  const observedAt = input.nav_date ? new Date(input.nav_date) : input.last_updated ? new Date(input.last_updated) : new Date();
  if (Number.isNaN(observedAt.getTime())) throw new Error('nav_date must be a valid date.');
  const history = Array.isArray(input.nav_history) ? input.nav_history.map((point: any) => {
    if (!numeric(point.nav) || Number(point.nav) < 0) throw new Error('Every nav_history entry needs a non-negative nav.');
    const date = point.date ? new Date(point.date) : observedAt;
    if (Number.isNaN(date.getTime())) throw new Error('nav_history contains an invalid date.');
    return { ...point, date, nav: Number(point.nav) };
  }) : [];
  if (!history.length) history.push({ date: observedAt, nav: Number(input.nav), percentage_change: numeric(input.percentage_change) ? Number(input.percentage_change) : undefined });
  return { ...input, country, code, name, provider: provider, category, currency, nav: Number(input.nav), nav_date: observedAt, nav_history: history, last_updated: input.last_updated ? new Date(input.last_updated) : new Date() };
}

function sendError(res: Response, error: any, fallback: string): void {
  const duplicate = error?.code === 11000;
  const invalid = error?.name === 'ValidationError' || error?.name === 'StrictModeError' || (error instanceof Error && (error.message.startsWith('Required fields') || error.message.includes('must be') || error.message.includes('needs') || error.message.includes('invalid date')));
  const status = duplicate ? 409 : invalid ? 400 : 500;
  res.status(status).json({ success: false, code: status, message: duplicate ? 'This code already exists for the selected country.' : error?.message || fallback });
}

export const createMutualFund = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = normalize(req.body);
    const record = await MutualFund.create(data);
    await invalidateCache(data.country, data.code);
    res.status(201).json({ success: true, code: 201, message: 'Mutual fund created successfully.', data: record });
  } catch (error: any) { sendError(res, error, 'Unable to create mutual fund.'); }
};

export const upsertMutualFund = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = normalize(req.body);
    const { nav_history, ...fields } = data;
    const filter = { country: countryFilter(data.country), code: data.code };
    const existing = await MutualFund.findOne(filter);
    const record = existing
      ? await MutualFund.findOneAndUpdate(filter, { $set: fields, $push: { nav_history: { $each: nav_history } } }, { new: true, runValidators: true })
      : await MutualFund.create(data);
    await invalidateCache(data.country, data.code);
    res.status(200).json({ success: true, code: 200, message: existing ? 'Mutual fund snapshot updated.' : 'Mutual fund created.', data: record });
  } catch (error: any) { sendError(res, error, 'Unable to upsert mutual fund.'); }
};

export const bulkUpsertMutualFunds = async (req: Request, res: Response): Promise<void> => {
  const items = Array.isArray(req.body) ? req.body : req.body?.items;
  if (!Array.isArray(items) || !items.length || items.length > 1000) {
    res.status(400).json({ success: false, code: 400, message: 'Provide between 1 and 1000 records in the request body or items.' }); return;
  }
  const results: Array<{ country: string; code: string; status: string; message?: string }> = [];
  for (const item of items) {
    try {
      const data = normalize(item);
      const { nav_history, ...fields } = data;
      const filter = { country: countryFilter(data.country), code: data.code };
      const existing = await MutualFund.findOne(filter);
      if (existing) await MutualFund.findOneAndUpdate(filter, { $set: fields, $push: { nav_history: { $each: nav_history } } }, { new: true, runValidators: true });
      else await MutualFund.create(data);
      results.push({ country: data.country, code: data.code, status: existing ? 'updated' : 'created' });
    } catch (error: any) {
      results.push({ country: String(item?.country || ''), code: codeValue(item?.code), status: 'failed', message: error.message });
    }
  }
  await invalidateCache();
  const succeeded = results.filter((item) => item.status !== 'failed').length;
  res.status(200).json({ success: succeeded === results.length, code: 200, message: `Processed ${succeeded} of ${results.length} mutual funds.`, data: { total: results.length, succeeded, failed: results.length - succeeded, results } });
};

export const getMutualFunds = async (req: Request, res: Response): Promise<void> => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const filter: any = {};
    if (req.query.country_code) filter.country_code = String(req.query.country_code).trim().toUpperCase();
    if (req.query.region) filter.region = normalizeRegionCode(req.query.region);
    if (req.query.country) filter.country = countryFilter(String(req.query.country));
    if (req.query.region) filter.region = normalizeRegionCode(req.query.region);
    if (req.query.category) filter.category = new RegExp(escapeRegex(String(req.query.category)), 'i');
    if (req.query.status) filter.status = String(req.query.status);
    if (req.query.currency) filter.currency = String(req.query.currency).toUpperCase();
    if (req.query.search) {
      const term = escapeRegex(String(req.query.search));
      filter.$or = [{ name: new RegExp(term, 'i') }, { code: new RegExp(term, 'i') }, { provider: new RegExp(term, 'i') }];
    }
    const sortField = ['name','country','category','nav','nav_date','assets_under_management','last_updated'].includes(String(req.query.sort)) ? String(req.query.sort) : 'country';
    const sort = { [sortField]: String(req.query.order).toLowerCase() === 'asc' ? 1 : -1 } as any;
    const [data, total] = await Promise.all([MutualFund.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(), MutualFund.countDocuments(filter)]);
    res.status(200).json({ success: true, code: 200, data, pagination: { page, limit, total, total_pages: Math.ceil(total / limit), has_next: page * limit < total, has_previous: page > 1 } });
  } catch (error: any) { res.status(500).json({ success: false, code: 500, message: 'Unable to fetch mutual funds.', error: error.message }); }
};

export const getMutualFundCountries = async (_req: Request, res: Response): Promise<void> => {
  try {
    const data = await MutualFund.distinct('country');
    res.status(200).json({ success: true, code: 200, data: data.sort((a: string, b: string) => a.localeCompare(b)) });
  } catch (error: any) { res.status(500).json({ success: false, code: 500, message: 'Unable to fetch countries.', error: error.message }); }
};

export const getMutualFundCategories = async (req: Request, res: Response): Promise<void> => {
  try {
    const filter: Record<string, any> = {};
    if (req.query.country_code) filter.country_code = String(req.query.country_code).trim().toUpperCase();
    if (req.query.region) filter.region = normalizeRegionCode(req.query.region);
    if (req.query.country) filter.country = countryFilter(String(req.query.country));
    if (req.query.region) filter.region = normalizeRegionCode(req.query.region);
    const data = await MutualFund.distinct('category', filter);
    res.status(200).json({ success: true, code: 200, data: data.sort((a: string, b: string) => a.localeCompare(b)) });
  } catch (error: any) { res.status(500).json({ success: false, code: 500, message: 'Unable to fetch categories.', error: error.message }); }
};

export const getLatestMutualFunds = async (req: Request, res: Response): Promise<void> => {
  try {
    const filter: any = {};
    if (req.query.country) filter.country = countryFilter(String(req.query.country));
    if (req.query.region) filter.region = normalizeRegionCode(req.query.region);
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const data = await MutualFund.find(filter).sort({ nav_date: -1, _id: -1 }).limit(limit).lean();
    res.status(200).json({ success: true, code: 200, data });
  } catch (error: any) { res.status(500).json({ success: false, code: 500, message: 'Unable to fetch latest mutual funds.', error: error.message }); }
};

export const getMutualFundByCountryAndCode = async (req: Request, res: Response): Promise<void> => {
  try {
    const country = String(req.params.country);
    const code = codeValue(req.params.code);
    const key = `${CACHE}:${country.toLowerCase()}:${code}:detail`;
    const cached = await getCache(key);
    if (cached) { res.status(200).json({ success: true, code: 200, fromCache: true, data: cached }); return; }
    const data = await MutualFund.findOne({ country: countryFilter(country), code }).lean();
    if (!data) { res.status(404).json({ success: false, code: 404, message: 'Mutual fund not found.' }); return; }
    await setCache(key, data, 60);
    res.status(200).json({ success: true, code: 200, fromCache: false, data });
  } catch (error: any) { res.status(500).json({ success: false, code: 500, message: 'Unable to fetch mutual fund.', error: error.message }); }
};

export const getMutualFundHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const record = await MutualFund.findOne({ country: countryFilter(String(req.params.country)), code: codeValue(req.params.code) }).select(`country code name currency nav_history`).lean() as any;
    if (!record) { res.status(404).json({ success: false, code: 404, message: 'Mutual fund not found.' }); return; }
    let history = Array.isArray(record.nav_history) ? record.nav_history : [];
    if (req.query.from || req.query.to) {
      const from = req.query.from ? new Date(String(req.query.from)) : null;
      const to = req.query.to ? new Date(String(req.query.to)) : new Date();
      if ((from && Number.isNaN(from.getTime())) || Number.isNaN(to.getTime())) { res.status(400).json({ success: false, code: 400, message: 'from and to must be valid dates.' }); return; }
      history = history.filter((point: any) => (!from || new Date(point.date) >= from) && new Date(point.date) <= to);
    } else if (req.query.period) {
      const start = getPeriodStart(String(req.query.period));
      if (start === undefined) { res.status(400).json({ success: false, code: 400, message: 'period must use 1d, 1w, 1m, 3m, 6m, ytd, 1y, 5y or all.' }); return; }
      if (start) history = history.filter((point: any) => new Date(point.date) >= start);
    }
    history.sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime());
    res.status(200).json({ success: true, code: 200, data: { country: record.country, code: record.code, name: record.name, currency: record.currency, history, count: history.length } });
  } catch (error: any) { res.status(500).json({ success: false, code: 500, message: 'Unable to fetch mutual fund history.', error: error.message }); }
};

export const addMutualFundHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const nav = req.body.nav;
    const date = req.body.date ? new Date(req.body.date) : new Date();
    if (!numeric(nav) || Number(nav) < 0 || Number.isNaN(date.getTime())) { res.status(400).json({ success: false, code: 400, message: 'A non-negative numeric nav and valid date are required.' }); return; }
    const record = await MutualFund.findOneAndUpdate(
      { country: countryFilter(String(req.params.country)), code: codeValue(req.params.code) },
      { $push: { nav_history: { date, nav: Number(nav), percentage_change: numeric(req.body.percentage_change) ? Number(req.body.percentage_change) : undefined } }, $set: { nav: Number(nav), nav_date: date, last_updated: new Date() } },
      { new: true, runValidators: true },
    );
    if (!record) { res.status(404).json({ success: false, code: 404, message: 'Mutual fund not found.' }); return; }
    await invalidateCache(String(req.params.country), String(req.params.code));
    res.status(200).json({ success: true, code: 200, message: 'Mutual fund history point added.', data: record });
  } catch (error: any) { sendError(res, error, 'Unable to add mutual fund history.'); }
};

export const updateMutualFund = async (req: Request, res: Response): Promise<void> => {
  try {
    const update = { ...req.body };
    for (const field of ['_id','id','code','country','createdAt','updatedAt','nav_history']) delete (update as any)[field];
    if (!Object.keys(update).length) { res.status(400).json({ success: false, code: 400, message: 'Provide at least one supported field to update.' }); return; }
    (update as any).last_updated = new Date();
    const record = await MutualFund.findOneAndUpdate(
      { country: countryFilter(String(req.params.country)), code: codeValue(req.params.code) },
      { $set: update }, { new: true, runValidators: true, strict: 'throw' },
    );
    if (!record) { res.status(404).json({ success: false, code: 404, message: 'Mutual fund not found.' }); return; }
    await invalidateCache(String(req.params.country), String(req.params.code));
    res.status(200).json({ success: true, code: 200, message: 'Mutual fund updated successfully.', data: record });
  } catch (error: any) { sendError(res, error, 'Unable to update mutual fund.'); }
};

export const deleteMutualFund = async (req: Request, res: Response): Promise<void> => {
  try {
    const record = await MutualFund.findOneAndDelete({ country: countryFilter(String(req.params.country)), code: codeValue(req.params.code) });
    if (!record) { res.status(404).json({ success: false, code: 404, message: 'Mutual fund not found.' }); return; }
    await invalidateCache(String(req.params.country), String(req.params.code));
    res.status(200).json({ success: true, code: 200, message: 'Mutual fund deleted successfully.' });
  } catch (error: any) { res.status(500).json({ success: false, code: 500, message: 'Unable to delete mutual fund.', error: error.message }); }
};
, 'i');
const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\const countryFilter = (country: string) => new RegExp('^' + country.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\$&') + '$', 'i');
');
const codeValue = (value: unknown) => String(value || '').trim().toLowerCase();
const invalidateCache = async (country?: string, code?: string): Promise<void> => {
  await deleteCacheByPattern(`${CACHE}:*`);
  if (country && code) await deleteCacheByPattern(`${CACHE}:${country.toLowerCase()}:${code.toLowerCase()}:*`);
};

function normalize(input: any) {
  const country = String(input.country || '').trim();
  const code = codeValue(input.code);
  const name = String(input.name || '').trim();
  const provider = String(input.provider || '').trim();
  const category = String(input.category || '').trim();
  const currency = String(input.currency || '').trim().toUpperCase();
  if (!country || !code || !name || !provider || !category || !currency || !numeric(input.nav) || Number(input.nav) < 0) {
    throw new Error('Required fields: country, code, name, provider, category, currency, and non-negative nav.');
  }
  const observedAt = input.nav_date ? new Date(input.nav_date) : input.last_updated ? new Date(input.last_updated) : new Date();
  if (Number.isNaN(observedAt.getTime())) throw new Error('nav_date must be a valid date.');
  const history = Array.isArray(input.nav_history) ? input.nav_history.map((point: any) => {
    if (!numeric(point.nav) || Number(point.nav) < 0) throw new Error('Every nav_history entry needs a non-negative nav.');
    const date = point.date ? new Date(point.date) : observedAt;
    if (Number.isNaN(date.getTime())) throw new Error('nav_history contains an invalid date.');
    return { ...point, date, nav: Number(point.nav) };
  }) : [];
  if (!history.length) history.push({ date: observedAt, nav: Number(input.nav), percentage_change: numeric(input.percentage_change) ? Number(input.percentage_change) : undefined });
  return { ...input, country, code, name, provider: provider, category, currency, nav: Number(input.nav), nav_date: observedAt, nav_history: history, last_updated: input.last_updated ? new Date(input.last_updated) : new Date() };
}

function sendError(res: Response, error: any, fallback: string): void {
  const duplicate = error?.code === 11000;
  const invalid = error instanceof Error && (error.message.startsWith('Required fields') || error.message.includes('must be') || error.message.includes('needs') || error.message.includes('invalid date'));
  const status = duplicate ? 409 : invalid ? 400 : 500;
  res.status(status).json({ success: false, code: status, message: duplicate ? 'This code already exists for the selected country.' : error?.message || fallback });
}

export const createMutualFund = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = normalize(req.body);
    const record = await MutualFund.create(data);
    await invalidateCache(data.country, data.code);
    res.status(201).json({ success: true, code: 201, message: 'Mutual fund created successfully.', data: record });
  } catch (error: any) { sendError(res, error, 'Unable to create mutual fund.'); }
};

export const upsertMutualFund = async (req: Request, res: Response): Promise<void> => {
  try {
    const data = normalize(req.body);
    const { nav_history, ...fields } = data;
    const filter = { country: countryFilter(data.country), code: data.code };
    const existing = await MutualFund.findOne(filter);
    const record = existing
      ? await MutualFund.findOneAndUpdate(filter, { $set: fields, $push: { nav_history: { $each: nav_history } } }, { new: true, runValidators: true })
      : await MutualFund.create(data);
    await invalidateCache(data.country, data.code);
    res.status(200).json({ success: true, code: 200, message: existing ? 'Mutual fund snapshot updated.' : 'Mutual fund created.', data: record });
  } catch (error: any) { sendError(res, error, 'Unable to upsert mutual fund.'); }
};

export const bulkUpsertMutualFunds = async (req: Request, res: Response): Promise<void> => {
  const items = Array.isArray(req.body) ? req.body : req.body?.items;
  if (!Array.isArray(items) || !items.length || items.length > 1000) {
    res.status(400).json({ success: false, code: 400, message: 'Provide between 1 and 1000 records in the request body or items.' }); return;
  }
  const results: Array<{ country: string; code: string; status: string; message?: string }> = [];
  for (const item of items) {
    try {
      const data = normalize(item);
      const { nav_history, ...fields } = data;
      const filter = { country: countryFilter(data.country), code: data.code };
      const existing = await MutualFund.findOne(filter);
      if (existing) await MutualFund.findOneAndUpdate(filter, { $set: fields, $push: { nav_history: { $each: nav_history } } }, { new: true, runValidators: true });
      else await MutualFund.create(data);
      results.push({ country: data.country, code: data.code, status: existing ? 'updated' : 'created' });
    } catch (error: any) {
      results.push({ country: String(item?.country || ''), code: codeValue(item?.code), status: 'failed', message: error.message });
    }
  }
  await invalidateCache();
  const succeeded = results.filter((item) => item.status !== 'failed').length;
  res.status(200).json({ success: succeeded === results.length, code: 200, message: `Processed ${succeeded} of ${results.length} mutual funds.`, data: { total: results.length, succeeded, failed: results.length - succeeded, results } });
};

export const getMutualFunds = async (req: Request, res: Response): Promise<void> => {
  try {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const filter: any = {};
    if (req.query.country) filter.country = countryFilter(String(req.query.country));
    if (req.query.region) filter.region = normalizeRegionCode(req.query.region);
    if (req.query.category) filter.category = new RegExp(String(req.query.category), 'i');
    if (req.query.status) filter.status = String(req.query.status);
    if (req.query.currency) filter.currency = String(req.query.currency).toUpperCase();
    if (req.query.search) {
      const term = String(req.query.search);
      filter.$or = [{ name: new RegExp(term, 'i') }, { code: new RegExp(term, 'i') }, { provider: new RegExp(term, 'i') }];
    }
    const sortField = ['name','country','category','nav','nav_date','assets_under_management','last_updated'].includes(String(req.query.sort)) ? String(req.query.sort) : 'country';
    const sort = { [sortField]: String(req.query.order).toLowerCase() === 'asc' ? 1 : -1 } as any;
    const [data, total] = await Promise.all([MutualFund.find(filter).sort(sort).skip((page - 1) * limit).limit(limit).lean(), MutualFund.countDocuments(filter)]);
    res.status(200).json({ success: true, code: 200, data, pagination: { page, limit, total, total_pages: Math.ceil(total / limit), has_next: page * limit < total, has_previous: page > 1 } });
  } catch (error: any) { res.status(500).json({ success: false, code: 500, message: 'Unable to fetch mutual funds.', error: error.message }); }
};

export const getMutualFundCountries = async (_req: Request, res: Response): Promise<void> => {
  try {
    const data = await MutualFund.distinct('country');
    res.status(200).json({ success: true, code: 200, data: data.sort((a: string, b: string) => a.localeCompare(b)) });
  } catch (error: any) { res.status(500).json({ success: false, code: 500, message: 'Unable to fetch countries.', error: error.message }); }
};

export const getMutualFundCategories = async (req: Request, res: Response): Promise<void> => {
  try {
    const filter = req.query.country ? { country: countryFilter(String(req.query.country)) } : {};
    const data = await MutualFund.distinct('category', filter);
    res.status(200).json({ success: true, code: 200, data: data.sort((a: string, b: string) => a.localeCompare(b)) });
  } catch (error: any) { res.status(500).json({ success: false, code: 500, message: 'Unable to fetch categories.', error: error.message }); }
};

export const getLatestMutualFunds = async (req: Request, res: Response): Promise<void> => {
  try {
    const filter: any = {};
    if (req.query.country) filter.country = countryFilter(String(req.query.country));
    if (req.query.region) filter.region = normalizeRegionCode(req.query.region);
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const data = await MutualFund.find(filter).sort({ nav_date: -1, _id: -1 }).limit(limit).lean();
    res.status(200).json({ success: true, code: 200, data });
  } catch (error: any) { res.status(500).json({ success: false, code: 500, message: 'Unable to fetch latest mutual funds.', error: error.message }); }
};

export const getMutualFundByCountryAndCode = async (req: Request, res: Response): Promise<void> => {
  try {
    const country = String(req.params.country);
    const code = codeValue(req.params.code);
    const key = `${CACHE}:${country.toLowerCase()}:${code}:detail`;
    const cached = await getCache(key);
    if (cached) { res.status(200).json({ success: true, code: 200, fromCache: true, data: cached }); return; }
    const data = await MutualFund.findOne({ country: countryFilter(country), code }).lean();
    if (!data) { res.status(404).json({ success: false, code: 404, message: 'Mutual fund not found.' }); return; }
    await setCache(key, data, 60);
    res.status(200).json({ success: true, code: 200, fromCache: false, data });
  } catch (error: any) { res.status(500).json({ success: false, code: 500, message: 'Unable to fetch mutual fund.', error: error.message }); }
};

export const getMutualFundHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const record = await MutualFund.findOne({ country: countryFilter(String(req.params.country)), code: codeValue(req.params.code) }).select(`country code name currency nav_history`).lean() as any;
    if (!record) { res.status(404).json({ success: false, code: 404, message: 'Mutual fund not found.' }); return; }
    let history = Array.isArray(record.nav_history) ? record.nav_history : [];
    if (req.query.from || req.query.to) {
      const from = req.query.from ? new Date(String(req.query.from)) : null;
      const to = req.query.to ? new Date(String(req.query.to)) : new Date();
      if ((from && Number.isNaN(from.getTime())) || Number.isNaN(to.getTime())) { res.status(400).json({ success: false, code: 400, message: 'from and to must be valid dates.' }); return; }
      history = history.filter((point: any) => (!from || new Date(point.date) >= from) && new Date(point.date) <= to);
    } else if (req.query.period && !['all','max','full'].includes(String(req.query.period).toLowerCase())) {
      const match = String(req.query.period).toLowerCase().match(/^(\d+)(d|w|m|y)$/);
      if (!match) { res.status(400).json({ success: false, code: 400, message: 'period must use 1d, 1w, 1m, 3m, 6m, 1y, 5y or all.' }); return; }
      const start = new Date(), n = Number(match[1]);
      if (match[2] === 'd') start.setDate(start.getDate() - n);
      if (match[2] === 'w') start.setDate(start.getDate() - n * 7);
      if (match[2] === 'm') start.setMonth(start.getMonth() - n);
      if (match[2] === 'y') start.setFullYear(start.getFullYear() - n);
      history = history.filter((point: any) => new Date(point.date) >= start);
    }
    history.sort((a: any, b: any) => new Date(a.date).getTime() - new Date(b.date).getTime());
    res.status(200).json({ success: true, code: 200, data: { country: record.country, code: record.code, name: record.name, currency: record.currency, history, count: history.length } });
  } catch (error: any) { res.status(500).json({ success: false, code: 500, message: 'Unable to fetch mutual fund history.', error: error.message }); }
};

export const addMutualFundHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const nav = req.body.nav;
    const date = req.body.date ? new Date(req.body.date) : new Date();
    if (!numeric(nav) || Number(nav) < 0 || Number.isNaN(date.getTime())) { res.status(400).json({ success: false, code: 400, message: 'A non-negative numeric nav and valid date are required.' }); return; }
    const record = await MutualFund.findOneAndUpdate(
      { country: countryFilter(String(req.params.country)), code: codeValue(req.params.code) },
      { $push: { nav_history: { date, nav: Number(nav), percentage_change: numeric(req.body.percentage_change) ? Number(req.body.percentage_change) : undefined } }, $set: { nav: Number(nav), nav_date: date, last_updated: new Date() } },
      { new: true, runValidators: true },
    );
    if (!record) { res.status(404).json({ success: false, code: 404, message: 'Mutual fund not found.' }); return; }
    await invalidateCache(String(req.params.country), String(req.params.code));
    res.status(200).json({ success: true, code: 200, message: 'Mutual fund history point added.', data: record });
  } catch (error: any) { sendError(res, error, 'Unable to add mutual fund history.'); }
};

export const updateMutualFund = async (req: Request, res: Response): Promise<void> => {
  try {
    const update = { ...req.body };
    for (const field of ['_id','id','code','country','createdAt','updatedAt','nav_history']) delete (update as any)[field];
    if (!Object.keys(update).length) { res.status(400).json({ success: false, code: 400, message: 'Provide at least one supported field to update.' }); return; }
    (update as any).last_updated = new Date();
    const record = await MutualFund.findOneAndUpdate(
      { country: countryFilter(String(req.params.country)), code: codeValue(req.params.code) },
      { $set: update }, { new: true, runValidators: true, strict: 'throw' },
    );
    if (!record) { res.status(404).json({ success: false, code: 404, message: 'Mutual fund not found.' }); return; }
    await invalidateCache(String(req.params.country), String(req.params.code));
    res.status(200).json({ success: true, code: 200, message: 'Mutual fund updated successfully.', data: record });
  } catch (error: any) { sendError(res, error, 'Unable to update mutual fund.'); }
};

export const deleteMutualFund = async (req: Request, res: Response): Promise<void> => {
  try {
    const record = await MutualFund.findOneAndDelete({ country: countryFilter(String(req.params.country)), code: codeValue(req.params.code) });
    if (!record) { res.status(404).json({ success: false, code: 404, message: 'Mutual fund not found.' }); return; }
    await invalidateCache(String(req.params.country), String(req.params.code));
    res.status(200).json({ success: true, code: 200, message: 'Mutual fund deleted successfully.' });
  } catch (error: any) { res.status(500).json({ success: false, code: 500, message: 'Unable to delete mutual fund.', error: error.message }); }
};
