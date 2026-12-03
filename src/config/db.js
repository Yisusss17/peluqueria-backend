import pg from 'pg';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Fuerza a leer exactamente backend/.env y sobrescribir cualquier variable vieja
dotenv.config({ path: path.resolve(__dirname, '../../.env'), override: true });
console.log('URL leída por Node:', process.env.DATABASE_URL);

const { Pool } = pg;

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
});

// Helper centralizado para traducir errores comunes de PostgreSQL a respuestas HTTP claras
export const handleDbError = (res, error) => {
  if (error.code === '23505') {
    return res.status(409).json({
      message: 'Ya existe un registro con ese valor único (cédula, correo o código repetido).',
    });
  }
  if (error.code === '23503') {
    return res.status(400).json({
      message: 'Referencia inválida: uno de los registros relacionados no existe en la base de datos.',
    });
  }
  if (error.code === '23502') {
    return res.status(400).json({
      message: 'Falta un campo obligatorio requerido por la base de datos.',
    });
  }
  if (error.code === '22P02') {
    return res.status(400).json({
      message: 'Formato de dato o valor de lista (enum) inválido.',
    });
  }

  console.error('Error en base de datos:', error);
  return res.status(500).json({ message: 'Error interno del servidor' });
};