import { Router } from 'express';
import { getProfile, login } from '../controllers/auth.controller.js';
import { verifyToken } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';
import { loginSchema } from '../schemas/auth.schema.js';

const router = Router();

router.post('/login', validateBody(loginSchema), login);
router.get('/me', verifyToken, getProfile);

export default router;
