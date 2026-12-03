import { Router } from 'express';
import {
  createBreed,
  createMedicalCondition,
  createRestriction,
  createServiceType,
  getAllCatalogs,
  getBreeds,
  getMedicalConditions,
  getRoles,
  getServicePrices,
  getServiceTypes,
  getSizes,
  upsertServicePrice,
} from '../controllers/catalog.controller.js';
import { requireRole, verifyToken } from '../middlewares/auth.js';
import { cacheMiddleware } from '../middlewares/cache.js';
import { validateBody } from '../middlewares/validate.js';
import {
  serviceRestrictionSchema,
  serviceSizePriceSchema,
  serviceTypeSchema,
  simpleCatalogSchema,
} from '../schemas/catalog.schema.js';

const router = Router();

router.use(verifyToken);

// Catálogos generales de lectura (TTL 60s)
router.get('/sizes', cacheMiddleware('catalog:sizes', 60), getSizes);
router.get('/breeds', cacheMiddleware('catalog:breeds', 60), getBreeds);
router.get('/conditions', cacheMiddleware('catalog:conditions', 60), getMedicalConditions);

// Catálogos exclusivos del Administrador (maestro completo, roles, servicios y precios)
router.get('/', requireRole('Admin'), cacheMiddleware('catalog:all', 60), getAllCatalogs);
router.get('/roles', requireRole('Admin'), cacheMiddleware('catalog:roles', 60), getRoles);
router.get('/service-types', requireRole('Admin'), cacheMiddleware('catalog:service-types', 60), getServiceTypes);
router.get('/prices', requireRole('Admin'), cacheMiddleware('catalog:prices', 60), getServicePrices);

router.post('/breeds', requireRole('Admin'), validateBody(simpleCatalogSchema), createBreed);
router.post('/conditions', requireRole('Admin'), validateBody(simpleCatalogSchema), createMedicalCondition);
router.post('/service-types', requireRole('Admin'), validateBody(serviceTypeSchema), createServiceType);
router.put('/prices', requireRole('Admin'), validateBody(serviceSizePriceSchema), upsertServicePrice);
router.post('/restrictions', requireRole('Admin'), validateBody(serviceRestrictionSchema), createRestriction);

export default router;
