import type { Request, Response } from 'express';
import type { Model } from 'mongoose';
import { normalizeCountryCode, normalizeRegionCode } from '../utils/countryRegion';

type GeographyOptions = {
  countryField?: string;
  regionField?: string;
  defaultLimit?: number;
  maxLimit?: number;
};

const csv = (value: unknown): string[] => {
  if (value === undefined || value === null || value === '') return [];
  const values = Array.isArray(value) ? value : [value];
  return values.flatMap((item) => String(item).split(',')).map((item) => item.trim()).filter(Boolean);
};

const pagination = (req: Request, defaultLimit: number, maxLimit: number) => {
  const rawPage = Number(req.query.page ?? 1);
  const rawLimit = Number(req.query.limit ?? defaultLimit);
  if (!Number.isSafeInteger(rawPage) || rawPage < 1 || !Number.isSafeInteger(rawLimit) || rawLimit < 1) {
    throw new Error('page and limit must be positive integers.');
  }
  return { page: rawPage, limit: Math.min(rawLimit, maxLimit), skip: (rawPage - 1) * Math.min(rawLimit, maxLimit) };
};

export const createGeographyHandlers = (
  model: Model<any>,
  options: GeographyOptions = {},
) => {
  const countryField = options.countryField ?? 'country_code';
  const regionField = options.regionField ?? 'region';
  const defaultLimit = options.defaultLimit ?? 100;
  const maxLimit = options.maxLimit ?? 500;

  const respond = async (req: Request, res: Response, mode: 'country' | 'region') => {
    try {
      const { page, limit, skip } = pagination(req, defaultLimit, maxLimit);
      const clauses: Record<string, unknown>[] = [];

      if (mode === 'country') {
        const countryCode = normalizeCountryCode(req.params.countryCode);
        if (!countryCode) throw new Error('countryCode is required.');
        clauses.push({ [countryField]: countryCode });
      } else {
        const requestedRegion = String(req.params.regionCode ?? '').trim().toUpperCase();
        if (requestedRegion !== 'WORLD') {
          const region = normalizeRegionCode(requestedRegion);
          if (!region) throw new Error('regionCode must be WORLD, AF, NA, SA, EU, AS or OC.');
          clauses.push({ [regionField]: region });
        }

        const excludedCountries = csv(req.query.excludeCountries).map((value) => normalizeCountryCode(value));
        const excludedRegions = csv(req.query.excludeRegions).map((value) => normalizeRegionCode(value));
        if (excludedCountries.length) clauses.push({ [countryField]: { $nin: excludedCountries } });
        if (excludedRegions.length) clauses.push({ [regionField]: { $nin: excludedRegions } });
      }

      const query = clauses.length ? { $and: clauses } : {};
      const [items, total] = await Promise.all([
        model.find(query).select('-__v').sort({ updatedAt: -1, code: 1 }).skip(skip).limit(limit).lean(),
        model.countDocuments(query),
      ]);

      res.status(200).json({
        success: true,
        code: 200,
        data: items,
        pagination: { total, page, limit, total_pages: Math.ceil(total / limit) },
        filters: mode === 'country'
          ? { country_code: clauses[0][countryField] }
          : {
              region: String(req.params.regionCode).toUpperCase(),
              exclude_countries: csv(req.query.excludeCountries).map((value) => value.toUpperCase()),
              exclude_regions: csv(req.query.excludeRegions).map((value) => value.toUpperCase()),
            },
      });
    } catch (error: any) {
      res.status(400).json({ success: false, code: 400, message: error.message || 'Invalid geography filter.' });
    }
  };

  return {
    byCountry: (req: Request, res: Response) => respond(req, res, 'country'),
    byRegion: (req: Request, res: Response) => respond(req, res, 'region'),
  };
};
