import { z } from 'zod';

// Esquema para validar el inicio de sesión
export const loginSchema = z.object({
  email: z.string().trim().email('Formato de correo inválido').max(100),
  password: z.string().min(4, 'La contraseña debe tener al menos 4 caracteres'),
});
