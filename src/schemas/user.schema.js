import { z } from 'zod';

// Esquema para registrar un nuevo usuario (Admin o Groomer)
export const createUserSchema = z.object({
  identification: z
    .string()
    .trim()
    .min(5, 'La cédula/identificación debe tener al menos 5 caracteres')
    .max(15, 'La identificación no puede exceder 15 caracteres'),
  first_name: z.string().trim().min(2, 'El nombre es obligatorio').max(100),
  last_name: z.string().trim().min(2, 'El apellido es obligatorio').max(100),
  email: z.string().trim().email('Formato de correo inválido').max(100),
  password: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres'),
  role_id: z.coerce.number().int().positive('El role_id debe ser un entero positivo'),
  // Campos requeridos únicamente si el rol asignado es Groomer (Peluquero)
  groomer_code: z.coerce.number().int().positive('El código de peluquero debe ser positivo').optional(),
  specialty: z.string().trim().max(100).optional().nullable(),
  shift: z.enum(['Morning', 'Afternoon', 'Full']).optional(),
  contact_phone: z.string().trim().max(20).optional().nullable(),
});

// Esquema para activar o desactivar un usuario
export const updateUserStatusSchema = z.object({
  status: z.enum(['Active', 'Inactive'], {
    error: 'El estado debe ser Active o Inactive',
  }),
});

// Esquema para actualizar datos de perfil de un usuario (PUT / PATCH)
export const updateUserSchema = z
  .object({
    identification: z.string().trim().min(5).max(15).optional(),
    first_name: z.string().trim().min(2).max(100).optional(),
    last_name: z.string().trim().min(2).max(100).optional(),
    email: z.string().trim().email('Formato de correo inválido').max(100).optional(),
    status: z.enum(['Active', 'Inactive']).optional(),
    specialty: z.string().trim().max(100).optional().nullable(),
    shift: z.enum(['Morning', 'Afternoon', 'Full']).optional(),
    contact_phone: z.string().trim().max(20).optional().nullable(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'Debes enviar al menos un campo para actualizar.',
  });
