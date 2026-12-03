import { Router } from 'express';
import { getCashRegisterReport } from '../controllers/report.controller.js';
import { requireRole, verifyToken } from '../middlewares/auth.js';

const router = Router();

router.use(verifyToken, requireRole('Admin'));

router.get('/cash-register', getCashRegisterReport);

export default router;
