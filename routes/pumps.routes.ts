import express from 'express';
import {
  getAllPumps,
  getPumpBrands,
  getPumpByBrandCode,
  createPump,
  updatePump,
  deletePump,
  getPumpPriceHistory,
  getAveragePetrolPriceByDate,
  getAverageDieselPriceByDate,
} from '../controllers/pumps.controller';

const router = express.Router();

// Keep specific paths above the brand-code parameter route.
router.get('/brands', getPumpBrands);
router.get('/averages/petrol', getAveragePetrolPriceByDate);
router.get('/averages/diesel', getAverageDieselPriceByDate);
router.get('/', getAllPumps);
router.post('/', createPump);
router.get('/:brand_code/history', getPumpPriceHistory);
router.get('/:brand_code', getPumpByBrandCode);
router.put('/:brand_code', updatePump);
router.delete('/:brand_code', deletePump);

export default router;
