import { z } from 'zod';

// Esquema reutilizable para catálogos simples (razas y condiciones médicas)
export const simpleCatalogSchema = z.object({
  name: z.string().trim().min(2, 'El nombre es obligatorio').max(100),
  description: z.string().trim().max(250).optional().nullable(),
});

// Esquema para crear o actualizar tipos de servicio
export const serviceTypeSchema = z.object({
  name: z.string().trim().min(2, 'El nombre del servicio es obligatorio').max(100),
  description: z.string().trim().max(250).optional().nullable(),
});

// Esquema para asignar el precio de un servicio según el tamaño de la mascota
export const serviceSizePriceSchema = z.object({
  service_type_id: z.coerce.number().int().positive('service_type_id inválido'),
  size_id: z.coerce.number().int().positive('size_id inválido'),
  price: z.coerce.number().positive('El precio debe ser mayor a 0'),
});

// Esquema para registrar restricciones médicas sobre un servicio
export const serviceRestrictionSchema = z.object({
  condition_id: z.coerce.number().int().positive('condition_id inválido'),
  service_type_id: z.coerce.number().int().positive('service_type_id inválido'),
  reason: z.string().trim().min(3, 'Debe indicar el motivo de la restricción').max(500),
});
