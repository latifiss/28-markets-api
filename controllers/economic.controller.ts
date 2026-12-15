import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import {
  GDPGrowthQuarterly, GDPGrowthAnnual, GovernmentGDPValue, InterestRate, InflationRate,
  UnemploymentRate, BalanceOfTrade, GovernmentDebtToGDP, GovernmentDebtValue,
  GovernmentBudgetValue, GovernmentRevenues, FiscalExpenditure, GovernmentSpending,
  EconomicObservation, ECONOMIC_SECTORS,
} from '../models/economic.model';
import { setCache, getCache, deleteCacheByPattern } from '../lib/cache';

export const invalidateCache = async (
  indicatorName: string,
  specificKey?: string,
): Promise<void> => {
  await deleteCacheByPattern(`economic:${indicatorName}:*`);
  if (specificKey) {
    await deleteCacheByPattern(`economic:${indicatorName}:${specificKey}`);
  }
};

const createHandler = async (
  Model: any,
  req: Request,
  res: Response,
  indicatorName: string,
): Promise<void> => {
  try {
    if ((req as any).rateLimit && (req as any).rateLimit.remaining === 0) {
      res.status(429).json({
        success: false,
        code: 429,
        message: 'Too many requests. Rate limit exceeded',
        details: {
          limit: (req as any).rateLimit.limit,
          resetIn: (req as any).rateLimit.resetIn,
        },
      });
      return;
    }

    const newIndicator = new Model(req.body);
    const savedIndicator = await newIndicator.save();

    if (savedIndicator && typeof (savedIndicator as any).addToHistory === 'function') {
      await (savedIndicator as any).addToHistory();
    }

    await invalidateCache(indicatorName);

    res.status(201).json({
      success: true,
      code: 201,
      message: `${indicatorName} created successfully`,
      data: savedIndicator,
    });
  } catch (error: any) {
    if (error.code === 11000) {
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Duplicate entry',
        details: {
          duplicateField: Object.keys(error.keyPattern)[0],
          duplicateValue: Object.values(error.keyValue)[0],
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

    console.error(`Create ${indicatorName} error:`, error);
    res.status(500).json({
      success: false,
      code: 500,
      message: `Internal server error creating ${indicatorName}`,
      errorId: `ECON-ERR-${Date.now()}`,
    });
  }
};

const getAllHandler = async (
  Model: any,
  req: Request,
  res: Response,
  indicatorName: string,
): Promise<void> => {
  try {
    if ((req as any).rateLimit && (req as any).rateLimit.remaining === 0) {
      res.status(429).json({
        success: false,
        code: 429,
        message: 'Too many requests. Rate limit exceeded',
        details: {
          limit: (req as any).rateLimit.limit,
          resetIn: (req as any).rateLimit.resetIn,
        },
      });
      return;
    }

    const {
      page = 1,
      limit = 50,
      year,
      sortBy = 'year',
      sortOrder = 'desc',
    } = req.query;

    const pageNum = parseInt(page as string);
    const limitNum = parseInt(limit as string);

    const cacheKey = `economic:${indicatorName}:all:${pageNum}:${limitNum}:${year}:${sortBy}:${sortOrder}`;
    const cached = await getCache(cacheKey);

    if (cached) {
      res.status(200).json({
        success: true,
        code: 200,
        fromCache: true,
        ...cached,
      });
      return;
    }

    const query: any = {};
    if (year) {
      query.year = parseInt(year as string);
    }

    const skip = (pageNum - 1) * limitNum;
    const total = await Model.countDocuments(query);

    const sort: any = {};
    sort[sortBy as string] = sortOrder === 'desc' ? -1 : 1;

    const data = await Model.find(query)
      .sort(sort)
      .skip(skip)
      .limit(limitNum)
      .lean();

    const result = {
      success: true,
      code: 200,
      fromCache: false,
      data,
      pagination: {
        page: pageNum,
        limit: limitNum,
        total,
        pages: Math.ceil(total / limitNum),
        hasNext: skip + data.length < total,
        hasPrev: pageNum > 1,
      },
      filters: {
        year: year || null,
        sortBy,
        sortOrder,
      },
    };

    await setCache(cacheKey, result, 300);

    res.status(200).json(result);
  } catch (error: any) {
    console.error(`Get all ${indicatorName} error:`, error);
    res.status(500).json({
      success: false,
      code: 500,
      message: `Internal server error fetching ${indicatorName}`,
      errorId: `ECON-ERR-${Date.now()}`,
    });
  }
};

const getLatestHandler = async (
  Model: any,
  req: Request,
  res: Response,
  indicatorName: string,
): Promise<void> => {
  try {
    if ((req as any).rateLimit && (req as any).rateLimit.remaining === 0) {
      res.status(429).json({
        success: false,
        code: 429,
        message: 'Too many requests. Rate limit exceeded',
        details: {
          limit: (req as any).rateLimit.limit,
          resetIn: (req as any).rateLimit.resetIn,
        },
      });
      return;
    }

    const cacheKey = `economic:${indicatorName}:latest`;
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

    const latest = await (Model.findLatest ? Model.findLatest() : Model.findOne().sort({ year: -1 }));

    if (!latest) {
      res.status(404).json({
        success: false,
        code: 404,
        message: `No ${indicatorName} data found`,
      });
      return;
    }

    await setCache(cacheKey, latest, 300);

    res.status(200).json({
      success: true,
      code: 200,
      fromCache: false,
      data: latest,
    });
  } catch (error: any) {
    console.error(`Get latest ${indicatorName} error:`, error);
    res.status(500).json({
      success: false,
      code: 500,
      message: `Internal server error fetching latest ${indicatorName}`,
      errorId: `ECON-ERR-${Date.now()}`,
    });
  }
};

const updateHandler = async (
  Model: any,
  req: Request,
  res: Response,
  indicatorName: string,
): Promise<void> => {
  try {
    if ((req as any).rateLimit && (req as any).rateLimit.remaining === 0) {
      res.status(429).json({
        success: false,
        code: 429,
        message: 'Too many requests. Rate limit exceeded',
        details: {
          limit: (req as any).rateLimit.limit,
          resetIn: (req as any).rateLimit.resetIn,
        },
      });
      return;
    }

    let { id } = req.params;
    const { current_value, current_balance, ...updateData } = req.body;

    if (Array.isArray(id)) {
      id = id[0];
    }

    let query: any = {};

    if (id && typeof id === 'string' && mongoose.Types.ObjectId.isValid(id)) {
      query._id = new mongoose.Types.ObjectId(id);
    } else if (updateData.quarter && updateData.year) {
      query = { quarter: updateData.quarter, year: updateData.year };
    } else if (updateData.month && updateData.year) {
      query = { month: updateData.month, year: updateData.year };
    } else if (updateData.year) {
      query = { year: updateData.year };
    } else if (Model.modelName.includes('GovernmentDebt')) {
      const latest = await Model.findOne().sort({ year: -1, month: -1, quarter: -1 });
      if (latest) {
        query._id = latest._id;
      } else {
        res.status(404).json({
          success: false,
          code: 404,
          message: 'No record found to update',
        });
        return;
      }
    } else {
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Missing query parameters',
        details: { required: ['id or (year, month/quarter)'] },
      });
      return;
    }

    if (!query || Object.keys(query).length === 0) {
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid query parameters',
      });
      return;
    }

    const existing = await Model.findOne(query);
    if (!existing) {
      res.status(404).json({
        success: false,
        code: 404,
        message: `${indicatorName} record not found`,
      });
      return;
    }

    const updateOperations: any = { $set: updateData };

    if (current_value !== undefined) {
      updateOperations.$set.previous_value = existing.current_value;
      updateOperations.$set.current_value = current_value;
    }

    if (current_balance !== undefined) {
      updateOperations.$set.previous_balance = existing.current_balance;
      updateOperations.$set.current_balance = current_balance;
    }

    const updated = await Model.findOneAndUpdate(query, updateOperations, {
      new: true,
      runValidators: true,
    });

    if (updated && typeof (updated as any).addToHistory === 'function') {
      await (updated as any).addToHistory();
    }

    await invalidateCache(indicatorName, id);

    res.status(200).json({
      success: true,
      code: 200,
      message: `${indicatorName} updated successfully`,
      data: updated,
    });
  } catch (error: any) {
    if (error.code === 11000) {
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Duplicate entry',
        details: {
          duplicateField: Object.keys(error.keyPattern)[0],
          duplicateValue: Object.values(error.keyValue)[0],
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

    console.error(`Update ${indicatorName} error:`, error);
    res.status(500).json({
      success: false,
      code: 500,
      message: `Internal server error updating ${indicatorName}`,
      errorId: `ECON-ERR-${Date.now()}`,
    });
  }
};

const deleteHandler = async (
  Model: any,
  req: Request,
  res: Response,
  indicatorName: string,
): Promise<void> => {
  try {
    if ((req as any).rateLimit && (req as any).rateLimit.remaining === 0) {
      res.status(429).json({
        success: false,
        code: 429,
        message: 'Too many requests. Rate limit exceeded',
        details: {
          limit: (req as any).rateLimit.limit,
          resetIn: (req as any).rateLimit.resetIn,
        },
      });
      return;
    }

    let { id } = req.params;

    if (Array.isArray(id)) {
      id = id[0];
    }

    if (!id || typeof id !== 'string' || !mongoose.Types.ObjectId.isValid(id)) {
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Invalid ID',
      });
      return;
    }

    const deleted = await Model.findByIdAndDelete(id);

    if (!deleted) {
      res.status(404).json({
        success: false,
        code: 404,
        message: `${indicatorName} record not found`,
      });
      return;
    }

    await invalidateCache(indicatorName, id);

    const response: any = {
      success: true,
      code: 200,
      message: `${indicatorName} deleted successfully`,
      data: {
        year: deleted.year,
      },
    };

    if (deleted.month) {
      response.data.month = deleted.month;
    }
    if (deleted.quarter) {
      response.data.quarter = deleted.quarter;
    }

    res.status(200).json(response);
  } catch (error: any) {
    console.error(`Delete ${indicatorName} error:`, error);
    res.status(500).json({
      success: false,
      code: 500,
      message: `Internal server error deleting ${indicatorName}`,
      errorId: `ECON-ERR-${Date.now()}`,
    });
  }
};

