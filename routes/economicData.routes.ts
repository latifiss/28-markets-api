import { Router } from 'express';
import {
  getEconomicCatalog, createEconomicObservation, bulkCreateEconomicObservations,
  listEconomicObservations, getLatestEconomicObservations, getEconomicObservation,
  updateEconomicObservation, deleteEconomicObservation,
} from '../controllers/economicData.controller';

const router = Router();
router.get('/catalog', getEconomicCatalog);
router.post('/records/bulk', bulkCreateEconomicObservations);
router.post('/records', createEconomicObservation);
router.get('/records/latest', getLatestEconomicObservations);
router.get('/records', listEconomicObservations);
router.get('/records/:id', getEconomicObservation);
router.patch('/records/:id', updateEconomicObservation);
router.delete('/records/:id', deleteEconomicObservation);
export default router;
