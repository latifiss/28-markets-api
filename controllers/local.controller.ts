import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { deriveCountryRegion, normalizeRegionCode } from '../utils/countryRegion';
import { EconomicObservation, ECONOMIC_SECTORS } from '../models/local.model';
import { getCache, setCache, deleteCacheByPattern } from '../lib/cache';

const DEFAULT_COUNTRY = 'Ghana';
const CACHE_PREFIX = 'economic:observations';
const MAX_PAGE_SIZE = 500;
const MAX_BULK_SIZE = 1000;

const CATALOG = [
  { sector: 'minerals-precious-metals', institution: 'GoldBod', metric: 'AM/PM approved purchase price', tracked: 'Gold price per pound and gram; LBMA fix; Bank of Ghana financing FX rate' },
  { sector: 'minerals-precious-metals', institution: 'GoldBod', metric: 'Aggregator and buyer margins', tracked: 'Tier 1 and Tier 2 buyer spreads; commission per pound; capped commission' },
  { sector: 'minerals-precious-metals', institution: 'GoldBod', metric: 'Assay and purity schedules', tracked: 'Water-test points out of 8; karat discounts; refinery purity deductions' },
  { sector: 'minerals-precious-metals', institution: 'GoldBod', metric: 'ASM and export allocations', tracked: 'Artisanal small-scale off-take tonnage; domestic gold-for-reserves allocations' },
  { sector: 'minerals-precious-metals', institution: 'Other Minerals and Royalties', metric: 'Industrial and rough exports', tracked: 'Kimberley Process rough diamond valuations; lithium, bauxite and manganese FOB prices' },
  { sector: 'agriculture-cash-crops', institution: 'COCOBOD', metric: 'Supply chain margins', tracked: 'Farm-gate producer price per 64kg bag and tonne; LBC takeover margin; freight; warehouse and grading fees' },
  { sector: 'agriculture-cash-crops', institution: 'COCOBOD', metric: 'Port arrivals and off-take', tracked: 'Weekly graded and sealed cocoa bags and tonnes delivered to Tema and Takoradi' },
  { sector: 'agriculture-cash-crops', institution: 'Ghana Commodity Exchange', metric: 'Spot contract order books', tracked: 'Bid/ask per metric tonne for maize, soya, sorghum and sesame; Grade 1/2 spreads' },
  { sector: 'agriculture-cash-crops', institution: 'Ghana Commodity Exchange', metric: 'Warehouse receipts', tracked: 'Certified tonnage by region; collateralized financing volumes' },
  { sector: 'agriculture-cash-crops', institution: 'Open Markets and Inputs', metric: 'Wholesale foodstuff surveys', tracked: 'Tomatoes per crate; maize/beans per 100kg bag; yam per 100 tubers; Techiman, Tamale and Accra' },
  { sector: 'agriculture-cash-crops', institution: 'Open Markets and Inputs', metric: 'Farm input and fertilizer quotes', tracked: 'NPK/Urea per 50kg bag; commercial and subsidized distributor quotes' },
  { sector: 'energy-utilities', institution: 'National Petroleum Authority', metric: 'Bi-weekly price floors', tracked: 'Petrol/diesel statutory floor per litre; LPG price per kg' },
  { sector: 'energy-utilities', institution: 'National Petroleum Authority', metric: 'Tax, levy and margin build-up', tracked: 'ESLA levies; BOST, UPPF transport and fuel marking margins' },
  { sector: 'energy-utilities', institution: 'BDCs and OMCs', metric: 'Ex-refinery and ex-pump spreads', tracked: 'BDC wholesale quotes; daily OMC pump prices' },
  { sector: 'energy-utilities', institution: 'GRIDCo', metric: 'Daily generation and dispatch', tracked: 'Hydro and thermal generation MW; peak system load; gas curtailment volume' },
  { sector: 'fixed-income-fx-banking', institution: 'Ghana Fixed Income Market', metric: 'Secondary bond and bill trades', tracked: 'Clearing yield; price per GH₵100 face value; trade volume; bid/ask spread' },
  { sector: 'fixed-income-fx-banking', institution: 'Ghana Fixed Income Market', metric: 'Repo and commercial paper', tracked: 'Overnight/7-day repo rate; collateral haircut; corporate note discount rates' },
  { sector: 'fixed-income-fx-banking', institution: 'Foreign Exchange', metric: 'Interbank and street spreads', tracked: 'BoG weighted-average interbank rate; cash buy/sell rates by bureau/location' },
  { sector: 'fixed-income-fx-banking', institution: 'Commercial Banks', metric: 'Treasury boards', tracked: 'Bank FX wire rates; base lending rates; 91-day and 1-year deposit rates' },
  { sector: 'ports-trade-payments', institution: 'GPHA and Customs (ICUMS)', metric: 'Port and vessel operations', tracked: 'Anchorage wait days; container dwell time; TEU throughput at Tema and Takoradi' },
  { sector: 'ports-trade-payments', institution: 'GPHA and Customs (ICUMS)', metric: 'Customs trade flows', tracked: 'Import/export tonnage and CIF/FOB values by HS commodity code' },
  { sector: 'ports-trade-payments', institution: 'GhIPSS and Mobile Money', metric: 'Payment and float velocity', tracked: 'Monthly GIP volume; MoMo active float; merchant transaction count' },
  { sector: 'macroeconomic-inflation', institution: 'Ghana Statistical Service', metric: 'GDP growth and sector shares', tracked: 'Real GDP growth; nominal GDP; oil/non-oil split; Services, Industry and Agriculture growth' },
  { sector: 'macroeconomic-inflation', institution: 'Ghana Statistical Service', metric: 'Headline and component CPI', tracked: 'YoY/MoM; food/non-food; imported/local; 16-region CPI' },
  { sector: 'macroeconomic-inflation', institution: 'Ghana Statistical Service', metric: 'Producer Price Index', tracked: 'Factory-gate inflation across mining, manufacturing and utilities' },
  { sector: 'macroeconomic-inflation', institution: 'Bank of Ghana', metric: 'CIEA and sentiment surveys', tracked: 'Composite Index of Economic Activity; business and consumer confidence' },
  { sector: 'macroeconomic-inflation', institution: 'Bank of Ghana', metric: 'Core inflation measures', tracked: 'Core 1 excl. energy/utilities; Core 2 excl. volatile food/energy; Core 3 excl. transport; Core 4 excl. all food' },
  { sector: 'monetary-fiscal-external', institution: 'Bank of Ghana', metric: 'Policy and money supply', tracked: 'MPR; GRR; M1, M2 and M2+ aggregates' },
  { sector: 'monetary-fiscal-external', institution: 'Bank of Ghana', metric: 'Banking sector health', tracked: 'Private credit growth; NPL; CAR; CRR' },
  { sector: 'monetary-fiscal-external', institution: 'Ministry of Finance', metric: 'Public debt stock and holders', tracked: 'Total debt in GHS and % GDP; domestic/external; USD/EUR/CNY exposure; holder breakdown' },
  { sector: 'monetary-fiscal-external', institution: 'Ministry of Finance', metric: 'Revenue, expenditure and arrears', tracked: 'GRA VAT, duties, income tax, oil/ABFA; primary balance; CapEx; IPP shortfalls' },
  { sector: 'monetary-fiscal-external', institution: 'External Sector (BoG)', metric: 'Reserves and balance of payments', tracked: 'GIR; NIR; import cover; diaspora remittances; FDI flows' },
];

