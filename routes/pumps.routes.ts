import express from 'express';
import {
  getPumpsByCountry,
  getPumpsByRegion,
  getAllPumps,
  getPumpBrands,
  getPumpByBrandCode,
  createPump,
  updatePump,
  deletePump,
  getPumpPriceHistory,
  getAveragePetrolPriceByDate,
  getAverageDieselPriceByDate,
  getAveragePetrolPriceHistory,
  getAverageDieselPriceHistory,
} from '../controllers/pumps.controller';

const router = express.Router();

// Geography filters.
router.get('/country/:countryCode', getPumpsByCountry);
router.get('/region/:regionCode', getPumpsByRegion);

// Keep specific paths above the brand-code parameter route.
router.get('/brands', getPumpBrands);
router.get('/averages/petrol', getAveragePetrolPriceByDate);
router.get('/averages/diesel', getAverageDieselPriceByDate);
router.get('/averages/petrol/history', getAveragePetrolPriceHistory);
router.get('/averages/diesel/history', getAverageDieselPriceHistory);
router.get('/', getAllPumps);
router.post('/', createPump);
router.get('/:brand_code/history', getPumpPriceHistory);
router.get('/:brand_code', getPumpByBrandCode);
router.put('/:brand_code', updatePump);
router.delete('/:brand_code', deletePump);

export default router;
