import { Router } from 'express';
import { createPet, getPetById, getPets, updatePet } from '../controllers/pet.controller.js';
import { requireRole, verifyToken } from '../middlewares/auth.js';
import { cacheMiddleware } from '../middlewares/cache.js';
import { validateBody, validateIdParam } from '../middlewares/validate.js';
import { petSchema } from '../schemas/pet.schema.js';

const router = Router();

router.use(verifyToken, requireRole('Admin'));

router.get('/', cacheMiddleware('pets:list', 60), getPets);
router.get('/:id', validateIdParam(), cacheMiddleware('pets:detail', 60), getPetById);
router.post('/', validateBody(petSchema), createPet);
router.put('/:id', validateIdParam(), validateBody(petSchema), updatePet);

export default router;