const getHistoryHandler = async (
  Model: any,
  req: Request,
  res: Response,
  indicatorName: string,
): Promise<void> => {
  try {
    if ((req as any).rateLimit && (req as any).rateLimit.remaining === 0) {
      res.status(429).json({
        success: false,
        code: 429,
        message: 'Too many requests. Rate limit exceeded',
        details: {
          limit: (req as any).rateLimit.limit,
          resetIn: (req as any).rateLimit.resetIn,
        },
      });
      return;
    }

    const { startYear, endYear } = req.query;

    const cacheKey = `economic:${indicatorName}:history:${startYear}:${endYear}`;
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

    const query: any = {};

    if (startYear || endYear) {
      query.year = {};
      if (startYear) query.year.$gte = parseInt(startYear as string);
      if (endYear) query.year.$lte = parseInt(endYear as string);
    }

    const history = await Model.find(query)
      .select('year month quarter current_value previous_value current_balance previous_balance')
      .sort({ year: -1, month: -1, quarter: -1 });

    await setCache(cacheKey, history, 600);

    res.status(200).json({
      success: true,
      code: 200,
      fromCache: false,
      data: history,
    });
  } catch (error: any) {
    console.error(`Get ${indicatorName} history error:`, error);
    res.status(500).json({
      success: false,
      code: 500,
      message: `Internal server error fetching ${indicatorName} history`,
      errorId: `ECON-ERR-${Date.now()}`,
    });
  }
};

