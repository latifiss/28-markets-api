import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { EconomicObservation, ECONOMIC_SECTORS } from '../models/economicData.model';
import { getCache, setCache, deleteCacheByPattern } from '../lib/cache';

const CATALOG = [
  {
    "sector": "minerals-precious-metals",
    "institution": "GoldBod",
    "metric": "AM/PM approved purchase price",
    "tracked": "Gold price per pound and gram; LBMA fix; Bank of Ghana financing FX rate"
  },
  {
    "sector": "minerals-precious-metals",
    "institution": "GoldBod",
    "metric": "Aggregator and buyer margins",
    "tracked": "Tier 1 and Tier 2 buyer spreads; commission per pound; capped commission"
  },
  {
    "sector": "minerals-precious-metals",
    "institution": "GoldBod",
    "metric": "Assay and purity schedules",
    "tracked": "Water-test points out of 8; karat discounts; refinery purity deductions"
  },
  {
    "sector": "minerals-precious-metals",
    "institution": "GoldBod",
    "metric": "ASM and export allocations",
    "tracked": "Artisanal small-scale off-take tonnage; domestic gold-for-reserves allocations"
  },
  {
    "sector": "minerals-precious-metals",
    "institution": "Other Minerals and Royalties",
    "metric": "Industrial and rough exports",
    "tracked": "Kimberley Process rough diamond valuations; lithium, bauxite and manganese FOB prices"
  },
  {
    "sector": "agriculture-cash-crops",
    "institution": "COCOBOD",
    "metric": "Supply chain margins",
    "tracked": "Farm-gate producer price per 64kg bag and tonne; LBC takeover margin; freight; warehouse and grading fees"
  },
  {
    "sector": "agriculture-cash-crops",
    "institution": "COCOBOD",
    "metric": "Port arrivals and off-take",
    "tracked": "Weekly graded and sealed cocoa bags and tonnes delivered to Tema and Takoradi"
  },
  {
    "sector": "agriculture-cash-crops",
    "institution": "Ghana Commodity Exchange",
    "metric": "Spot contract order books",
    "tracked": "Bid/ask per metric tonne for maize, soya, sorghum and sesame; Grade 1/2 spreads"
  },
  {
    "sector": "agriculture-cash-crops",
    "institution": "Ghana Commodity Exchange",
    "metric": "Warehouse receipts",
    "tracked": "Certified tonnage by region; collateralized financing volumes"
  },
  {
    "sector": "agriculture-cash-crops",
    "institution": "Open Markets and Inputs",
    "metric": "Wholesale foodstuff surveys",
    "tracked": "Tomatoes per crate; maize/beans per 100kg bag; yam per 100 tubers; Techiman, Tamale and Accra"
  },
  {
    "sector": "agriculture-cash-crops",
    "institution": "Open Markets and Inputs",
    "metric": "Farm input and fertilizer quotes",
    "tracked": "NPK/Urea per 50kg bag; commercial and subsidized distributor quotes"
  },
  {
    "sector": "energy-utilities",
    "institution": "National Petroleum Authority",
    "metric": "Bi-weekly price floors",
    "tracked": "Petrol/diesel statutory floor per litre; LPG price per kg"
  },
  {
    "sector": "energy-utilities",
    "institution": "National Petroleum Authority",
    "metric": "Tax, levy and margin build-up",
    "tracked": "ESLA levies; BOST, UPPF transport and fuel marking margins"
  },
  {
    "sector": "energy-utilities",
    "institution": "BDCs and OMCs",
    "metric": "Ex-refinery and ex-pump spreads",
    "tracked": "BDC wholesale quotes; daily OMC pump prices"
  },
  {
    "sector": "energy-utilities",
    "institution": "GRIDCo",
    "metric": "Daily generation and dispatch",
    "tracked": "Hydro and thermal generation MW; peak system load; gas curtailment volume"
  },
  {
    "sector": "fixed-income-fx-banking",
    "institution": "Ghana Fixed Income Market",
    "metric": "Secondary bond and bill trades",
    "tracked": "Clearing yield; price per GH₵100 face value; trade volume; bid/ask spread"
  },
  {
    "sector": "fixed-income-fx-banking",
    "institution": "Ghana Fixed Income Market",
    "metric": "Repo and commercial paper",
    "tracked": "Overnight/7-day repo rate; collateral haircut; corporate note discount rates"
  },
  {
    "sector": "fixed-income-fx-banking",
    "institution": "Foreign Exchange",
    "metric": "Interbank and street spreads",
    "tracked": "BoG weighted-average interbank rate; cash buy/sell rates by bureau/location"
  },
  {
    "sector": "fixed-income-fx-banking",
    "institution": "Commercial Banks",
    "metric": "Treasury boards",
    "tracked": "Bank FX wire rates; base lending rates; 91-day and 1-year deposit rates"
  },
  {
    "sector": "ports-trade-payments",
    "institution": "GPHA and Customs (ICUMS)",
    "metric": "Port and vessel operations",
    "tracked": "Anchorage wait days; container dwell time; TEU throughput at Tema and Takoradi"
  },
  {
    "sector": "ports-trade-payments",
    "institution": "GPHA and Customs (ICUMS)",
    "metric": "Customs trade flows",
    "tracked": "Import/export tonnage and CIF/FOB values by HS commodity code"
  },
  {
    "sector": "ports-trade-payments",
    "institution": "GhIPSS and Mobile Money",
    "metric": "Payment and float velocity",
    "tracked": "Monthly GIP volume; MoMo active float; merchant transaction count"
  },
  {
    "sector": "macroeconomic-inflation",
    "institution": "Ghana Statistical Service",
    "metric": "GDP growth and sector shares",
    "tracked": "Real GDP growth; nominal GDP; oil/non-oil split; Services, Industry and Agriculture growth"
  },
  {
    "sector": "macroeconomic-inflation",
    "institution": "Ghana Statistical Service",
    "metric": "Headline and component CPI",
    "tracked": "YoY/MoM; food/non-food; imported/local; 16-region CPI"
  },
  {
    "sector": "macroeconomic-inflation",
    "institution": "Ghana Statistical Service",
    "metric": "Producer Price Index",
    "tracked": "Factory-gate inflation across mining, manufacturing and utilities"
  },
  {
    "sector": "macroeconomic-inflation",
    "institution": "Bank of Ghana",
    "metric": "CIEA and sentiment surveys",
    "tracked": "Composite Index of Economic Activity; business and consumer confidence"
  },
  {
    "sector": "macroeconomic-inflation",
    "institution": "Bank of Ghana",
    "metric": "Core inflation measures",
    "tracked": "Core 1 excl. energy/utilities; Core 2 excl. volatile food/energy; Core 3 excl. transport; Core 4 excl. all food"
  },
  {
    "sector": "monetary-fiscal-external",
    "institution": "Bank of Ghana",
    "metric": "Policy and money supply",
    "tracked": "MPR; GRR; M1, M2 and M2+ aggregates"
  },
  {
    "sector": "monetary-fiscal-external",
    "institution": "Bank of Ghana",
    "metric": "Banking sector health",
    "tracked": "Private credit growth; NPL; CAR; CRR"
  },
  {
    "sector": "monetary-fiscal-external",
    "institution": "Ministry of Finance",
    "metric": "Public debt stock and holders",
    "tracked": "Total debt in GHS and % GDP; domestic/external; USD/EUR/CNY exposure; holder breakdown"
  },
  {
    "sector": "monetary-fiscal-external",
    "institution": "Ministry of Finance",
    "metric": "Revenue, expenditure and arrears",
    "tracked": "GRA VAT, duties, income tax, oil/ABFA; primary balance; CapEx; IPP shortfalls"
  },
  {
    "sector": "monetary-fiscal-external",
    "institution": "External Sector (BoG)",
    "metric": "Reserves and balance of payments",
    "tracked": "GIR; NIR; import cover; diaspora remittances; FDI flows"
  }
];
const DEFAULT_COUNTRY = 'Ghana';
const invalidate = async () => deleteCacheByPattern('economic:observations:*');
const rateLimited = (req: Request) => (req as any).rateLimit?.remaining === 0;
const failRateLimit = (res: Response) => res.status(429).json({ success: false, code: 429, message: 'Too many requests. Rate limit exceeded' });

