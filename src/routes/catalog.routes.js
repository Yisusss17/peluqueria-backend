import { Router } from 'express';
import {
  createBreed,
  createMedicalCondition,
  createRestriction,
  createServiceType,
  getBreeds,
  getMedicalConditions,
  getRoles,
  getServiceTypes,
  getSizes,
  upsertServicePrice,
} from '../controllers/catalog.controller.js';
import { requireRole, verifyToken } from '../middlewares/auth.js';
import { validateBody } from '../middlewares/validate.js';
import {
  serviceRestrictionSchema,
  serviceSizePriceSchema,
  serviceTypeSchema,
  simpleCatalogSchema,
} from '../schemas/catalog.schema.js';

const router = Router();

router.use(verifyToken);

// Catálogos generales de lectura
router.get('/sizes', getSizes);
router.get('/breeds', getBreeds);
router.get('/conditions', getMedicalConditions);

// Catálogos exclusivos del Administrador (roles, servicios con precios y escritura)
router.get('/roles', requireRole('Admin'), getRoles);
router.get('/service-types', requireRole('Admin'), getServiceTypes);

router.post('/breeds', requireRole('Admin'), validateBody(simpleCatalogSchema), createBreed);
router.post('/conditions', requireRole('Admin'), validateBody(simpleCatalogSchema), createMedicalCondition);
router.post('/service-types', requireRole('Admin'), validateBody(serviceTypeSchema), createServiceType);
router.put('/prices', requireRole('Admin'), validateBody(serviceSizePriceSchema), upsertServicePrice);
router.post('/restrictions', requireRole('Admin'), validateBody(serviceRestrictionSchema), createRestriction);

export default router;