export const createGDPGrowthQuarterly = async (
  req: Request,
  res: Response,
): Promise<void> => createHandler(GDPGrowthQuarterly, req, res, 'GDP Growth Quarterly');

export const getAllGDPGrowthQuarterly = async (
  req: Request,
  res: Response,
): Promise<void> => getAllHandler(GDPGrowthQuarterly, req, res, 'GDP Growth Quarterly');

export const getLatestGDPGrowthQuarterly = async (
  req: Request,
  res: Response,
): Promise<void> => getLatestHandler(GDPGrowthQuarterly, req, res, 'GDP Growth Quarterly');

export const updateGDPGrowthQuarterly = async (
  req: Request,
  res: Response,
): Promise<void> => updateHandler(GDPGrowthQuarterly, req, res, 'GDP Growth Quarterly');

export const deleteGDPGrowthQuarterly = async (
  req: Request,
  res: Response,
): Promise<void> => deleteHandler(GDPGrowthQuarterly, req, res, 'GDP Growth Quarterly');

export const getGDPGrowthQuarterlyHistory = async (
  req: Request,
  res: Response,
): Promise<void> => getHistoryHandler(GDPGrowthQuarterly, req, res, 'GDP Growth Quarterly');

export const createGDPGrowthAnnual = async (
  req: Request,
  res: Response,
): Promise<void> => createHandler(GDPGrowthAnnual, req, res, 'GDP Growth Annual');

