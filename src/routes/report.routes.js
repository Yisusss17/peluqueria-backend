import { Router } from 'express';
import { getCashRegisterReport } from '../controllers/report.controller.js';
import { requireRole, verifyToken } from '../middlewares/auth.js';
import { cacheMiddleware } from '../middlewares/cache.js';

const router = Router();

router.use(verifyToken, requireRole('Admin'));

router.get('/cash-register', cacheMiddleware('reports:cash-register', 60), getCashRegisterReport);

export default router;
