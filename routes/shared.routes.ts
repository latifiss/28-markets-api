import { Router } from 'express';
import { getSharedData } from '../controllers/shared/shared.controller';

const router = Router();

// /all is an explicit alias for the default complete shared response.
router.get('/all', getSharedData);
router.get('/', getSharedData);

export default router;