const isRateLimited = (req: Request): boolean => (req as any).rateLimit?.remaining === 0;

const rejectRateLimit = (res: Response) => res.status(429).json({
  success: false,
  code: 429,
  message: 'Too many requests. Rate limit exceeded',
});

const invalidateObservationCache = async (): Promise<void> => {
  await deleteCacheByPattern(`${CACHE_PREFIX}:*`);
};

const sendValidationError = (res: Response, error: any): void => {
  const details = Object.values(error.errors || {}).map((item: any) => ({
    field: item.path,
    message: item.message,
  }));

  res.status(400).json({
    success: false,
    code: 400,
    message: 'Invalid economic observation',
    details,
  });
};

const parseDate = (value: unknown): Date | null => {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const validObjectId = (value: string): boolean => mongoose.Types.ObjectId.isValid(value);

export const getEconomicCatalog = async (_req: Request, res: Response): Promise<void> => {
  res.status(200).json({
    success: true,
    code: 200,
    data: {
      country: DEFAULT_COUNTRY,
      sectors: ECONOMIC_SECTORS,
      metrics: CATALOG,
    },
  });
};

export const createEconomicObservation = async (req: Request, res: Response): Promise<void> => {
  if (isRateLimited(req)) {
    rejectRateLimit(res);
    return;
  }

  try {
    const observation = await EconomicObservation.create({
      ...req.body,
      country: req.body.country || DEFAULT_COUNTRY,
      country_code: req.body.country_code || (req.body.country ? undefined : 'GH'),
    });

    await invalidateObservationCache();

    res.status(201).json({
      success: true,
      code: 201,
      message: 'Economic observation created',
      data: observation,
    });
  } catch (error: any) {
    if (error.name === 'ValidationError') {
      sendValidationError(res, error);
      return;
    }
    if (error.code === 11000) {
      res.status(409).json({ success: false, code: 409, message: 'An observation with these unique fields already exists' });
      return;
    }

    console.error('Create economic observation failed:', error);
    res.status(500).json({ success: false, code: 500, message: 'Unable to create economic observation' });
  }
};

export const bulkCreateEconomicObservations = async (req: Request, res: Response): Promise<void> => {
  if (isRateLimited(req)) {
    rejectRateLimit(res);
    return;
  }

  if (!Array.isArray(req.body) || req.body.length < 1 || req.body.length > MAX_BULK_SIZE) {
    res.status(400).json({
      success: false,
      code: 400,
      message: `Body must be an array containing 1 to ${MAX_BULK_SIZE} observations`,
    });
    return;
  }

  try {
    const documents = req.body.map((item: any) => deriveCountryRegion({
      ...item,
      country: item.country || DEFAULT_COUNTRY,
      country_code: item.country_code || (item.country ? undefined : 'GH'),
    }));
    const inserted = await EconomicObservation.insertMany(documents, { ordered: false });

    await invalidateObservationCache();

    res.status(201).json({
      success: true,
      code: 201,
      message: 'Economic observations imported',
      data: { inserted: inserted.length, records: inserted },
    });
  } catch (error: any) {
    const insertedCount = error.insertedDocs?.length || 0;
    if (insertedCount > 0) await invalidateObservationCache();

    const errors = error.writeErrors?.map((item: any) => ({
      index: item.index,
      message: item.err?.message || 'Invalid observation',
    })) || [];

    res.status(insertedCount > 0 ? 207 : 400).json({
      success: false,
      code: insertedCount > 0 ? 207 : 400,
      message: 'Bulk import was partially or fully rejected',
      details: { inserted: insertedCount, rejected: errors.length, errors },
    });
  }
};

export const listEconomicObservations = async (req: Request, res: Response): Promise<void> => {
  if (isRateLimited(req)) {
    rejectRateLimit(res);
    return;
  }

  const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
  const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, Math.floor(Number(req.query.limit) || 50)));
  const country = String(req.query.country || DEFAULT_COUNTRY);
  const filter: Record<string, any> = req.query.country_code
    ? { country_code: String(req.query.country_code).trim().toUpperCase() }
    : req.query.country
      ? { country }
      : req.query.region
        ? {}
        : { country: DEFAULT_COUNTRY };
  if (req.query.region) filter.region = normalizeRegionCode(req.query.region);

  for (const field of ['sector', 'institution', 'metric', 'period', 'location', 'grade']) {
    const value = req.query[field];
    if (typeof value === 'string' && value.trim()) filter[field] = value.trim();
  }

  const from = req.query.from === undefined ? null : parseDate(req.query.from);
  const to = req.query.to === undefined ? null : parseDate(req.query.to);

  if ((req.query.from !== undefined && !from) || (req.query.to !== undefined && !to)) {
    res.status(400).json({ success: false, code: 400, message: 'from and to must be valid ISO-compatible dates' });
    return;
  }
  if (from && to && from > to) {
    res.status(400).json({ success: false, code: 400, message: 'from must be earlier than or equal to to' });
    return;
  }
  if (from || to) {
    filter.observed_at = {};
    if (from) filter.observed_at.$gte = from;
    if (to) filter.observed_at.$lte = to;
  }

  const allowedSortFields = ['observed_at', 'createdAt', 'metric', 'institution'];
  const sortBy = allowedSortFields.includes(String(req.query.sortBy))
    ? String(req.query.sortBy)
    : 'observed_at';
  const sortOrder = req.query.sortOrder === 'asc' ? 1 : -1;
  const cacheKey = `${CACHE_PREFIX}:list:${JSON.stringify({ filter, page, limit, sortBy, sortOrder })}`;

  try {
    const cached = await getCache(cacheKey);
    if (cached) {
      res.status(200).json({ ...cached, fromCache: true });
      return;
    }

    const skip = (page - 1) * limit;
    const [total, observations] = await Promise.all([
      EconomicObservation.countDocuments(filter),
      EconomicObservation.find(filter)
        .sort({ [sortBy]: sortOrder, _id: sortOrder })
        .skip(skip)
        .limit(limit)
        .lean(),
    ]);

    const result = {
      success: true,
      code: 200,
      fromCache: false,
      data: observations,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
        hasNext: skip + observations.length < total,
        hasPrev: page > 1,
      },
      filters: filter,
    };

    await setCache(cacheKey, result, 180);
    res.status(200).json(result);
  } catch (error) {
    console.error('List economic observations failed:', error);
    res.status(500).json({ success: false, code: 500, message: 'Unable to list economic observations' });
  }
};

