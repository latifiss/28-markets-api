import type { Request, Response } from 'express';
import { resolveHistoryDateRange, filterHistoryByRange, filterHistoryByAvailableDays } from '../utils/historyDateRange';
import Commodity from '../models/commodity.model';
import { setCache, getCache, deleteCacheByPattern } from '../lib/cache';
import { publishCommodityUpdate } from '../lib/realtime/ws';

const invalidateCache = async (code: string | null = null): Promise<void> => {
  await deleteCacheByPattern('commodities:*');
  if (code) {
    await deleteCacheByPattern(`commodity:code:${code}`);
    await deleteCacheByPattern(`commodity:pricehistory:${code}*`);
  }
};
const paramToString = (param: string | string[]): string => Array.isArray(param) ? param[0] : param;
const getDateRange = (period: string): Date | null => {
  const now = new Date();
  switch (period) {
    case '1d': return new Date(now.setDate(now.getDate() - 1));
    case '5d': return new Date(now.setDate(now.getDate() - 5));
    case '1w': return new Date(now.setDate(now.getDate() - 7));
    case '1m': case '1month': return new Date(now.setMonth(now.getMonth() - 1));
    case '3m': case '3months': return new Date(now.setMonth(now.getMonth() - 3));
    case '6m': case '6months': return new Date(now.setMonth(now.getMonth() - 6));
    case '1y': case '1year': return new Date(now.setFullYear(now.getFullYear() - 1));
    case '5y': case '5years': return new Date(now.setFullYear(now.getFullYear() - 5));
    case '10y': case '10years': return new Date(now.setFullYear(now.getFullYear() - 10));
    case '20y': case '20years': return new Date(now.setFullYear(now.getFullYear() - 20));
    default: return null;
  }
};
const numeric = (value: unknown): boolean => value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value));
const normalizeHistory = (entries: any[], fallbackDate: Date) => entries.map((entry) => ({
  date: entry.date ? new Date(entry.date) : fallbackDate,
  price: Number(entry.price),
})).filter((entry) => Number.isFinite(entry.price) && !Number.isNaN(entry.date.getTime()));
const getHistory = (commodity: any, period?: string, limit?: unknown) => {
  const startDate = period ? getDateRange(period) : null;
  const max = Math.max(1, Math.min(Number(limit) || 100, 10000));
  return (commodity.price_history || [])
    .filter((entry: any) => !startDate || new Date(entry.date) >= startDate)
    .sort((a: any, b: any) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, max);
};

export const getAllCommodities = async (_req: Request, res: Response): Promise<void> => {
  try {
    const key = 'commodities:all';
    const cached = await getCache(key);
    if (cached) { res.status(200).json({ success: true, code: 200, fromCache: true, data: cached }); return; }
    const data = await Commodity.find();
    await setCache(key, data);
    res.status(200).json({ success: true, code: 200, fromCache: false, data });
  } catch (error: any) {
    console.error('Get all commodities error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Internal server error fetching commodities', errorId: `ERR-${Date.now()}` });
  }
};

export const getCommodityByCode = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = paramToString(req.params.code), key = `commodity:code:${code}`;
    const cached = await getCache(key);
    if (cached) { res.status(200).json({ success: true, code: 200, fromCache: true, data: cached }); return; }
    const commodity = await Commodity.findOne({ code });
    if (!commodity) { res.status(404).json({ success: false, code: 404, message: 'Commodity not found', details: { code } }); return; }
    await setCache(key, commodity);
    res.status(200).json({ success: true, code: 200, fromCache: false, data: commodity });
  } catch (error: any) {
    console.error('Get commodity error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Internal server error fetching commodity', errorId: `ERR-${Date.now()}` });
  }
};