export const getEconomicCatalog = async (_req: Request, res: Response): Promise<void> => {
  res.status(200).json({ success: true, code: 200, data: { country: DEFAULT_COUNTRY, sectors: ECONOMIC_SECTORS, metrics: CATALOG } });
};

export const createEconomicObservation = async (req: Request, res: Response): Promise<void> => {
  try {
    if (rateLimited(req)) return void failRateLimit(res);
    const payload = { ...req.body, country: req.body.country || DEFAULT_COUNTRY };
    const record = await EconomicObservation.create(payload);
    await invalidate();
    res.status(201).json({ success: true, code: 201, message: 'Economic observation created', data: record });
  } catch (error: any) {
    if (error.name === 'ValidationError') return void res.status(400).json({ success: false, code: 400, message: 'Invalid economic observation', details: Object.values(error.errors).map((e: any) => ({ field: e.path, message: e.message })) });
    res.status(500).json({ success: false, code: 500, message: 'Unable to create economic observation' });
  }
};

export const bulkCreateEconomicObservations = async (req: Request, res: Response): Promise<void> => {
  try {
    if (rateLimited(req)) return void failRateLimit(res);
    if (!Array.isArray(req.body) || req.body.length === 0 || req.body.length > 1000) return void res.status(400).json({ success: false, code: 400, message: 'Body must be an array containing 1 to 1000 observations' });
    const docs = req.body.map((item: any) => ({ ...item, country: item.country || DEFAULT_COUNTRY }));
    const data = await EconomicObservation.insertMany(docs, { ordered: false });
    await invalidate();
    res.status(201).json({ success: true, code: 201, message: 'Economic observations imported', data: { inserted: data.length, records: data } });
  } catch (error: any) {
    const inserted = error.insertedDocs?.length || 0;
    if (inserted) await invalidate();
    res.status(inserted ? 207 : 400).json({ success: false, code: inserted ? 207 : 400, message: 'Bulk import partially or fully failed validation', details: { inserted, errors: error.writeErrors?.map((e: any) => ({ index: e.index, message: e.err?.message })) || error.message } });
  }
};

