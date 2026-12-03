import { z } from 'zod';

// Esquema para crear una nueva cita (tabla services + service_details)
export const createAppointmentSchema = z.object({
  pet_id: z.coerce.number().int().positive('Debes seleccionar una mascota válida'),
  groomer_id: z.coerce.number().int().positive('Debes asignar un peluquero válido'),
  datetime: z
    .string()
    .trim()
    .refine((val) => !Number.isNaN(Date.parse(val)), {
      message: 'Fecha y hora inválidas (ej: 2026-12-05T10:30:00)',
    }),
  service_type_ids: z
    .array(z.coerce.number().int().positive())
    .min(1, 'Debes seleccionar al menos un tipo de servicio'),
  observations: z.string().trim().max(1000).optional().nullable(),
});

// Esquema para que el Administrador actualice cualquier estado de la cita (incluye Paid y Cancelled)
export const adminStatusSchema = z.object({
  status: z.enum(['Pending', 'In Progress', 'Completed', 'Paid', 'Cancelled'], {
    error: 'Estado inválido. Valores permitidos: Pending, In Progress, Completed, Paid, Cancelled',
  }),
});

// Esquema para que el Peluquero avance el flujo de trabajo diario
export const groomerStatusSchema = z.object({
  status: z.enum(['In Progress', 'Completed'], {
    error: 'El peluquero solo puede cambiar el estado a In Progress o Completed',
  }),
});

// Esquema para la bitácora / notas del peluquero al atender la mascota
export const groomerNotesSchema = z.object({
  observations: z
    .string()
    .trim()
    .min(1, 'La nota de bitácora no puede estar vacía')
    .max(1000, 'La nota no puede superar los 1000 caracteres'),
});
