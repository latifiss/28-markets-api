import type { Request, Response } from 'express';
import { normalizeRegionCode } from '../utils/countryRegion';
import { resolveHistoryDateRange, filterHistoryByRange, filterHistoryByAvailableDays } from '../utils/historyDateRange';
import Index from '../models/indice.model';
import { createGeographyHandlers } from './geography.controller';
import { setCache, getCache, deleteCacheByPattern } from '../lib/cache';

const invalidateCache = async (code: string | null = null): Promise<void> => {
  await deleteCacheByPattern('index:*');
  if (code) {
    await deleteCacheByPattern(`index:code:${code}`);
  }
};

export const createIndex = async (req: Request, res: Response): Promise<void> => {
  try {
    const indexData = req.body;
    const requiredFields = ['code', 'name', 'country', 'category', 'price', 'percentage_change'];
    const missingFields = requiredFields.filter((field) => indexData[field] === undefined || indexData[field] === null || indexData[field] === '');

    if (missingFields.length > 0) {
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Missing required fields',
        details: { missingFields },
      });
      return;
    }

    const existingIndex = await Index.findOne({ code: indexData.code });
    if (existingIndex) {
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Index with this code already exists',
        details: {
          duplicateField: 'code',
          duplicateValue: indexData.code,
        },
      });
      return;
    }

    indexData.price_history = Array.isArray(indexData.price_history) ? indexData.price_history : [];
    if (indexData.price_history.length === 0) {
      indexData.price_history.push({
        date: indexData.last_updated || new Date(),
        price: indexData.price,
        percentage_change: indexData.percentage_change,
      });
    }

    const newIndex = await Index.create(indexData);
    await invalidateCache(indexData.code);

    res.status(201).json({
      success: true,
      code: 201,
      message: 'Index created successfully',
      data: newIndex,
    });
  } catch (error: any) {
    if (error.code === 11000) {
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Duplicate entry. Index code already exists',
        details: {
          duplicateField: 'code',
          duplicateValue: error.keyValue.code,
        },
      });
      return;
    }

    if (error.name === 'ValidationError') {
      const errors = Object.values(error.errors).map((err: any) => ({
        field: err.path,
        message: err.message,
      }));
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Validation failed',
        details: { errors },
      });
      return;
    }

    console.error('Create index error:', error);
    res.status(500).json({
      success: false,
      code: 500,
      message: 'Internal server error creating index',
      errorId: `ERR-${Date.now()}`,
    });
  }
};

export const updateIndex = async (req: Request, res: Response): Promise<void> => {
  try {
    const { code } = req.params;
    const updateData = req.body;

    const index = await Index.findOne({ code });
    if (!index) {
      res.status(404).json({
        success: false,
        code: 404,
        message: 'Index not found',
        details: { code },
      });
      return;
    }

    const { price_history: incomingHistory, q4_forecast: _ignoredForecast, ...fieldsToUpdate } = updateData;
    const updateOperations: any = { $set: { ...fieldsToUpdate } };

    if (updateData.price !== undefined) {
      const latestScrapedPoint = Array.isArray(incomingHistory) && incomingHistory.length > 0
        ? incomingHistory[incomingHistory.length - 1]
        : null;

      updateOperations.$set.last_updated = updateData.last_updated || new Date();
      updateOperations.$push = {
        price_history: {
          date: latestScrapedPoint?.date || updateData.last_updated || new Date(),
          price: updateData.price,
          percentage_change: updateData.percentage_change,
        },
      };
    }

    const updatedIndex = await Index.findOneAndUpdate(
      { code },
      updateOperations,
      { new: true, runValidators: true }
    );

    await invalidateCache(code as string);

    res.status(200).json({
      success: true,
      code: 200,
      message: 'Index updated successfully',
      data: updatedIndex,
    });
  } catch (error: any) {
    if (error.code === 11000) {
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Duplicate entry. Index code already exists',
        details: {
          duplicateField: 'code',
          duplicateValue: error.keyValue.code,
        },
      });
      return;
    }

    if (error.name === 'ValidationError') {
      const errors = Object.values(error.errors).map((err: any) => ({
        field: err.path,
        message: err.message,
      }));
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Validation failed',
        details: { errors },
      });
      return;
    }

    console.error('Update index error:', error);
    res.status(500).json({
      success: false,
      code: 500,
      message: 'Internal server error updating index',
      errorId: `ERR-${Date.now()}`,
    });
  }
};

