import { Router } from 'express';
import {
  createAppointment,
  getAppointmentById,
  getAppointments,
  getMyAgenda,
  updateAppointmentStatusByAdmin,
  updateAppointmentStatusByGroomer,
  updateGroomerNotes,
} from '../controllers/appointment.controller.js';
import { requireRole, verifyToken } from '../middlewares/auth.js';
import { cacheMiddleware } from '../middlewares/cache.js';
import { validateBody, validateIdParam } from '../middlewares/validate.js';
import {
  adminStatusSchema,
  createAppointmentSchema,
  groomerNotesSchema,
  groomerStatusSchema,
} from '../schemas/appointment.schema.js';

const router = Router();

router.use(verifyToken);

// --- Rutas del Perfil Peluquero (Groomer) ---
// Nota: '/my-agenda' debe ir antes de '/:id' para que Express no lo confunda con un ID
router.get(
  '/my-agenda',
  requireRole('Groomer'),
  cacheMiddleware('appointments:my-agenda', 60, { scopeBy: 'groomer' }),
  getMyAgenda
);
router.patch(
  '/:id/groomer-status',
  requireRole('Groomer'),
  validateIdParam(),
  validateBody(groomerStatusSchema),
  updateAppointmentStatusByGroomer
);
router.patch(
  '/:id/notes',
  requireRole('Groomer'),
  validateIdParam(),
  validateBody(groomerNotesSchema),
  updateGroomerNotes
);

// --- Rutas del Perfil Administrador (Admin) ---
router.get('/', requireRole('Admin'), cacheMiddleware('appointments:list', 60), getAppointments);
router.get('/:id', requireRole('Admin'), validateIdParam(), cacheMiddleware('appointments:detail', 60), getAppointmentById);
router.post('/', requireRole('Admin'), validateBody(createAppointmentSchema), createAppointment);
router.patch(
  '/:id/status',
  requireRole('Admin'),
  validateIdParam(),
  validateBody(adminStatusSchema),
  updateAppointmentStatusByAdmin
);

export default router;
