import { Router } from 'express';
import {
  createUser,
  getGroomers,
  getUsers,
  updateUserStatus,
} from '../controllers/user.controller.js';
import { requireRole, verifyToken } from '../middlewares/auth.js';
import { validateBody, validateIdParam } from '../middlewares/validate.js';
import { createUserSchema, updateUserStatusSchema } from '../schemas/user.schema.js';

const router = Router();

router.use(verifyToken, requireRole('Admin'));

router.get('/', getUsers);
router.get('/groomers', getGroomers);
router.post('/', validateBody(createUserSchema), createUser);
router.patch('/:id/status', validateIdParam(), validateBody(updateUserStatusSchema), updateUserStatus);

export default router;