export const createCommodity = async (req: Request, res: Response): Promise<void> => {
  try {
    const { code, name, unit, category, price, percentage_change, daily_change, monthly_percentage_change, yearly_percentage_change, price_history, last_updated, q4_forecast: _ignoredForecast } = req.body;
    const required = ['code', 'name', 'unit', 'category', 'price'];
    const missingFields = required.filter((field) => req.body[field] === undefined || req.body[field] === null || req.body[field] === '');
    if (missingFields.length) { res.status(400).json({ success: false, code: 400, message: 'Missing required fields', details: { missingFields } }); return; }
    if (!numeric(price)) { res.status(400).json({ success: false, code: 400, message: 'Price must be a valid number' }); return; }
    const timestamp = last_updated ? new Date(last_updated) : new Date();
    const history = Array.isArray(price_history) && price_history.length
      ? normalizeHistory(price_history, timestamp)
      : [{ date: timestamp, price: Number(price) }];
    const commodity = await Commodity.create({
      code, name, unit, category, price: Number(price),
      percentage_change: numeric(percentage_change) ? Number(percentage_change) : 0,
      daily_change: numeric(daily_change) ? Number(daily_change) : undefined,
      monthly_percentage_change: numeric(monthly_percentage_change) ? Number(monthly_percentage_change) : undefined,
      yearly_percentage_change: numeric(yearly_percentage_change) ? Number(yearly_percentage_change) : undefined,
      price_history: history, last_updated: timestamp,
    });
    await invalidateCache(code);
    publishCommodityUpdate(code, commodity);
    res.status(201).json({ success: true, code: 201, message: 'Commodity created successfully', data: commodity });
  } catch (error: any) {
    if (error.code === 11000) { res.status(400).json({ success: false, code: 400, message: 'Commodity code already exists', details: { duplicateValue: error.keyValue?.code } }); return; }
    if (error.name === 'ValidationError') { res.status(400).json({ success: false, code: 400, message: 'Validation failed', details: { errors: Object.values(error.errors).map((e: any) => ({ field: e.path, message: e.message })) } }); return; }
    console.error('Create commodity error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Internal server error creating commodity', errorId: `ERR-${Date.now()}` });
  }
};

export const updateCommodity = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = paramToString(req.params.code);
    const { price_history: incomingHistory, q4_forecast: _ignoredForecast, price, last_updated, ...fields } = req.body;
    const existing = await Commodity.findOne({ code });
    if (!existing) { res.status(404).json({ success: false, code: 404, message: 'Commodity not found', details: { code } }); return; }
    const update: any = { $set: { ...fields } };
    if (price !== undefined) {
      if (!numeric(price)) { res.status(400).json({ success: false, code: 400, message: 'Price must be a valid number' }); return; }
      const timestamp = last_updated ? new Date(last_updated) : (Array.isArray(incomingHistory) && incomingHistory.length && incomingHistory[incomingHistory.length - 1].date ? new Date(incomingHistory[incomingHistory.length - 1].date) : new Date());
      update.$set.price = Number(price);
      update.$set.last_updated = timestamp;
      // Each scraper run appends a snapshot. Never $set/replace accumulated history.
      update.$push = { price_history: { date: timestamp, price: Number(price) } };
    } else if (last_updated) update.$set.last_updated = new Date(last_updated);
    const saved = await Commodity.findOneAndUpdate({ code }, update, { new: true, runValidators: true });
    await invalidateCache(code);
    publishCommodityUpdate(code, saved);
    res.status(200).json({ success: true, code: 200, message: 'Commodity updated successfully', data: saved });
  } catch (error: any) {
    console.error('Update commodity error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Internal server error updating commodity', errorId: `ERR-${Date.now()}` });
  }
};

export const deleteCommodity = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = paramToString(req.params.code);
    const deleted = await Commodity.findOneAndDelete({ code });
    if (!deleted) { res.status(404).json({ success: false, code: 404, message: 'Commodity not found', details: { code } }); return; }
    await invalidateCache(code);
    res.status(200).json({ success: true, code: 200, message: 'Commodity deleted successfully', data: { code: deleted.code, name: deleted.name } });
  } catch (error: any) {
    console.error('Delete commodity error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Internal server error deleting commodity', errorId: `ERR-${Date.now()}` });
  }
};