export const getAllGDPGrowthAnnual = async (
  req: Request,
  res: Response,
): Promise<void> => getAllHandler(GDPGrowthAnnual, req, res, 'GDP Growth Annual');

export const getLatestGDPGrowthAnnual = async (
  req: Request,
  res: Response,
): Promise<void> => getLatestHandler(GDPGrowthAnnual, req, res, 'GDP Growth Annual');

export const updateGDPGrowthAnnual = async (
  req: Request,
  res: Response,
): Promise<void> => updateHandler(GDPGrowthAnnual, req, res, 'GDP Growth Annual');

export const deleteGDPGrowthAnnual = async (
  req: Request,
  res: Response,
): Promise<void> => deleteHandler(GDPGrowthAnnual, req, res, 'GDP Growth Annual');

export const getGDPGrowthAnnualHistory = async (
  req: Request,
  res: Response,
): Promise<void> => getHistoryHandler(GDPGrowthAnnual, req, res, 'GDP Growth Annual');

export const createGovernmentGDPValue = async (
  req: Request,
  res: Response,
): Promise<void> => createHandler(GovernmentGDPValue, req, res, 'Government GDP Value');

export const getAllGovernmentGDPValue = async (
  req: Request,
  res: Response,
): Promise<void> => getAllHandler(GovernmentGDPValue, req, res, 'Government GDP Value');

export const getLatestGovernmentGDPValue = async (
  req: Request,
  res: Response,
): Promise<void> => getLatestHandler(GovernmentGDPValue, req, res, 'Government GDP Value');

export const updateGovernmentGDPValue = async (
  req: Request,
  res: Response,
): Promise<void> => updateHandler(GovernmentGDPValue, req, res, 'Government GDP Value');

export const deleteGovernmentGDPValue = async (
  req: Request,
  res: Response,
): Promise<void> => deleteHandler(GovernmentGDPValue, req, res, 'Government GDP Value');

export const getGovernmentGDPValueHistory = async (
  req: Request,
  res: Response,
): Promise<void> => getHistoryHandler(GovernmentGDPValue, req, res, 'Government GDP Value');

export const createInterestRate = async (
  req: Request,
  res: Response,
): Promise<void> => createHandler(InterestRate, req, res, 'Interest Rate');

export const getAllInterestRate = async (
  req: Request,
  res: Response,
): Promise<void> => getAllHandler(InterestRate, req, res, 'Interest Rate');

export const getLatestInterestRate = async (
  req: Request,
  res: Response,
): Promise<void> => getLatestHandler(InterestRate, req, res, 'Interest Rate');

