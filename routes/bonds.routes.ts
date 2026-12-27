import express from 'express';
import {
  createBond, upsertBondSnapshot, bulkUpsertBondSnapshots,
  getBonds, getBondByCode, updateBond, deleteBond,
  getBondYieldHistory, addBondYieldHistory,
  getBondCountries, getBondTerms, getBondMaturityBuckets, getBondYieldCurve,
} from '../controllers/bonds.controller';

import { getBondByCountry, getBondByRegion } from '../controllers/bonds.controller';
const router = express.Router();

// Geography routes must be registered before /:code.
router.get('/country/:countryCode', getBondByCountry);
router.get('/region/:regionCode', getBondByRegion);

// Static routes must be registered before /:code.
router.get('/countries', getBondCountries);
router.get('/terms', getBondTerms);
router.get('/maturity-buckets', getBondMaturityBuckets);
router.get('/yield-curve', getBondYieldCurve);
router.post('/bulk', bulkUpsertBondSnapshots);
router.post('/upsert', upsertBondSnapshot);

router.get('/', getBonds);
router.post('/', createBond);
router.get('/:code/history', getBondYieldHistory);
router.post('/:code/history', addBondYieldHistory);
router.get('/:code', getBondByCode);
router.put('/:code', updateBond);
router.delete('/:code', deleteBond);


// Descriptive aliases for commonly queried bond analytics.
router.get('/yield/curve', getBondYieldCurve);
router.get('/maturities/buckets', getBondMaturityBuckets);


export default router;