export const getCommodityHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = paramToString(req.params.code);
    const resolved = resolveHistoryDateRange({ ...req.query, range: req.query.range ?? (req.query.start_date || req.query.end_date ? undefined : req.params.period) } as Record<string, unknown>);
    if (resolved.error) { res.status(400).json({ success: false, code: 400, message: resolved.error }); return; }
    const limit = Math.min(100000, Math.max(1, Number(req.query.limit) || 100000));
    const key = `commodity:pricehistory:${code}:${resolved.range}:${resolved.startDate?.toISOString() || 'all'}:${resolved.endDate.toISOString()}:${limit}`;
    const cached = await getCache(key);
    if (cached) { res.status(200).json({ success: true, code: 200, fromCache: true, data: cached }); return; }
    const commodity = await Commodity.findOne({ code });
    if (!commodity) { res.status(404).json({ success: false, code: 404, message: 'Commodity not found', details: { code } }); return; }
    const allHistory = (commodity.price_history || []) as any[];
    const history = (resolved.range === '1w'
      ? filterHistoryByAvailableDays(allHistory, (entry) => entry.date, 5, resolved.endExclusive)
      : filterHistoryByRange(allHistory, resolved)).slice(0, limit);
    const data = {
      code, name: commodity.name, unit: commodity.unit, category: commodity.category, price: commodity.price,
      percentage_change: commodity.percentage_change, daily_change: commodity.daily_change,
      monthly_percentage_change: commodity.monthly_percentage_change, yearly_percentage_change: commodity.yearly_percentage_change,
      price_history: history, total_entries: history.length, range: resolved.range,
      start_date: resolved.startDate?.toISOString().slice(0,10) ?? (history[0]?.date ? new Date(history[0].date).toISOString().slice(0,10) : null),
      end_date: resolved.endDate.toISOString().slice(0,10), last_updated: commodity.last_updated,
    };
    await setCache(key, data, 300);
    res.status(200).json({ success: true, code: 200, fromCache: false, data });
  } catch (error: any) {
    console.error('Get commodity history error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Internal server error fetching commodity history', errorId: `ERR-${Date.now()}` });
  }
};

const appendHistory = async (code: string, entry: { date: Date; price: number }) => Commodity.findOneAndUpdate(
  { code }, { $push: { price_history: entry } }, { new: true, runValidators: true },
);

export const addCommodityHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = paramToString(req.params.code), { date, price } = req.body;
    if (!numeric(price)) { res.status(400).json({ success: false, code: 400, message: 'Price must be a valid number' }); return; }
    const entry = { date: date ? new Date(date) : new Date(), price: Number(price) };
    const commodity = await appendHistory(code, entry);
    if (!commodity) { res.status(404).json({ success: false, code: 404, message: 'Commodity not found', details: { code } }); return; }
    await invalidateCache(code);
    res.status(200).json({ success: true, code: 200, message: 'Price history added successfully', data: { code, new_price_entry: entry, total_history_entries: commodity.price_history.length } });
  } catch (error: any) {
    console.error('Add commodity history error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Internal server error adding price history', errorId: `ERR-${Date.now()}` });
  }
};