export const listEconomicObservations = async (req: Request, res: Response): Promise<void> => {
  try {
    if (rateLimited(req)) return void failRateLimit(res);
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 50));
    const country = String(req.query.country || DEFAULT_COUNTRY);
    const filter: any = { country };
    for (const key of ['sector', 'institution', 'metric', 'period', 'location', 'grade']) if (req.query[key]) filter[key] = req.query[key];
    if (req.query.from || req.query.to) {
      filter.observed_at = {};
      if (req.query.from) filter.observed_at.$gte = new Date(String(req.query.from));
      if (req.query.to) filter.observed_at.$lte = new Date(String(req.query.to));
    }
    const sortBy = ['observed_at', 'createdAt', 'metric', 'institution'].includes(String(req.query.sortBy)) ? String(req.query.sortBy) : 'observed_at';
    const sortOrder = req.query.sortOrder === 'asc' ? 1 : -1;
    const key = `economic:observations:list:${JSON.stringify({ filter, page, limit, sortBy, sortOrder })}`;
    const cached = await getCache(key);
    if (cached) return void res.status(200).json({ ...cached, fromCache: true });
    const skip = (page - 1) * limit;
    const [total, data] = await Promise.all([
      EconomicObservation.countDocuments(filter),
      EconomicObservation.find(filter).sort({ [sortBy]: sortOrder }).skip(skip).limit(limit).lean(),
    ]);
    const result = { success: true, code: 200, fromCache: false, data, pagination: { page, limit, total, pages: Math.ceil(total / limit), hasNext: skip + data.length < total, hasPrev: page > 1 }, filters: filter };
    await setCache(key, result, 180);
    res.status(200).json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, code: 500, message: 'Unable to list economic observations' });
  }
};

export const getLatestEconomicObservations = async (req: Request, res: Response): Promise<void> => {
  try {
    if (rateLimited(req)) return void failRateLimit(res);
    const country = String(req.query.country || DEFAULT_COUNTRY);
    const match: any = { country };
    if (req.query.sector) match.sector = req.query.sector;
    const key = `economic:observations:latest:${country}:${match.sector || 'all'}`;
    const cached = await getCache(key);
    if (cached) return void res.status(200).json({ success: true, code: 200, fromCache: true, data: cached });
    const data = await EconomicObservation.aggregate([
      { $match: match },
      { $sort: { observed_at: -1 } },
      { $group: { _id: { sector: '$sector', metric: '$metric', institution: '$institution' }, record: { $first: '$$ROOT' } } },
      { $replaceRoot: { newRoot: '$record' } },
      { $sort: { sector: 1, institution: 1, metric: 1 } },
    ]);
    await setCache(key, data, 180);
    res.status(200).json({ success: true, code: 200, fromCache: false, data });
  } catch {
    res.status(500).json({ success: false, code: 500, message: 'Unable to fetch latest economic observations' });
  }
};

export const getEconomicObservation = async (req: Request, res: Response): Promise<void> => {
  if (!mongoose.Types.ObjectId.isValid(String(req.params.id))) return void res.status(400).json({ success: false, code: 400, message: 'Invalid observation ID' });
  const data = await EconomicObservation.findById(String(req.params.id)).lean();
  if (!data) return void res.status(404).json({ success: false, code: 404, message: 'Economic observation not found' });
  res.status(200).json({ success: true, code: 200, data });
};

export const updateEconomicObservation = async (req: Request, res: Response): Promise<void> => {
  try {
    if (!mongoose.Types.ObjectId.isValid(String(req.params.id))) return void res.status(400).json({ success: false, code: 400, message: 'Invalid observation ID' });
    const update = { ...req.body };
    delete update._id; delete update.createdAt; delete update.updatedAt;
    const data = await EconomicObservation.findByIdAndUpdate(String(req.params.id), { $set: update }, { returnDocument: 'after', runValidators: true, strict: 'throw' });
    if (!data) return void res.status(404).json({ success: false, code: 404, message: 'Economic observation not found' });
    await invalidate();
    res.status(200).json({ success: true, code: 200, message: 'Economic observation updated', data });
  } catch (error: any) {
    res.status(400).json({ success: false, code: 400, message: 'Unable to update economic observation', details: error.message });
  }
};

export const deleteEconomicObservation = async (req: Request, res: Response): Promise<void> => {
  if (!mongoose.Types.ObjectId.isValid(String(req.params.id))) return void res.status(400).json({ success: false, code: 400, message: 'Invalid observation ID' });
  const data = await EconomicObservation.findByIdAndDelete(String(req.params.id));
  if (!data) return void res.status(404).json({ success: false, code: 404, message: 'Economic observation not found' });
  await invalidate();
  res.status(200).json({ success: true, code: 200, message: 'Economic observation deleted' });
};
