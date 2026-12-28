import type { Request, Response } from 'express';
import Forex from '../../models/forex.model';
import ForexInterbank from '../../models/forexInterbank.model';
import Commodity from '../../models/commodity.model';
import { Crypto } from '../../models/crypto.model';
import Index from '../../models/indice.model';
import Bond from '../../models/bond.model';
import ETF from '../../models/etfs.model';
import MutualFund from '../../models/mutualFunds.model';
import Pump from '../../models/pump.model';
import { Profile } from '../../models/stocks.model';
import {
  GDPGrowthQuarterly, GDPGrowthAnnual, GovernmentGDPValue, InterestRate,
  InflationRate, UnemploymentRate, BalanceOfTrade, GovernmentDebtToGDP,
  GovernmentDebtValue, GovernmentBudgetValue, GovernmentRevenues,
  FiscalExpenditure, GovernmentSpending,
} from '../../models/economic.model';
import { EconomicObservation } from '../../models/local.model';
import { currencyCodesForCountry, currencyCodesForRegion } from '../../utils/currencyGeography';
import { normalizeCountryCode, normalizeRegionCode, type RegionCode } from '../../utils/countryRegion';

type DatasetKey =
  | 'forex' | 'forex_interbank' | 'stocks' | 'commodities' | 'crypto'
  | 'indices' | 'bonds' | 'etfs' | 'mutual_funds' | 'economy' | 'local' | 'pumps';

const DATASET_KEYS: DatasetKey[] = [
  'forex', 'forex_interbank', 'stocks', 'commodities', 'crypto',
  'indices', 'bonds', 'etfs', 'mutual_funds', 'economy', 'local', 'pumps',
];

const PRESETS: Record<string, DatasetKey[]> = {
  all: DATASET_KEYS,
  markets: ['forex', 'stocks', 'commodities', 'crypto', 'indices'],
  investments: ['stocks', 'bonds', 'etfs', 'mutual_funds'],
  ghana: ['forex', 'forex_interbank', 'stocks', 'commodities', 'crypto', 'indices', 'bonds', 'etfs', 'mutual_funds', 'economy', 'local'],
  africa: ['forex', 'stocks', 'commodities', 'crypto', 'indices', 'bonds', 'etfs', 'mutual_funds', 'economy'],
  global: ['forex', 'commodities', 'crypto', 'indices', 'bonds', 'etfs', 'mutual_funds'],
  economy: ['economy'],
  local: ['local', 'pumps', 'forex_interbank'],
};

const ECONOMIC_MODELS = {
  gdp_growth_quarterly: GDPGrowthQuarterly,
  gdp_growth_annual: GDPGrowthAnnual,
  government_gdp_value: GovernmentGDPValue,
  interest_rate: InterestRate,
  inflation_rate: InflationRate,
  unemployment_rate: UnemploymentRate,
  balance_of_trade: BalanceOfTrade,
  government_debt_to_gdp: GovernmentDebtToGDP,
  government_debt_value: GovernmentDebtValue,
  government_budget_value: GovernmentBudgetValue,
  government_revenues: GovernmentRevenues,
  fiscal_expenditure: FiscalExpenditure,
  government_spending: GovernmentSpending,
};

const parseList = (value: unknown): string[] =>
  typeof value === 'string'
    ? value.split(',').map((item) => item.trim()).filter(Boolean)
    : [];

