import express from 'express';
import authRoutes from '../auth';
import usageRoutes from '../usage';
import cryptoRoutes from '../crypto.routes';
import indexRoutes from '../index.routes';
import forexRoutes from '../forex.routes';
import forexInterbankRoutes from '../forexInterbank.routes';
import commodityRoutes from '../commodity.routes';
import goldbodRoutes from '../goldbod.routes';
import economicRoutes from '../economic.routes';
import localRoutes from '../local.routes';
import treasuryRoutes from '../treasury.routes';
import bondsRoutes from '../bonds.routes';
import stockRoutes from '../stocks.routes';
import eventRoutes from '../event.routes';
import pumpRoutes from '../pumps.routes';
import mutualFundsRoutes from '../mutualFunds.routes';
import etfsRoutes from '../etfs.routes';
import sharedRoutes from '../shared.routes';

const router = express.Router();

router.get('/', (_req, res) => {
  res.json({
    name: '28 Markets API',
    version: '1',
    resources: [
      '/api/v1/crypto',
      '/api/v1/crypto/:symbol',
      '/api/v1/crypto/:symbol/history',
      '/api/v1/crypto/:symbol/overview',
      '/api/v1/indices',
      '/api/v1/indices/country/:countryCode',
      '/api/v1/indices/region/:regionCode',
      '/api/v1/forex/pairs',
      '/api/v1/forex/pairs/:code/prices/history',
      '/api/v1/forex/interbank-pairs',
      '/api/v1/commodities',
      '/api/v1/commodities/:code/prices/history',
      '/api/v1/gold/prices',
      '/api/v1/pumps',
      '/api/v1/pumps/brands',
      '/api/v1/pumps/averages/petrol?date=YYYY-MM-DD',
      '/api/v1/pumps/averages/diesel?date=YYYY-MM-DD',
      '/api/v1/economic-indicators',
      '/api/v1/economic-data',
      '/api/v1/economy',
      '/api/v1/treasury/bonds',
      '/api/v1/bonds',
      '/api/v1/bonds/country/:countryCode',
      '/api/v1/bonds/region/:regionCode',
      '/api/v1/mutual-funds',
      '/api/v1/mutual-funds/country/:countryCode',
      '/api/v1/mutual-funds/region/:regionCode',
      '/api/v1/etfs',
      '/api/v1/etfs/country/:countryCode',
      '/api/v1/etfs/region/:regionCode',
      '/api/v1/equities',
      '/api/v1/equities/country/:countryCode',
      '/api/v1/equities/region/:regionCode',
      '/api/v1/equities/companies/:company_id/profile',
      '/api/v1/equities/companies/:company_id/prices/history',
      '/api/v1/shared',
      '/api/v1/shared/all',
      '/api/v1/events',
      '/api/v1/events/type/:type',
      '/api/v1/events/state/:state',
    ],
  });
});

router.use('/auth', authRoutes);
router.use('/account/usage', usageRoutes);
router.use('/crypto', cryptoRoutes);
router.use('/indices', indexRoutes);
router.use('/forex/pairs', forexRoutes);
router.use('/forex/interbank-pairs', forexInterbankRoutes);
router.use('/commodities', commodityRoutes);
router.use('/gold/prices', goldbodRoutes);
router.use('/pumps', pumpRoutes);
router.use('/economic-indicators', economicRoutes);
router.use('/economic-data', localRoutes);
router.use('/economy', localRoutes);
router.use('/treasury/bonds', treasuryRoutes);
router.use('/bonds', bondsRoutes);
router.use('/mutual-funds', mutualFundsRoutes);
router.use('/etfs', etfsRoutes);
router.use('/equities', stockRoutes);
router.use('/events', eventRoutes);
router.use('/shared', sharedRoutes);

export default router;
