import cors from 'cors';
import dotenv from 'dotenv';
import express from 'express';
import { pool } from './config/db.js';
import { connectRedis, isRedisReady } from './config/redis.js';
import appointmentRoutes from './routes/appointment.routes.js';
import authRoutes from './routes/auth.routes.js';
import catalogRoutes from './routes/catalog.routes.js';
import clientRoutes from './routes/client.routes.js';
import petRoutes from './routes/pet.routes.js';
import reportRoutes from './routes/report.routes.js';
import userRoutes from './routes/user.routes.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

// Middlewares globales
app.use(cors());
app.use(express.json());

// Captura errores de JSON mal formado en el body de la petición
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    return res.status(400).json({ message: 'El cuerpo de la petición no es un JSON válido.' });
  }
  return next(err);
});

// Ruta de verificación rápida (comprueba que el servidor, PostgreSQL y Redis respondan)
app.get('/api/health', async (req, res) => {
  try {
    const result = await pool.query('SELECT NOW() AS server_time');
    return res.status(200).json({
      status: 'ok',
      message: 'API de Peluquería Canina/Felina funcionando correctamente',
      dbTime: result.rows[0].server_time,
      redis: isRedisReady() ? 'connected' : 'disconnected (fail-safe)',
    });
  } catch (error) {
    console.error('Error conectando con PostgreSQL:', error.message);
    return res.status(500).json({
      status: 'error',
      message: 'El servidor está activo pero falló la conexión con PostgreSQL.',
      redis: isRedisReady() ? 'connected' : 'disconnected (fail-safe)',
    });
  }
});

// Registro de módulos (rutas)
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/clients', clientRoutes);
app.use('/api/pets', petRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/catalogs', catalogRoutes);
app.use('/api/appointments', appointmentRoutes);
app.use('/api/reports', reportRoutes);

// Respuesta para rutas inexistentes (404)
app.use((req, res) => {
  return res.status(404).json({ message: `Ruta no encontrada: ${req.method} ${req.originalUrl}` });
});

connectRedis();

app.listen(PORT, () => {
  console.log(`Servidor backend escuchando en http://localhost:${PORT}`);
});
