import type { Request, Response } from 'express';
import Pump from '../models/pump.model';
import { deleteCacheByPattern, getOrSetCache } from '../lib/cache';

const invalidatePumpCache = async (): Promise<void> => {
  await deleteCacheByPattern('pumps:*');
};

const paramToString = (param: string | string[]): string =>
  (Array.isArray(param) ? param[0] : param).trim().toUpperCase();

const isValidNumber = (value: unknown): boolean =>
  value !== undefined && value !== null && value !== '' &&
  Number.isFinite(Number(value)) && Number(value) >= 0;

const percentageChange = (current: number, previous?: number): number => {
  if (previous === undefined || previous === 0) return 0;
  return Number((((current - previous) / previous) * 100).toFixed(2));
};

const normalizeDate = (value: unknown): Date | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(value + 'T00:00:00.000Z');
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : date;
};

export const getAllPumps = async (_req: Request, res: Response): Promise<void> => {
  try {
    const data = await getOrSetCache('pumps:all', () =>
      Pump.find().select('-__v').sort({ brand: 1 }).lean(), 60);
    res.status(200).json({ success: true, code: 200, data });
  } catch (error) {
    console.error('Get pumps error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Unable to fetch pump prices' });
  }
};

export const getPumpBrands = async (_req: Request, res: Response): Promise<void> => {
  try {
    const data = await getOrSetCache('pumps:brands', () =>
      Pump.find().select({ _id: 0, brand: 1, brand_code: 1 }).sort({ brand: 1 }).lean(), 300);
    res.status(200).json({ success: true, code: 200, total: data.length, data });
  } catch (error) {
    console.error('Get pump brands error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Unable to fetch pump brands' });
  }
};

export const getPumpByBrandCode = async (req: Request, res: Response): Promise<void> => {
  try {
    const brandCode = paramToString(req.params.brand_code);
    const data = await getOrSetCache('pumps:brand:' + brandCode, () =>
      Pump.findOne({ brand_code: brandCode }).select('-__v').lean(), 60);
    if (!data) {
      res.status(404).json({ success: false, code: 404, message: 'Pump brand not found', details: { brand_code: brandCode } });
      return;
    }
    res.status(200).json({ success: true, code: 200, data });
  } catch (error) {
    console.error('Get pump brand error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Unable to fetch pump brand' });
  }
};

export const createPump = async (req: Request, res: Response): Promise<void> => {
  try {
    const body = req.body || {};
    const required = ['code', 'brand_code', 'brand', 'petrol_price', 'diesel_price'];
    const missingFields = required.filter((field) =>
      body[field] === undefined || body[field] === null || body[field] === '');
    if (missingFields.length) {
      res.status(400).json({ success: false, code: 400, message: 'Missing required fields', details: { missingFields } });
      return;
    }
    if (!isValidNumber(body.petrol_price) || !isValidNumber(body.diesel_price)) {
      res.status(400).json({ success: false, code: 400, message: 'Petrol and diesel prices must be valid non-negative numbers' });
      return;
    }

    const timestamp = body.last_updated ? new Date(body.last_updated) : new Date();
    if (Number.isNaN(timestamp.getTime())) {
      res.status(400).json({ success: false, code: 400, message: 'last_updated must be a valid date' });
      return;
    }
    const history = Array.isArray(body.price_history)
      ? body.price_history.map((entry: any) => ({
          date: new Date(entry.date),
          petrol_price: Number(entry.petrol_price),
          diesel_price: Number(entry.diesel_price),
        })).filter((entry: any) =>
          !Number.isNaN(entry.date.getTime()) &&
          Number.isFinite(entry.petrol_price) && entry.petrol_price >= 0 &&
          Number.isFinite(entry.diesel_price) && entry.diesel_price >= 0)
      : [];
    history.sort((a: any, b: any) => a.date.getTime() - b.date.getTime());
    const previous = history.length ? history[history.length - 1] : undefined;
    const currentPetrolPrice = Number(body.petrol_price);
    const currentDieselPrice = Number(body.diesel_price);
    const latestHistory = history[history.length - 1];
    if (!latestHistory ||
        latestHistory.date.getTime() !== timestamp.getTime() ||
        latestHistory.petrol_price !== currentPetrolPrice ||
        latestHistory.diesel_price !== currentDieselPrice) {
      history.push({ date: timestamp, petrol_price: currentPetrolPrice, diesel_price: currentDieselPrice });
    }

    const pump = await Pump.create({
      code: String(body.code).trim().toUpperCase(),
      brand_code: String(body.brand_code).trim().toUpperCase(),
      brand: body.brand,
      petrol_code: body.petrol_code || 'PMS',
      petrol_price: Number(body.petrol_price),
      petrol_unit: body.petrol_unit || 'litre',
      petrol_price_percentage_change: percentageChange(currentPetrolPrice, previous?.petrol_price),
      diesel_code: body.diesel_code || 'AGO',
      diesel_price: Number(body.diesel_price),
      diesel_unit: body.diesel_unit || 'litre',
      diesel_price_percentage_change: percentageChange(currentDieselPrice, previous?.diesel_price),
      currency: body.currency || 'GHS',
      price_history: history,
      last_updated: timestamp,
    });
    await invalidatePumpCache();
    res.status(201).json({ success: true, code: 201, message: 'Pump brand created successfully', data: pump });
  } catch (error: any) {
    if (error?.code === 11000) {
      res.status(409).json({ success: false, code: 409, message: 'A pump brand with this code already exists', details: error.keyValue });
      return;
    }
    if (error?.name === 'ValidationError') {
      res.status(400).json({ success: false, code: 400, message: 'Validation failed', details: Object.values(error.errors).map((item: any) => ({ field: item.path, message: item.message })) });
      return;
    }
    console.error('Create pump error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Unable to create pump brand' });
  }
};