export const updateCommodityPrice = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = paramToString(req.params.code), { price, percentage_change, daily_change, monthly_percentage_change, yearly_percentage_change } = req.body;
    if (!numeric(price)) { res.status(400).json({ success: false, code: 400, message: 'Price must be a valid number' }); return; }
    const now = new Date(), update: any = { $set: { price: Number(price), last_updated: now }, $push: { price_history: { date: now, price: Number(price) } } };
    for (const field of ['percentage_change', 'daily_change', 'monthly_percentage_change', 'yearly_percentage_change']) if (req.body[field] !== undefined) update.$set[field] = Number(req.body[field]);
    const saved = await Commodity.findOneAndUpdate({ code }, update, { new: true, runValidators: true });
    if (!saved) { res.status(404).json({ success: false, code: 404, message: 'Commodity not found', details: { code } }); return; }
    await invalidateCache(code); publishCommodityUpdate(code, saved);
    res.status(200).json({ success: true, code: 200, message: 'Commodity price updated successfully', data: saved });
  } catch (error: any) {
    console.error('Update commodity price error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Internal server error updating commodity price', errorId: `ERR-${Date.now()}` });
  }
};

export const addPriceEntry = addCommodityHistory;
export const updateLatestPrice = updateCommodityPrice;

export const getCommodityHistoryByPeriod = async (req: Request, res: Response): Promise<void> => {
  const historyRequest = { ...req, query: { ...req.query, range: req.query.range ?? (req.query.start_date || req.query.end_date ? undefined : req.params.period) } } as unknown as Request;
  await getCommodityHistory(historyRequest, res);
};

export const getLatestPriceHistory = async (req: Request, res: Response): Promise<void> => {
  const historyRequest = { ...req, query: { ...req.query, range: req.query.range ?? 'all' } } as unknown as Request;
  await getCommodityHistory(historyRequest, res);
};

export const updatePriceHistoryEntry = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = paramToString(req.params.code), { entryId } = req.params, { price, date } = req.body;
    const commodity = await Commodity.findOne({ code });
    if (!commodity) { res.status(404).json({ success: false, code: 404, message: 'Commodity not found' }); return; }
    const entry: any = commodity.price_history.find((item: any) => String(item._id) === entryId);
    if (!entry) { res.status(404).json({ success: false, code: 404, message: 'Price history entry not found', details: { entryId } }); return; }
    if (price !== undefined) { if (!numeric(price)) { res.status(400).json({ success: false, code: 400, message: 'Price must be a valid number' }); return; } entry.price = Number(price); }
    if (date) entry.date = new Date(date);
    await commodity.save(); await invalidateCache(code);
    res.status(200).json({ success: true, code: 200, message: 'Price history entry updated successfully', data: { code, entry } });
  } catch (error: any) {
    console.error('Update price history entry error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Internal server error updating price history entry', errorId: `ERR-${Date.now()}` });
  }
};

export const deletePriceHistoryEntry = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = paramToString(req.params.code), commodity = await Commodity.findOne({ code });
    if (!commodity) { res.status(404).json({ success: false, code: 404, message: 'Commodity not found' }); return; }
    const entryIndex = commodity.price_history.findIndex((item: any) => String(item._id) === req.params.entryId);
    const entry: any = entryIndex >= 0 ? commodity.price_history[entryIndex] : null;
    if (!entry) { res.status(404).json({ success: false, code: 404, message: 'Price history entry not found' }); return; }
    commodity.price_history.splice(entryIndex, 1); await commodity.save(); await invalidateCache(code);
    res.status(200).json({ success: true, code: 200, message: 'Price history entry deleted successfully', data: { code, total_entries: commodity.price_history.length } });
  } catch (error: any) {
    console.error('Delete price history entry error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Internal server error deleting price history entry', errorId: `ERR-${Date.now()}` });
  }
};

export const clearPriceHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const code = paramToString(req.params.code);
    const commodity = await Commodity.findOneAndUpdate({ code }, { $set: { price_history: [] } }, { new: true });
    if (!commodity) { res.status(404).json({ success: false, code: 404, message: 'Commodity not found' }); return; }
    await invalidateCache(code);
    res.status(200).json({ success: true, code: 200, message: 'Price history cleared successfully', data: { code } });
  } catch (error: any) {
    console.error('Clear price history error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Internal server error clearing price history', errorId: `ERR-${Date.now()}` });
  }
};