export const updateInterestRate = async (
  req: Request,
  res: Response,
): Promise<void> => updateHandler(InterestRate, req, res, 'Interest Rate');

export const deleteInterestRate = async (
  req: Request,
  res: Response,
): Promise<void> => deleteHandler(InterestRate, req, res, 'Interest Rate');

export const getInterestRateHistory = async (
  req: Request,
  res: Response,
): Promise<void> => getHistoryHandler(InterestRate, req, res, 'Interest Rate');

export const createInflationRate = async (
  req: Request,
  res: Response,
): Promise<void> => createHandler(InflationRate, req, res, 'Inflation Rate');

export const getAllInflationRate = async (
  req: Request,
  res: Response,
): Promise<void> => getAllHandler(InflationRate, req, res, 'Inflation Rate');

export const getLatestInflationRate = async (
  req: Request,
  res: Response,
): Promise<void> => getLatestHandler(InflationRate, req, res, 'Inflation Rate');

export const updateInflationRate = async (
  req: Request,
  res: Response,
): Promise<void> => updateHandler(InflationRate, req, res, 'Inflation Rate');

export const deleteInflationRate = async (
  req: Request,
  res: Response,
): Promise<void> => deleteHandler(InflationRate, req, res, 'Inflation Rate');

export const getInflationRateHistory = async (
  req: Request,
  res: Response,
): Promise<void> => getHistoryHandler(InflationRate, req, res, 'Inflation Rate');

export const createUnemploymentRate = async (
  req: Request,
  res: Response,
): Promise<void> => createHandler(UnemploymentRate, req, res, 'Unemployment Rate');

export const getAllUnemploymentRate = async (
  req: Request,
  res: Response,
): Promise<void> => getAllHandler(UnemploymentRate, req, res, 'Unemployment Rate');

export const getLatestUnemploymentRate = async (
  req: Request,
  res: Response,
): Promise<void> => getLatestHandler(UnemploymentRate, req, res, 'Unemployment Rate');

export const updateUnemploymentRate = async (
  req: Request,
  res: Response,
): Promise<void> => updateHandler(UnemploymentRate, req, res, 'Unemployment Rate');

export const deleteUnemploymentRate = async (
  req: Request,
  res: Response,
): Promise<void> => deleteHandler(UnemploymentRate, req, res, 'Unemployment Rate');

export const getUnemploymentRateHistory = async (
  req: Request,
  res: Response,
): Promise<void> => getHistoryHandler(UnemploymentRate, req, res, 'Unemployment Rate');

export const createBalanceOfTrade = async (
  req: Request,
  res: Response,
): Promise<void> => createHandler(BalanceOfTrade, req, res, 'Balance of Trade');

export const getAllBalanceOfTrade = async (
  req: Request,
  res: Response,
): Promise<void> => getAllHandler(BalanceOfTrade, req, res, 'Balance of Trade');

export const getLatestBalanceOfTrade = async (
  req: Request,
  res: Response,
): Promise<void> => getLatestHandler(BalanceOfTrade, req, res, 'Balance of Trade');

export const updateBalanceOfTrade = async (
  req: Request,
  res: Response,
): Promise<void> => updateHandler(BalanceOfTrade, req, res, 'Balance of Trade');

export const deleteBalanceOfTrade = async (
  req: Request,
  res: Response,
): Promise<void> => deleteHandler(BalanceOfTrade, req, res, 'Balance of Trade');

export const getBalanceOfTradeHistory = async (
  req: Request,
  res: Response,
): Promise<void> => getHistoryHandler(BalanceOfTrade, req, res, 'Balance of Trade');

export const createGovernmentDebtToGDP = async (
  req: Request,
  res: Response,
): Promise<void> => createHandler(GovernmentDebtToGDP, req, res, 'Government Debt to GDP');

export const getAllGovernmentDebtToGDP = async (
  req: Request,
  res: Response,
): Promise<void> => getAllHandler(GovernmentDebtToGDP, req, res, 'Government Debt to GDP');