export const updatePump = async (req: Request, res: Response): Promise<void> => {
  try {
    const brandCode = paramToString(req.params.brand_code);
    const existing = await Pump.findOne({ brand_code: brandCode });
    if (!existing) {
      res.status(404).json({ success: false, code: 404, message: 'Pump brand not found', details: { brand_code: brandCode } });
      return;
    }

    const body = req.body || {};
    const allowedTextFields = ['code', 'brand_code', 'brand', 'petrol_code', 'petrol_unit', 'diesel_code', 'diesel_unit', 'currency'];
    const update: Record<string, unknown> = {};
    for (const field of allowedTextFields) {
      if (body[field] !== undefined) update[field] = body[field];
    }
    if (body.petrol_price !== undefined && !isValidNumber(body.petrol_price)) {
      res.status(400).json({ success: false, code: 400, message: 'petrol_price must be a valid non-negative number' });
      return;
    }
    if (body.diesel_price !== undefined && !isValidNumber(body.diesel_price)) {
      res.status(400).json({ success: false, code: 400, message: 'diesel_price must be a valid non-negative number' });
      return;
    }

    const petrolChanged = body.petrol_price !== undefined && Number(body.petrol_price) !== existing.petrol_price;
    const dieselChanged = body.diesel_price !== undefined && Number(body.diesel_price) !== existing.diesel_price;
    if (body.petrol_price !== undefined) update.petrol_price = Number(body.petrol_price);
    if (body.diesel_price !== undefined) update.diesel_price = Number(body.diesel_price);

    const timestamp = body.last_updated ? new Date(body.last_updated) : new Date();
    if (body.last_updated && Number.isNaN(timestamp.getTime())) {
      res.status(400).json({ success: false, code: 400, message: 'last_updated must be a valid date' });
      return;
    }

    if (petrolChanged || dieselChanged) {
      update.last_updated = timestamp;
      if (petrolChanged) update.petrol_price_percentage_change = percentageChange(Number(body.petrol_price), existing.petrol_price);
      if (dieselChanged) update.diesel_price_percentage_change = percentageChange(Number(body.diesel_price), existing.diesel_price);
    } else if (body.last_updated) {
      update.last_updated = timestamp;
    }

    const updateOperation: any = { $set: update };
    if (petrolChanged || dieselChanged) {
      updateOperation.$push = {
        price_history: {
          date: timestamp,
          petrol_price: body.petrol_price === undefined ? existing.petrol_price : Number(body.petrol_price),
          diesel_price: body.diesel_price === undefined ? existing.diesel_price : Number(body.diesel_price),
        },
      };
    }

    const saved = await Pump.findOneAndUpdate({ brand_code: brandCode }, updateOperation, { new: true, runValidators: true });
    await invalidatePumpCache();
    res.status(200).json({ success: true, code: 200, message: 'Pump brand updated successfully', data: saved });
  } catch (error: any) {
    if (error?.code === 11000) {
      res.status(409).json({ success: false, code: 409, message: 'A pump brand with this code already exists' });
      return;
    }
    console.error('Update pump error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Unable to update pump brand' });
  }
};

export const deletePump = async (req: Request, res: Response): Promise<void> => {
  try {
    const brandCode = paramToString(req.params.brand_code);
    const deleted = await Pump.findOneAndDelete({ brand_code: brandCode });
    if (!deleted) {
      res.status(404).json({ success: false, code: 404, message: 'Pump brand not found', details: { brand_code: brandCode } });
      return;
    }
    await invalidatePumpCache();
    res.status(200).json({ success: true, code: 200, message: 'Pump brand deleted successfully', data: { code: deleted.code, brand_code: deleted.brand_code } });
  } catch (error) {
    console.error('Delete pump error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Unable to delete pump brand' });
  }
};

