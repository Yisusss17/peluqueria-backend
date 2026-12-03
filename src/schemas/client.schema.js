import { z } from 'zod';

// Esquema para crear y actualizar clientes (dueños)
export const clientSchema = z.object({
  identification: z
    .string()
    .trim()
    .min(5, 'La cédula debe tener al menos 5 caracteres')
    .max(15, 'La cédula no puede exceder 15 caracteres'),
  first_name: z.string().trim().min(2, 'El nombre es obligatorio').max(100),
  last_name: z.string().trim().min(2, 'El apellido es obligatorio').max(100),
  phone: z.string().trim().min(7, 'El teléfono debe tener al menos 7 dígitos').max(20),
  email: z
    .string()
    .trim()
    .email('Formato de correo inválido')
    .max(100)
    .optional()
    .nullable()
    .or(z.literal('')),
  address: z.string().trim().max(255).optional().nullable().or(z.literal('')),
});
