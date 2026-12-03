import { Router } from 'express';
import { createPet, getPetById, getPets, updatePet } from '../controllers/pet.controller.js';
import { requireRole, verifyToken } from '../middlewares/auth.js';
import { validateBody, validateIdParam } from '../middlewares/validate.js';
import { petSchema } from '../schemas/pet.schema.js';

const router = Router();

router.use(verifyToken, requireRole('Admin'));

router.get('/', getPets);
router.get('/:id', validateIdParam(), getPetById);
router.post('/', validateBody(petSchema), createPet);
router.put('/:id', validateIdParam(), validateBody(petSchema), updatePet);

export default router;