const getAveragePriceByDate = async (
  req: Request,
  res: Response,
  field: 'petrol_price' | 'diesel_price',
  label: 'petrol' | 'diesel',
): Promise<void> => {
  try {
    const date = normalizeDate(req.query.date);
    if (!date) {
      res.status(400).json({ success: false, code: 400, message: 'A valid date query is required in YYYY-MM-DD format', details: { date: req.query.date ?? null } });
      return;
    }
    const nextDate = new Date(date.getTime() + 86400000);
    const cacheKey = 'pumps:average:' + label + ':' + date.toISOString().slice(0, 10);
    const data = await getOrSetCache(cacheKey, async () => {
      const [result] = await Pump.aggregate([
        { $unwind: '$price_history' },
        { $match: { 'price_history.date': { $gte: date, $lt: nextDate }, ['price_history.' + field]: { $exists: true, $type: 'number' } } },
        { $sort: { 'price_history.date': 1 } },
        // Reduce multiple same-day scraper snapshots to one latest price per brand.
        { $group: { _id: '$brand_code', price: { $last: '$price_history.' + field } } },
        { $group: { _id: null, average_price: { $avg: '$price' }, brand_count: { $sum: 1 } } },
        { $project: { _id: 0, average_price: { $round: ['$average_price', 4] }, brand_count: 1 } },
      ]);
      return result || { average_price: null, brand_count: 0 };
    }, 300);

    if (data.brand_count === 0) {
      res.status(404).json({ success: false, code: 404, message: 'No ' + label + ' price history found for the requested date', details: { date: date.toISOString().slice(0, 10) } });
      return;
    }
    res.status(200).json({
      success: true,
      code: 200,
      data: {
        fuel_type: label,
        date: date.toISOString().slice(0, 10),
        currency: 'GHS',
        unit: 'litre',
        average_price: data.average_price,
        brand_count: data.brand_count,
        calculation: 'sum of recorded ' + label + ' prices / number of brands with a recorded price on this date',
      },
    });
  } catch (error) {
    console.error('Get average pump price error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Unable to calculate average pump price' });
  }
};

export const getAveragePetrolPriceByDate = (req: Request, res: Response) =>
  getAveragePriceByDate(req, res, 'petrol_price', 'petrol');

export const getAverageDieselPriceByDate = (req: Request, res: Response) =>
  getAveragePriceByDate(req, res, 'diesel_price', 'diesel');


type PumpHistoryRange = '1w' | '1m' | '3m' | '6m' | 'ytd' | '1y' | 'all';

const validHistoryRanges: PumpHistoryRange[] = ['1w', '1m', '3m', '6m', 'ytd', '1y', 'all'];

const shiftUtcMonth = (date: Date, months: number): Date => {
  const result = new Date(date);
  const originalDay = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(originalDay, lastDay));
  return result;
};

const resolvePumpHistoryRange = (
  query: Request['query'],
): { range: PumpHistoryRange | 'custom'; startDate: Date | null; endDate: Date; error?: string } => {
  const today = new Date();
  const endDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const rangeValue = typeof query.range === 'string' ? query.range : undefined;
  const startValue = query.start_date;
  const endValue = query.end_date;

  if (startValue !== undefined || endValue !== undefined) {
    if (rangeValue !== undefined) {
      return { range: 'custom', startDate: null, endDate, error: 'Use either range or start_date/end_date, not both' };
    }
    if (typeof startValue !== 'string' || typeof endValue !== 'string') {
      return { range: 'custom', startDate: null, endDate, error: 'Both start_date and end_date are required in YYYY-MM-DD format' };
    }
    const startDate = normalizeDate(startValue);
    const customEndDate = normalizeDate(endValue);
    if (!startDate || !customEndDate) {
      return { range: 'custom', startDate: null, endDate, error: 'start_date and end_date must be valid dates in YYYY-MM-DD format' };
    }
    if (startDate > customEndDate) {
      return { range: 'custom', startDate: null, endDate, error: 'start_date must be on or before end_date' };
    }
    if (customEndDate > endDate) {
      return { range: 'custom', startDate: null, endDate, error: 'end_date cannot be in the future' };
    }
    return { range: 'custom', startDate, endDate: customEndDate };
  }

  if (!rangeValue || !validHistoryRanges.includes(rangeValue as PumpHistoryRange)) {
    return { range: 'all', startDate: null, endDate, error: 'Provide range=1w|1m|3m|6m|ytd|1y|all or both start_date and end_date' };
  }

  const range = rangeValue as PumpHistoryRange;
  let startDate: Date | null = null;
  switch (range) {
    case '1w':
      startDate = new Date(endDate);
      startDate.setUTCDate(startDate.getUTCDate() - 6);
      break;
    case '1m':
      startDate = shiftUtcMonth(endDate, -1);
      break;
    case '3m':
      startDate = shiftUtcMonth(endDate, -3);
      break;
    case '6m':
      startDate = shiftUtcMonth(endDate, -6);
      break;
    case 'ytd':
      startDate = new Date(Date.UTC(endDate.getUTCFullYear(), 0, 1));
      break;
    case '1y':
      startDate = shiftUtcMonth(endDate, -12);
      break;
    case 'all':
      startDate = null;
      break;
  }
  return { range, startDate, endDate };
};