export const getLatestGovernmentDebtToGDP = async (
  req: Request,
  res: Response,
): Promise<void> => getLatestHandler(GovernmentDebtToGDP, req, res, 'Government Debt to GDP');

export const updateGovernmentDebtToGDP = async (
  req: Request,
  res: Response,
): Promise<void> => updateHandler(GovernmentDebtToGDP, req, res, 'Government Debt to GDP');

export const deleteGovernmentDebtToGDP = async (
  req: Request,
  res: Response,
): Promise<void> => deleteHandler(GovernmentDebtToGDP, req, res, 'Government Debt to GDP');

export const getGovernmentDebtToGDPHistory = async (
  req: Request,
  res: Response,
): Promise<void> => getHistoryHandler(GovernmentDebtToGDP, req, res, 'Government Debt to GDP');

export const createGovernmentDebtValue = async (
  req: Request,
  res: Response,
): Promise<void> => createHandler(GovernmentDebtValue, req, res, 'Government Debt Value');

export const getAllGovernmentDebtValue = async (
  req: Request,
  res: Response,
): Promise<void> => getAllHandler(GovernmentDebtValue, req, res, 'Government Debt Value');

export const getLatestGovernmentDebtValue = async (
  req: Request,
  res: Response,
): Promise<void> => getLatestHandler(GovernmentDebtValue, req, res, 'Government Debt Value');

export const updateGovernmentDebtValue = async (
  req: Request,
  res: Response,
): Promise<void> => updateHandler(GovernmentDebtValue, req, res, 'Government Debt Value');

export const deleteGovernmentDebtValue = async (
  req: Request,
  res: Response,
): Promise<void> => deleteHandler(GovernmentDebtValue, req, res, 'Government Debt Value');

export const getGovernmentDebtValueHistory = async (
  req: Request,
  res: Response,
): Promise<void> => getHistoryHandler(GovernmentDebtValue, req, res, 'Government Debt Value');

export const createGovernmentBudgetValue = async (
  req: Request,
  res: Response,
): Promise<void> => createHandler(GovernmentBudgetValue, req, res, 'Government Budget Value');

export const getAllGovernmentBudgetValue = async (
  req: Request,
  res: Response,
): Promise<void> => getAllHandler(GovernmentBudgetValue, req, res, 'Government Budget Value');

export const getLatestGovernmentBudgetValue = async (
  req: Request,
  res: Response,
): Promise<void> => getLatestHandler(GovernmentBudgetValue, req, res, 'Government Budget Value');

export const updateGovernmentBudgetValue = async (
  req: Request,
  res: Response,
): Promise<void> => updateHandler(GovernmentBudgetValue, req, res, 'Government Budget Value');

export const deleteGovernmentBudgetValue = async (
  req: Request,
  res: Response,
): Promise<void> => deleteHandler(GovernmentBudgetValue, req, res, 'Government Budget Value');

export const getGovernmentBudgetValueHistory = async (
  req: Request,
  res: Response,
): Promise<void> => getHistoryHandler(GovernmentBudgetValue, req, res, 'Government Budget Value');

export const createGovernmentRevenues = async (
  req: Request,
  res: Response,
): Promise<void> => createHandler(GovernmentRevenues, req, res, 'Government Revenues');

export const getAllGovernmentRevenues = async (
  req: Request,
  res: Response,
): Promise<void> => getAllHandler(GovernmentRevenues, req, res, 'Government Revenues');

export const getLatestGovernmentRevenues = async (
  req: Request,
  res: Response,
): Promise<void> => getLatestHandler(GovernmentRevenues, req, res, 'Government Revenues');

export const updateGovernmentRevenues = async (
  req: Request,
  res: Response,
): Promise<void> => updateHandler(GovernmentRevenues, req, res, 'Government Revenues');

export const deleteGovernmentRevenues = async (
  req: Request,
  res: Response,
): Promise<void> => deleteHandler(GovernmentRevenues, req, res, 'Government Revenues');

export const getGovernmentRevenuesHistory = async (
  req: Request,
  res: Response,
): Promise<void> => getHistoryHandler(GovernmentRevenues, req, res, 'Government Revenues');