export const getAllIndices = async (req: Request, res: Response): Promise<void> => {
  try {
    let { sortBy = 'code', limit } = req.query;
    const sortByString = Array.isArray(sortBy) ? sortBy[0] : sortBy;
    const limitString = Array.isArray(limit) ? limit[0] : limit;
    const region = req.query.region ? normalizeRegionCode(req.query.region) : undefined;
    const countryCode = req.query.country_code ? String(req.query.country_code).trim().toUpperCase() : undefined;
    const cacheKey = `index:all:${sortByString}:${limitString || 'all'}:${region || 'all'}:${countryCode || 'all'}`;
    const cached = await getCache(cacheKey);
    if (cached) {
      res.status(200).json({
        success: true,
        code: 200,
        fromCache: true,
        data: cached,
      });
      return;
    }

    const filter: Record<string, any> = {};
    if (region) filter.region = region;
    if (countryCode) filter.country_code = countryCode;
    let query = Index.find(filter);

    if (sortByString) {
      query = query.sort(sortByString as string);
    }

    if (limitString) {
      query = query.limit(parseInt(limitString as string));
    }

    const indices = await query.exec();
    await setCache(cacheKey, indices);

    res.status(200).json({
      success: true,
      code: 200,
      fromCache: false,
      data: indices,
    });
  } catch (error: any) {
    console.error('Get all indices error:', error);
    res.status(500).json({
      success: false,
      code: 500,
      message: 'Internal server error fetching indices',
      errorId: `ERR-${Date.now()}`,
    });
  }
};

export const getIndexByCode = async (req: Request, res: Response): Promise<void> => {
  try {
    const { code } = req.params;

    const cacheKey = `index:code:${code}`;
    const cached = await getCache(cacheKey);
    if (cached) {
      res.status(200).json({
        success: true,
        code: 200,
        fromCache: true,
        data: cached,
      });
      return;
    }

    const index = await Index.findOne({ code });
    if (!index) {
      res.status(404).json({
        success: false,
        code: 404,
        message: 'Index not found',
        details: { code },
      });
      return;
    }

    await setCache(cacheKey, index);

    res.status(200).json({
      success: true,
      code: 200,
      fromCache: false,
      data: index,
    });
  } catch (error: any) {
    console.error('Get index error:', error);
    res.status(500).json({
      success: false,
      code: 500,
      message: 'Internal server error fetching index',
      errorId: `ERR-${Date.now()}`,
    });
  }
};

export const deleteIndex = async (req: Request, res: Response): Promise<void> => {
  try {
    const { code } = req.params;

    const deletedIndex = await Index.findOneAndDelete({ code });
    if (!deletedIndex) {
      res.status(404).json({
        success: false,
        code: 404,
        message: 'Index not found',
        details: { code },
      });
      return;
    }

    await invalidateCache(code as string);

    res.status(200).json({
      success: true,
      code: 200,
      message: 'Index deleted successfully',
      data: {
        code: deletedIndex.code,
        name: deletedIndex.name,
      },
    });
  } catch (error: any) {
    console.error('Delete index error:', error);
    res.status(500).json({
      success: false,
      code: 500,
      message: 'Internal server error deleting index',
      errorId: `ERR-${Date.now()}`,
    });
  }
};