const getAveragePriceHistory = async (
  req: Request,
  res: Response,
  field: 'petrol_price' | 'diesel_price',
  label: 'petrol' | 'diesel',
): Promise<void> => {
  try {
    const resolved = resolvePumpHistoryRange(req.query);
    if (resolved.error) {
      res.status(400).json({
        success: false,
        code: 400,
        message: resolved.error,
        details: { range: req.query.range ?? null, start_date: req.query.start_date ?? null, end_date: req.query.end_date ?? null },
      });
      return;
    }

    const endExclusive = new Date(resolved.endDate.getTime() + 86400000);
    const startKey = resolved.startDate ? resolved.startDate.toISOString().slice(0, 10) : 'first-record';
    const endKey = resolved.endDate.toISOString().slice(0, 10);
    const cacheKey = 'pumps:average-history:' + label + ':' + resolved.range + ':' + startKey + ':' + endKey;

    const data = await getOrSetCache(cacheKey, async () => {
      const match: Record<string, unknown> = {
        ['price_history.' + field]: { $exists: true, $type: 'number' },
        'price_history.date': { $lt: endExclusive },
      };
      if (resolved.startDate) {
        (match['price_history.date'] as Record<string, Date>).$gte = resolved.startDate;
      }

      return Pump.aggregate([
        { $unwind: '$price_history' },
        { $match: match },
        { $sort: { brand_code: 1, 'price_history.date': 1 } },
        // Keep only the latest snapshot for each brand on each UTC calendar day.
        {
          $group: {
            _id: {
              brand_code: '$brand_code',
              date: {
                $dateToString: {
                  format: '%Y-%m-%d',
                  date: '$price_history.date',
                  timezone: 'UTC',
                },
              },
            },
            date: { $max: '$price_history.date' },
            price: { $last: '$price_history.' + field },
          },
        },
        // Average the daily latest price across brands that have a recorded value.
        {
          $group: {
            _id: '$_id.date',
            average_price: { $avg: '$price' },
            brand_count: { $sum: 1 },
          },
        },
        {
          $project: {
            _id: 0,
            date: '$_id',
            average_price: { $round: ['$average_price', 4] },
            brand_count: 1,
          },
        },
        { $sort: { date: 1 } },
      ]).allowDiskUse(true);
    }, 300);

    const history = data.map((point: { date: string; average_price: number; brand_count: number }) => ({
      date: point.date,
      average_price: point.average_price,
      brand_count: point.brand_count,
    }));
    const actualStart = resolved.startDate
      ? resolved.startDate.toISOString().slice(0, 10)
      : (history[0]?.date ?? null);
    const actualEnd = resolved.endDate.toISOString().slice(0, 10);

    res.status(200).json({
      success: true,
      code: 200,
      data: {
        fuel_type: label,
        currency: 'GHS',
        unit: 'litre',
        range: resolved.range,
        start_date: actualStart,
        end_date: actualEnd,
        total_days: history.length,
        history,
        calculation: 'For each UTC calendar day, use the latest recorded price per brand, then average across brands with a recorded price',
      },
    });
  } catch (error) {
    console.error('Get average pump price history error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Unable to fetch average pump price history' });
  }
};

export const getAveragePetrolPriceHistory = (req: Request, res: Response) =>
  getAveragePriceHistory(req, res, 'petrol_price', 'petrol');

export const getAverageDieselPriceHistory = (req: Request, res: Response) =>
  getAveragePriceHistory(req, res, 'diesel_price', 'diesel');

export const getPumpPriceHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const brandCode = paramToString(req.params.brand_code);
    const pump = await Pump.findOne({ brand_code: brandCode })
      .select('code brand brand_code petrol_code petrol_price petrol_unit petrol_price_percentage_change diesel_code diesel_price diesel_unit diesel_price_percentage_change currency price_history last_updated')
      .lean();
    if (!pump) {
      res.status(404).json({ success: false, code: 404, message: 'Pump brand not found', details: { brand_code: brandCode } });
      return;
    }
    res.status(200).json({ success: true, code: 200, data: pump });
  } catch (error) {
    console.error('Get pump history error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Unable to fetch pump price history' });
  }
};