export const createFiscalExpenditure = async (
  req: Request,
  res: Response,
): Promise<void> => createHandler(FiscalExpenditure, req, res, 'Fiscal Expenditure');

export const getAllFiscalExpenditure = async (
  req: Request,
  res: Response,
): Promise<void> => getAllHandler(FiscalExpenditure, req, res, 'Fiscal Expenditure');

export const getLatestFiscalExpenditure = async (
  req: Request,
  res: Response,
): Promise<void> => getLatestHandler(FiscalExpenditure, req, res, 'Fiscal Expenditure');

export const updateFiscalExpenditure = async (
  req: Request,
  res: Response,
): Promise<void> => updateHandler(FiscalExpenditure, req, res, 'Fiscal Expenditure');

export const deleteFiscalExpenditure = async (
  req: Request,
  res: Response,
): Promise<void> => deleteHandler(FiscalExpenditure, req, res, 'Fiscal Expenditure');

export const getFiscalExpenditureHistory = async (
  req: Request,
  res: Response,
): Promise<void> => getHistoryHandler(FiscalExpenditure, req, res, 'Fiscal Expenditure');

export const createGovernmentSpending = async (
  req: Request,
  res: Response,
): Promise<void> => createHandler(GovernmentSpending, req, res, 'Government Spending');

export const getAllGovernmentSpending = async (
  req: Request,
  res: Response,
): Promise<void> => getAllHandler(GovernmentSpending, req, res, 'Government Spending');

export const getLatestGovernmentSpending = async (
  req: Request,
  res: Response,
): Promise<void> => getLatestHandler(GovernmentSpending, req, res, 'Government Spending');

export const updateGovernmentSpending = async (
  req: Request,
  res: Response,
): Promise<void> => updateHandler(GovernmentSpending, req, res, 'Government Spending');

export const deleteGovernmentSpending = async (
  req: Request,
  res: Response,
): Promise<void> => deleteHandler(GovernmentSpending, req, res, 'Government Spending');

export const getGovernmentSpendingHistory = async (
  req: Request,
  res: Response,
): Promise<void> => getHistoryHandler(GovernmentSpending, req, res, 'Government Spending');

