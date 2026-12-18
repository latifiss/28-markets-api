import type { Request, Response } from 'express';
import { resolveHistoryDateRange, filterHistoryByAvailableDays } from '../utils/historyDateRange';
import Goldbod, { PriceHistory } from '../models/golbod.model';
import { setCache, getCache, deleteCacheByPattern } from '../lib/cache';

export const getAllGoldbod = async (req: Request, res: Response): Promise<void> => {
  try {
    const cacheKey = 'goldbod:all';
    const cached = await getCache(cacheKey);
    if (cached) {
      res.status(200).json(cached);
      return;
    }
    const goldbod = await Goldbod.find();
    await setCache(cacheKey, goldbod);
    res.status(200).json(goldbod);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const getGoldbodByCode = async (req: Request, res: Response): Promise<void> => {
  try {
    const cacheKey = `goldbod:${req.params.code}`;
    const cached = await getCache(cacheKey);
    if (cached) {
      res.status(200).json(cached);
      return;
    }
    const goldbod = await Goldbod.findOne({ code: req.params.code });
    if (!goldbod) {
      res.status(404).json({ message: 'Goldbod not found' });
      return;
    }
    await setCache(cacheKey, goldbod);
    res.status(200).json(goldbod);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const createGoldbod = async (req: Request, res: Response): Promise<void> => {
  try {
    const existingGoldbod = await Goldbod.findOne({ code: 'goldbod' });
    if (existingGoldbod) {
      res.status(400).json({ message: 'Goldbod already exists' });
      return;
    }

    const goldbod = new Goldbod({
      code: 'goldbod',
      name: 'Goldbod',
      unit: 'pounds',
      currentPrice: req.body.currentPrice,
      percentage_change: 0,
      last_updated: new Date(),
    });

    await goldbod.save();
    
    await PriceHistory.create({
      goldbod_id: goldbod.code,
      history: [{
        date: new Date(),
        price: req.body.currentPrice,
      }],
    });

    await deleteCacheByPattern('goldbod:*');
    res.status(201).json(goldbod);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const updateGoldbod = async (req: Request, res: Response): Promise<void> => {
  try {
    const goldbod = await Goldbod.findOne({ code: 'goldbod' });
    if (!goldbod) {
      res.status(404).json({ message: 'Goldbod not found' });
      return;
    }

    const oldPrice = goldbod.currentPrice;
    const newPrice = req.body.currentPrice;
    const percentageChange = ((newPrice - oldPrice) / oldPrice) * 100;

    const updatedGoldbod = await Goldbod.findOneAndUpdate(
      { code: 'goldbod' },
      {
        $set: {
          currentPrice: newPrice,
          percentage_change: percentageChange,
          last_updated: new Date(),
        },
      },
      { new: true }
    );

    await PriceHistory.findOneAndUpdate(
      { goldbod_id: 'goldbod' },
      {
        $push: {
          history: {
            $each: [{ date: new Date(), price: newPrice }],
            $position: 0,
          },
        },
      },
      { upsert: true }
    );

    await deleteCacheByPattern('goldbod:*');
    res.status(200).json(updatedGoldbod);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const deleteGoldbod = async (req: Request, res: Response): Promise<void> => {
  try {
    const goldbod = await Goldbod.findOneAndDelete({ code: 'goldbod' });
    if (!goldbod) {
      res.status(404).json({ message: 'Goldbod not found' });
      return;
    }

    await PriceHistory.findOneAndDelete({ goldbod_id: 'goldbod' });
    await deleteCacheByPattern('goldbod:*');
    res.status(200).json({ message: 'Goldbod deleted successfully' });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const addPriceHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const { price, date } = req.body;
    
    if (!price) {
      res.status(400).json({ message: 'Price is required' });
      return;
    }

    const goldbod = await Goldbod.findOne({ code: 'goldbod' });
    if (!goldbod) {
      res.status(404).json({ message: 'Goldbod not found' });
      return;
    }

    const priceHistory = await PriceHistory.findOneAndUpdate(
      { goldbod_id: 'goldbod' },
      {
        $push: {
          history: {
            $each: [{ 
              date: date ? new Date(date) : new Date(), 
              price: Number(price) 
            }],
            $position: 0,
          },
        },
      },
      { upsert: true, new: true }
    );

    const MAX_HISTORY_ENTRIES = 1000;
    if (priceHistory.history.length > MAX_HISTORY_ENTRIES) {
      priceHistory.history = priceHistory.history.slice(0, MAX_HISTORY_ENTRIES);
      await priceHistory.save();
    }

    await deleteCacheByPattern('goldbod:price-history:*');
    res.status(201).json({ 
      message: 'Price history added successfully',
      data: {
        goldbod_id: 'goldbod',
        entry: {
          date: date ? new Date(date) : new Date(),
          price: Number(price),
        },
        total_entries: priceHistory.history.length,
      }
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const updatePriceHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const { entryId } = req.params;
    const { price, date } = req.body;

    const priceHistory = await PriceHistory.findOne({ goldbod_id: 'goldbod' });
    if (!priceHistory) {
      res.status(404).json({ message: 'Price history not found' });
      return;
    }

    const entryIndex = priceHistory.history.findIndex(
      (entry: any) => entry._id.toString() === entryId
    );

    if (entryIndex === -1) {
      res.status(404).json({ message: 'Price history entry not found' });
      return;
    }

    if (price) priceHistory.history[entryIndex].price = Number(price);
    if (date) priceHistory.history[entryIndex].date = new Date(date);

    await priceHistory.save();
    await deleteCacheByPattern('goldbod:price-history:*');

    res.status(200).json({
      message: 'Price history entry updated successfully',
      data: {
        goldbod_id: 'goldbod',
        entry: priceHistory.history[entryIndex],
      }
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const getPriceHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const resolved = resolveHistoryDateRange(req.query as Record<string, unknown>);
    if (resolved.error) { res.status(400).json({ success: false, code: 400, message: resolved.error }); return; }
    const limit = Math.min(100000, Math.max(1, Number(req.query.limit) || 100000));
    const cacheKey = `goldbod:price-history:${resolved.range}:${resolved.startDate?.toISOString() || 'all'}:${resolved.endDate.toISOString()}:${limit}`;
    const cached = await getCache(cacheKey);
    if (cached) { res.status(200).json(cached); return; }
    const pipeline: any[] = [{ $match: { goldbod_id: 'goldbod' } }, { $unwind: '$history' }];
    const dateMatch: any = { $lt: resolved.endExclusive };
    if (resolved.startDate && resolved.range !== '1w') dateMatch.$gte = resolved.startDate;
    pipeline.push({ $match: { 'history.date': dateMatch } }, { $sort: { 'history.date': 1 } }, { $limit: limit });
    const docs = await PriceHistory.aggregate(pipeline);
    const rawHistory = docs.map((doc: any) => doc.history);
    const history = resolved.range === '1w'
      ? filterHistoryByAvailableDays(rawHistory, (point: any) => point.date, 5, resolved.endExclusive)
      : rawHistory;
    if (!history.length) { res.status(404).json({ success: false, code: 404, message: 'Price history not found' }); return; }
    const result = {
      goldbod_id: 'goldbod', total_entries: history.length, history,
      range: resolved.range, start_date: resolved.startDate?.toISOString().slice(0,10) ?? new Date(history[0].date).toISOString().slice(0,10),
      end_date: resolved.endDate.toISOString().slice(0,10),
    };
    await setCache(cacheKey, result, 300);
    res.status(200).json(result);
  } catch (error: any) { res.status(500).json({ error: error.message }); }
};

export const getLatestPriceHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const cacheKey = 'goldbod:price-history:latest';
    const cached = await getCache(cacheKey);
    if (cached) {
      res.status(200).json(cached);
      return;
    }

    const priceHistory = await PriceHistory.findOne(
      { goldbod_id: 'goldbod' },
      { 'history': { $slice: 30 } }
    ).sort({ updatedAt: -1 });

    if (!priceHistory) {
      res.status(404).json({ message: 'Price history not found' });
      return;
    }

    await setCache(cacheKey, priceHistory, 300);
    res.status(200).json(priceHistory);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const deletePriceHistoryEntry = async (req: Request, res: Response): Promise<void> => {
  try {
    const { entryId } = req.params;

    const priceHistory = await PriceHistory.findOneAndUpdate(
      { goldbod_id: 'goldbod' },
      { $pull: { history: { _id: entryId } } },
      { new: true }
    );

    if (!priceHistory) {
      res.status(404).json({ message: 'Price history or entry not found' });
      return;
    }

    await deleteCacheByPattern('goldbod:price-history:*');
    res.status(200).json({ 
      message: 'Price history entry deleted successfully',
      total_entries: priceHistory.history.length
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};

export const clearPriceHistory = async (req: Request, res: Response): Promise<void> => {
  try {
    const priceHistory = await PriceHistory.findOneAndUpdate(
      { goldbod_id: 'goldbod' },
      { $set: { history: [] } },
      { new: true }
    );

    if (!priceHistory) {
      res.status(404).json({ message: 'Price history not found' });
      return;
    }

    await deleteCacheByPattern('goldbod:price-history:*');
    res.status(200).json({ 
      message: 'Price history cleared successfully',
      goldbod_id: 'goldbod'
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
};