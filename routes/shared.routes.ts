import { Router } from 'express';
import { getSharedData } from '../controllers/shared/shared.controller';

const router = Router();

// /all is an explicit alias for the default complete shared response.
router.get('/all', getSharedData);
router.get('/markets', getSharedData);
router.get('/investments', getSharedData);
router.get('/ghana', getSharedData);
router.get('/africa', getSharedData);
router.get('/global', getSharedData);
router.get('/economy', getSharedData);
router.get('/local', getSharedData);
router.get('/', getSharedData);

export default router;
