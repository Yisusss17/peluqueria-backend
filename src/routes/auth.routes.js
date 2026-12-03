import { Router } from 'express';
import { getProfile, login } from '../controllers/auth.controller.js';
import { verifyToken } from '../middlewares/auth.js';
import { cacheMiddleware } from '../middlewares/cache.js';
import { validateBody } from '../middlewares/validate.js';
import { loginSchema } from '../schemas/auth.schema.js';

const router = Router();

router.post('/login', validateBody(loginSchema), login);
router.get('/me', verifyToken, cacheMiddleware('auth:me', 60, { scopeBy: 'user' }), getProfile);

export default router;
