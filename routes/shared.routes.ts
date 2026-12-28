import { Router } from 'express';
import { getSharedData } from '../controllers/shared/shared.controller';

const router = Router();

router.get('/all', getSharedData);
router.get('/', getSharedData);

// Named preset aliases: /markets, /investments, /ghana, /africa,
// /global, /economy and /local.
router.get('/:preset', (req, res) => {
  req.query.preset = req.params.preset;
  void getSharedData(req, res);
});

export default router;