export const getIndexHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const { code } = req.params;
    const resolved = resolveHistoryDateRange(req.query as Record<string, unknown>);
    if (resolved.error) { res.status(400).json({ success: false, code: 400, message: resolved.error }); return; }
    const limit = Math.min(100000, Math.max(1, Number(req.query.limit) || 100000));
    const cacheKey = `index:code:${code}:history:${resolved.range}:${resolved.startDate?.toISOString() || 'all'}:${resolved.endDate.toISOString()}:${limit}`;
    const cached = await getCache(cacheKey);
    if (cached) { res.status(200).json({ success: true, code: 200, fromCache: true, data: cached }); return; }
    const index = await Index.findOne({ code }).select('code name price_history');
    if (!index) { res.status(404).json({ success: false, code: 404, message: 'Index not found', details: { code } }); return; }
    const allHistory = (index.price_history || []) as any[];
    const history = (resolved.range === '1w'
      ? filterHistoryByAvailableDays(allHistory, (entry) => entry.date, 5, resolved.endExclusive)
      : filterHistoryByRange(allHistory, resolved)).slice(0, limit);
    const result = {
      code: index.code, name: index.name, price_history: history, total_entries: history.length,
      range: resolved.range, start_date: resolved.startDate?.toISOString().slice(0,10) ?? (history[0]?.date ? new Date(history[0].date).toISOString().slice(0,10) : null),
      end_date: resolved.endDate.toISOString().slice(0,10),
    };
    await setCache(cacheKey, result, 300);
    res.status(200).json({ success: true, code: 200, fromCache: false, data: result });
  } catch (error: any) {
    console.error('Get index history error:', error);
    res.status(500).json({ success: false, code: 500, message: 'Internal server error fetching index history', errorId: `ERR-${Date.now()}` });
  }
};

export const addIndexHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const { code } = req.params;
    const { date, price, percentage_change } = req.body;

    if (price === undefined || price === null || Number.isNaN(Number(price))) {
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Price is required',
        details: { required: ['price'] },
      });
      return;
    }

    const newPriceEntry = {
      date: date || new Date(),
      price: Number(price),
      percentage_change: percentage_change === undefined ? undefined : Number(percentage_change),
    };

    const updatedIndex = await Index.findOneAndUpdate(
      { code },
      {
        $push: { price_history: newPriceEntry },
        $set: { last_updated: new Date() },
      },
      { new: true }
    );

    if (!updatedIndex) {
      res.status(404).json({
        success: false,
        code: 404,
        message: 'Index not found',
        details: { code },
      });
      return;
    }

    await invalidateCache(code as string);

    res.status(200).json({
      success: true,
      code: 200,
      message: 'Price history added successfully',
      data: {
        code: updatedIndex.code,
        new_price_entry: newPriceEntry,
        total_history_entries: updatedIndex.price_history.length,
      },
    });
  } catch (error: any) {
    console.error('Add index history error:', error);
    res.status(500).json({
      success: false,
      code: 500,
      message: 'Internal server error adding price history',
      errorId: `ERR-${Date.now()}`,
    });
  }
};

export const updateIndexPrice = async (req: Request, res: Response): Promise<void> => {
  try {
    const { code } = req.params;
    const codeString = Array.isArray(code) ? code[0] : code;
    const { price, percentage_change, monthly_change, yearly_change } = req.body;

    if (price === undefined || price === null || Number.isNaN(Number(price))) {
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Price is required',
        details: { required: ['price'] },
      });
      return;
    }

    const now = new Date();
    const updateOperations: any = {
      $set: {
        price: Number(price),
        last_updated: now,
      },
      $push: {
        price_history: {
          date: now,
          price: Number(price),
          percentage_change: percentage_change === undefined ? undefined : Number(percentage_change),
        },
      },
    };

    if (percentage_change !== undefined) updateOperations.$set.percentage_change = Number(percentage_change);
    if (monthly_change !== undefined) updateOperations.$set.monthly_change = Number(monthly_change);
    if (yearly_change !== undefined) updateOperations.$set.yearly_change = Number(yearly_change);

    const updatedIndex = await Index.findOneAndUpdate(
      { code: codeString },
      updateOperations,
      { new: true, runValidators: true }
    );

    if (!updatedIndex) {
      res.status(404).json({
        success: false,
        code: 404,
        message: 'Index not found',
        details: { code: codeString },
      });
      return;
    }

    await invalidateCache(codeString);

    res.status(200).json({
      success: true,
      code: 200,
      message: 'Index price updated successfully',
      data: updatedIndex,
    });
  } catch (error: any) {
    console.error('Update index price error:', error);
    res.status(500).json({
      success: false,
      code: 500,
      message: 'Internal server error updating index price',
      errorId: `ERR-${Date.now()}`,
    });
  }
};

const indexGeography = createGeographyHandlers(Index);
export const getIndexByCountry = indexGeography.byCountry;
export const getIndexByRegion = indexGeography.byRegion;