export const bulkUpdateIndicators = async (
  req: Request,
  res: Response,
): Promise<void> => {
  try {
    if ((req as any).rateLimit && (req as any).rateLimit.remaining === 0) {
      res.status(429).json({
        success: false,
        code: 429,
        message: 'Too many requests. Rate limit exceeded',
        details: {
          limit: (req as any).rateLimit.limit,
          resetIn: (req as any).rateLimit.resetIn,
        },
      });
      return;
    }

    const indicatorsData = req.body;

    if (!Array.isArray(indicatorsData)) {
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Request body must be an array of indicator objects',
      });
      return;
    }

    if (indicatorsData.length > 100) {
      res.status(400).json({
        success: false,
        code: 400,
        message: 'Maximum 100 indicators can be updated in a single request',
      });
      return;
    }

    const results: any[] = [];
    const errors: any[] = [];

    for (const indicator of indicatorsData) {
      try {
        const { type, id, ...data } = indicator;

        let ModelToUse: any;
        let indicatorName: string;

        switch (type) {
          case 'gdp_growth_quarterly':
            ModelToUse = GDPGrowthQuarterly;
            indicatorName = 'GDP Growth Quarterly';
            break;
          case 'gdp_growth_annual':
            ModelToUse = GDPGrowthAnnual;
            indicatorName = 'GDP Growth Annual';
            break;
          case 'government_gdp_value':
            ModelToUse = GovernmentGDPValue;
            indicatorName = 'Government GDP Value';
            break;
          case 'interest_rate':
            ModelToUse = InterestRate;
            indicatorName = 'Interest Rate';
            break;
          case 'inflation_rate':
            ModelToUse = InflationRate;
            indicatorName = 'Inflation Rate';
            break;
          case 'unemployment_rate':
            ModelToUse = UnemploymentRate;
            indicatorName = 'Unemployment Rate';
            break;
          case 'balance_of_trade':
            ModelToUse = BalanceOfTrade;
            indicatorName = 'Balance of Trade';
            break;
          case 'government_debt_to_gdp':
            ModelToUse = GovernmentDebtToGDP;
            indicatorName = 'Government Debt to GDP';
            break;
          case 'government_debt_value':
            ModelToUse = GovernmentDebtValue;
            indicatorName = 'Government Debt Value';
            break;
          case 'government_budget_value':
            ModelToUse = GovernmentBudgetValue;
            indicatorName = 'Government Budget Value';
            break;
          case 'government_revenues':
            ModelToUse = GovernmentRevenues;
            indicatorName = 'Government Revenues';
            break;
          case 'fiscal_expenditure':
            ModelToUse = FiscalExpenditure;
            indicatorName = 'Fiscal Expenditure';
            break;
          case 'government_spending':
            ModelToUse = GovernmentSpending;
            indicatorName = 'Government Spending';
            break;
          default:
            errors.push({
              type,
              id,
              error: `Unknown indicator type: ${type}`,
            });
            continue;
        }

        let query: any = {};

        let idStr = id;
        if (Array.isArray(idStr)) {
          idStr = idStr[0];
        }

        if (idStr && typeof idStr === 'string' && mongoose.Types.ObjectId.isValid(idStr)) {
          query._id = new mongoose.Types.ObjectId(idStr);
        } else if (data.quarter && data.year) {
          query = { quarter: data.quarter, year: data.year };
        } else if (data.month && data.year) {
          query = { month: data.month, year: data.year };
        } else if (data.year) {
          query = { year: data.year };
        } else {
          errors.push({
            type,
            id,
            error: 'Missing required query parameters (id or year/month/quarter)',
          });
          continue;
        }

        const existing = await ModelToUse.findOne(query);

        if (existing) {
          const updateOps: any = { $set: data };

          if (data.current_value !== undefined) {
            updateOps.$set.previous_value = existing.current_value;
            updateOps.$set.current_value = data.current_value;
          }

          if (data.current_balance !== undefined) {
            updateOps.$set.previous_balance = existing.current_balance;
            updateOps.$set.current_balance = data.current_balance;
          }

          await ModelToUse.findOneAndUpdate(query, updateOps, {
            new: true,
            runValidators: true,
          });

          results.push({
            type,
            id: id || query.year,
            status: 'updated',
            indicatorName,
          });
        } else {
          const newRecord = await new ModelToUse(data).save();
          results.push({
            type,
            id: newRecord._id,
            status: 'created',
            indicatorName,
          });
        }

        await invalidateCache(indicatorName, id);
      } catch (error: any) {
        errors.push({
          type: indicator.type,
          id: indicator.id,
          error: error.message,
        });
      }
    }

    res.status(200).json({
      success: errors.length === 0,
      code: errors.length === 0 ? 200 : 207,
      message: `Bulk indicator update completed. ${results.length} processed, ${errors.length} failed.`,
      data: {
        results,
        errors: errors.length > 0 ? errors : undefined,
        summary: {
          total: indicatorsData.length,
          processed: results.length,
          failed: errors.length,
        },
      },
    });
  } catch (error: any) {
    console.error('Bulk update indicators error:', error);
    res.status(500).json({
      success: false,
      code: 500,
      message: 'Internal server error bulk updating indicators',
      errorId: `ECON-ERR-${Date.now()}`,
    });
  }
};


// Economic observations handlers.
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
    const documents = req.body.map((item: any) => ({
      ...item,
      country: item.country || DEFAULT_COUNTRY,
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
  const filter: Record<string, any> = { country };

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
  const match: Record<string, any> = { country };
  if (typeof req.query.sector === 'string' && req.query.sector.trim()) {
    match.sector = req.query.sector.trim();
  }

  const cacheKey = `${CACHE_PREFIX}:latest:${country}:${match.sector || 'all'}`;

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