export const getLatestEconomicObservations = async (req: Request, res: Response): Promise<void> => {
  if (isRateLimited(req)) {
    rejectRateLimit(res);
    return;
  }

  const country = String(req.query.country || DEFAULT_COUNTRY);
  const match: Record<string, any> = req.query.country_code
    ? { country_code: String(req.query.country_code).trim().toUpperCase() }
    : req.query.country
      ? { country }
      : req.query.region
        ? {}
        : { country: DEFAULT_COUNTRY };
  if (typeof req.query.sector === 'string' && req.query.sector.trim()) {
    match.sector = req.query.sector.trim();
  }

  const cacheKey = `${CACHE_PREFIX}:latest:${country}:${match.region || 'all'}:${match.country_code || 'all'}:${match.sector || 'all'}`;

  try {
    const cached = await getCache(cacheKey);
    if (cached) {
      res.status(200).json({ success: true, code: 200, fromCache: true, data: cached });
      return;
    }

    const observations = await EconomicObservation.aggregate([
      { $match: match },
      { $sort: { observed_at: -1, _id: -1 } },
      {
        $group: {
          _id: { sector: '$sector', metric: '$metric', institution: '$institution' },
          record: { $first: '$$ROOT' },
        },
      },
      { $replaceRoot: { newRoot: '$record' } },
      { $sort: { sector: 1, institution: 1, metric: 1 } },
    ]);

    await setCache(cacheKey, observations, 180);
    res.status(200).json({ success: true, code: 200, fromCache: false, data: observations });
  } catch (error) {
    console.error('Fetch latest economic observations failed:', error);
    res.status(500).json({ success: false, code: 500, message: 'Unable to fetch latest economic observations' });
  }
};

