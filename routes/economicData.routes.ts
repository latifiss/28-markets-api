import { Router } from 'express';
import {
  getEconomicCatalog,
  createEconomicObservation,
  bulkCreateEconomicObservations,
  listEconomicObservations,
  getLatestEconomicObservations,
  getEconomicObservation,
  updateEconomicObservation,
  deleteEconomicObservation,
} from '../controllers/economicData.controller';

const router = Router();

// Catalog
router.get('/catalog', getEconomicCatalog);

// Canonical observation resource routes.
router.post('/observations/bulk', bulkCreateEconomicObservations);
router.post('/observations', createEconomicObservation);
router.get('/observations/latest', getLatestEconomicObservations);
router.get('/observations', listEconomicObservations);
router.get('/observations/:id', getEconomicObservation);
router.patch('/observations/:id', updateEconomicObservation);
router.delete('/observations/:id', deleteEconomicObservation);

// Backwards-compatible aliases for the original /economy/records routes.
router.post('/records/bulk', bulkCreateEconomicObservations);
router.post('/records', createEconomicObservation);
router.get('/records/latest', getLatestEconomicObservations);
router.get('/records', listEconomicObservations);
router.get('/records/:id', getEconomicObservation);
router.patch('/records/:id', updateEconomicObservation);
router.delete('/records/:id', deleteEconomicObservation);

export default router;
