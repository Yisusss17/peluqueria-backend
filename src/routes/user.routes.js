import { Router } from 'express';
import {
  createUser,
  getGroomers,
  getUsers,
  updateUser,
  updateUserStatus,
} from '../controllers/user.controller.js';
import { requireRole, verifyToken } from '../middlewares/auth.js';
import { cacheMiddleware } from '../middlewares/cache.js';
import { validateBody, validateIdParam } from '../middlewares/validate.js';
import {
  createUserSchema,
  updateUserSchema,
  updateUserStatusSchema,
} from '../schemas/user.schema.js';

const router = Router();

router.use(verifyToken, requireRole('Admin'));

router.get('/', cacheMiddleware('users:list', 60), getUsers);
router.get('/groomers', cacheMiddleware('users:groomers', 60), getGroomers);
router.post('/', validateBody(createUserSchema), createUser);
router.put('/:id', validateIdParam(), validateBody(updateUserSchema), updateUser);
router.patch('/:id', validateIdParam(), validateBody(updateUserSchema), updateUser);
router.patch('/:id/status', validateIdParam(), validateBody(updateUserStatusSchema), updateUserStatus);

export default router;