export const getEconomicObservation = async (req: Request, res: Response): Promise<void> => {
  const id = String(req.params.id);
  if (!validObjectId(id)) {
    res.status(400).json({ success: false, code: 400, message: 'Invalid observation ID' });
    return;
  }

  try {
    const observation = await EconomicObservation.findById(id).lean();
    if (!observation) {
      res.status(404).json({ success: false, code: 404, message: 'Economic observation not found' });
      return;
    }

    res.status(200).json({ success: true, code: 200, data: observation });
  } catch (error) {
    console.error('Fetch economic observation failed:', error);
    res.status(500).json({ success: false, code: 500, message: 'Unable to fetch economic observation' });
  }
};

export const updateEconomicObservation = async (req: Request, res: Response): Promise<void> => {
  const id = String(req.params.id);
  if (!validObjectId(id)) {
    res.status(400).json({ success: false, code: 400, message: 'Invalid observation ID' });
    return;
  }

  const update = { ...req.body };
  delete update._id;
  delete update.id;
  delete update.createdAt;
  delete update.updatedAt;

  if (Object.keys(update).length === 0) {
    res.status(400).json({ success: false, code: 400, message: 'Provide at least one field to update' });
    return;
  }

  try {
    const observation = await EconomicObservation.findByIdAndUpdate(
      id,
      { $set: update },
      { returnDocument: 'after', runValidators: true, strict: 'throw' },
    );

    if (!observation) {
      res.status(404).json({ success: false, code: 404, message: 'Economic observation not found' });
      return;
    }

    await invalidateObservationCache();
    res.status(200).json({
      success: true,
      code: 200,
      message: 'Economic observation updated',
      data: observation,
    });
  } catch (error: any) {
    if (error.name === 'ValidationError' || error.name === 'StrictModeError') {
      sendValidationError(res, error);
      return;
    }

    console.error('Update economic observation failed:', error);
    res.status(400).json({ success: false, code: 400, message: 'Unable to update economic observation', details: error.message });
  }
};

export const deleteEconomicObservation = async (req: Request, res: Response): Promise<void> => {
  const id = String(req.params.id);
  if (!validObjectId(id)) {
    res.status(400).json({ success: false, code: 400, message: 'Invalid observation ID' });
    return;
  }

  try {
    const observation = await EconomicObservation.findByIdAndDelete(id);
    if (!observation) {
      res.status(404).json({ success: false, code: 404, message: 'Economic observation not found' });
      return;
    }

    await invalidateObservationCache();
    res.status(200).json({ success: true, code: 200, message: 'Economic observation deleted' });
  } catch (error) {
    console.error('Delete economic observation failed:', error);
    res.status(500).json({ success: false, code: 500, message: 'Unable to delete economic observation' });
  }
};