const getDataset = async (
  key: DatasetKey,
  filter: Record<string, unknown>,
  limit: number,
  currencyCodes: string[],
): Promise<unknown> => {
  const find = (model: any, query = filter) => model.find(query).limit(limit).lean();

  switch (key) {
    case 'forex': return currencyCodes.length
      ? find(Forex, { $or: [{ from_code: { $in: currencyCodes } }, { to_code: { $in: currencyCodes } }] })
      : find(Forex, {});
    case 'forex_interbank': return find(ForexInterbank);
    case 'stocks': {
      const stockFilter: Record<string, unknown> = {};
      if (filter.country_code) stockFilter['about.country_code'] = filter.country_code;
      if (filter.region) stockFilter['about.region'] = filter.region;
      return find(Profile, stockFilter);
    }
    case 'commodities': return find(Commodity, {});
    case 'crypto': return find(Crypto, {});
    case 'indices': return find(Index);
    case 'bonds': return find(Bond);
    case 'etfs': return find(ETF);
    case 'mutual_funds': return find(MutualFund);
    case 'economy': {
      const entries = await Promise.all(Object.entries(ECONOMIC_MODELS).map(async ([name, model]) => [
        name, await find(model),
      ]));
      return Object.fromEntries(entries);
    }
    case 'local': return find(EconomicObservation);
    case 'pumps': return find(Pump);
    default: return [];
  }
};

export const getSharedData = async (req: Request, res: Response): Promise<void> => {
  try {
    const rawInclude = parseList(req.query.include);
    const presetValue = req.params.preset || req.query.preset;
    const preset = typeof presetValue === 'string' ? presetValue.toLowerCase() : '';
    if (preset && !PRESETS[preset]) {
      res.status(400).json({ success: false, code: 400, message: 'Unknown shared preset.', details: { supported: Object.keys(PRESETS) } });
      return;
    }
    const requested = rawInclude.length
      ? rawInclude
      : PRESETS[preset] || DATASET_KEYS;
    const include = [...new Set(requested)] as DatasetKey[];
    const invalid = include.filter((key) => !DATASET_KEYS.includes(key));
    if (invalid.length) {
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Unsupported shared dataset.',
        details: { invalid, supported: DATASET_KEYS },
      });
      return;
    }

    const pageLimit = Number(req.query.limit ?? 100);
    if (!Number.isInteger(pageLimit) || pageLimit < 1 || pageLimit > 500) {
      res.status(400).json({
        success: false, code: 400,
        message: 'limit must be an integer between 1 and 500.',
      });
      return;
    }

    const filter: Record<string, unknown> = {};
    if (!req.query.country && (preset === 'ghana' || preset === 'local')) filter.country_code = 'GH';
    if (!req.query.region && preset === 'africa') filter.region = 'AF';
    if (req.query.country) {
      const countryCode = normalizeCountryCode(String(req.query.country));
      if (!countryCode) {
        res.status(400).json({ success: false, code: 400, message: 'Invalid country code.' });
        return;
      }
      filter.country_code = countryCode;
    }
    if (req.query.region) {
      const region = normalizeRegionCode(String(req.query.region));
      if (!region) {
        res.status(400).json({ success: false, code: 400, message: 'Invalid region code.' });
        return;
      }
      filter.region = region;
    }

    const currencyCodes = filter.country_code
      ? currencyCodesForCountry(String(filter.country_code))
      : filter.region
        ? currencyCodesForRegion(filter.region as RegionCode)
        : [];

    const tasks = await Promise.allSettled(include.map(async (key) => {
      const data = await getDataset(key, filter, pageLimit, currencyCodes);
      return [key, data] as const;
    }));

    const data: Record<string, unknown> = {};
    const errors: Array<{ dataset: string; message: string }> = [];
    tasks.forEach((task, index) => {
      const key = include[index];
      if (task.status === 'fulfilled') data[key] = task.value[1];
      else errors.push({
        dataset: key,
        message: task.reason instanceof Error ? task.reason.message : 'Dataset retrieval failed.',
      });
    });

    res.status(errors.length ? 207 : 200).json({
      success: errors.length === 0,
      code: errors.length ? 207 : 200,
      partial: errors.length > 0,
      data,
      errors,
      meta: {
        requested: include,
        returned: Object.keys(data),
        limit: pageLimit,
        country: filter.country_code || null,
        region: filter.region || null,
        generated_at: new Date().toISOString(),
      },
    });
  } catch (error) {
    console.error('Shared data request failed:', error);
    res.status(500).json({
      success: false, code: 500,
      message: 'Unable to retrieve shared market data.',
    });
  }
};
