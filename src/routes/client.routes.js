import { Router } from 'express';
import {
  createClient,
  getClientById,
  getClients,
  updateClient,
} from '../controllers/client.controller.js';
import { requireRole, verifyToken } from '../middlewares/auth.js';
import { validateBody, validateIdParam } from '../middlewares/validate.js';
import { clientSchema } from '../schemas/client.schema.js';

const router = Router();

router.use(verifyToken, requireRole('Admin'));

router.get('/', getClients);
router.get('/:id', validateIdParam(), getClientById);
router.post('/', validateBody(clientSchema), createClient);
router.put('/:id', validateIdParam(), validateBody(clientSchema), updateClient);

export default router;
