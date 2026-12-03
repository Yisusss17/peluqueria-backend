import { z } from 'zod';

// Esquema para registrar y editar mascotas (pacientes)
export const petSchema = z.object({
  owner_id: z.coerce.number().int().positive('Debes indicar el dueño válido (owner_id)'),
  size_id: z.coerce.number().int().positive('Debes indicar el tamaño válido (size_id)'),
  breed_id: z.coerce.number().int().positive().optional().nullable(),
  name: z.string().trim().min(1, 'El nombre de la mascota es obligatorio').max(100),
  species: z.enum(['Canine', 'Feline'], {
    error: 'La especie debe ser Canine o Feline',
  }),
  birth_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha debe tener formato YYYY-MM-DD')
    .optional()
    .nullable()
    .or(z.literal('')),
  weight: z.coerce
    .number()
    .positive('El peso debe ser mayor a 0')
    .max(999.99, 'El peso excede el límite permitido')
    .optional()
    .nullable(),
  observations: z.string().trim().max(1000).optional().nullable(),
  // Lista opcional de IDs de condiciones médicas asociadas (tabla pet_conditions)
  condition_ids: z.array(z.coerce.number().int().positive()).optional(),
});
