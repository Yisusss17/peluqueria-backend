import dotenv from 'dotenv';
import { createClient } from 'redis';

dotenv.config();

const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
let hasLoggedOfflineWarning = false;

export const redisClient = createClient({
  url: redisUrl,
  socket: {
    // Reintento progresivo hasta máximo 15s para no saturar la consola si Redis está caído
    reconnectStrategy: (retries) => Math.min(retries * 1000, 15000),
  },
});

redisClient.on('connect', () => {
  hasLoggedOfflineWarning = false;
  console.log(`[Redis] Conectado exitosamente a ${redisUrl}`);
});

redisClient.on('ready', () => {
  hasLoggedOfflineWarning = false;
  console.log('[Redis] Cliente listo para operar en caché.');
});

redisClient.on('error', (err) => {
  if (!hasLoggedOfflineWarning) {
    hasLoggedOfflineWarning = true;
    console.warn(
      `[Redis] Advertencia (Fail-Safe activo): no disponible (${err.message || 'sin conexión'}). La API continuará consultando directamente a PostgreSQL.`
    );
  }
});

// Inicia la conexión sin bloquear el arranque de Express si Redis está apagado
export const connectRedis = async () => {
  if (redisClient.isOpen) return;
  try {
    await redisClient.connect();
  } catch (error) {
    console.warn(
      `[Redis] No se pudo conectar al iniciar (${error.message}). Operando en modo degradado con PostgreSQL.`
    );
  }
};

export const isRedisReady = () => Boolean(redisClient.isReady);

// Lectura segura de caché (Fail-Safe: devuelve null si Redis falla)
export const getCache = async (key) => {
  if (!isRedisReady()) return null;
  try {
    const raw = await redisClient.get(key);
    return raw ? JSON.parse(raw) : null;
  } catch (error) {
    console.warn(`[Redis] Error leyendo clave "${key}": ${error.message}`);
    return null;
  }
};

// Escritura segura de caché con TTL en segundos (por defecto 60s)
export const setCache = async (key, data, ttlSeconds = 60) => {
  if (!isRedisReady()) return false;
  try {
    await redisClient.set(key, JSON.stringify(data), { EX: ttlSeconds });
    return true;
  } catch (error) {
    console.warn(`[Redis] Error guardando clave "${key}": ${error.message}`);
    return false;
  }
};

// Estrategia Write-Through: actualiza directamente la clave en Redis con el nuevo objeto
export const updateCacheKey = async (key, newData, ttl = 60) => {
  return setCache(key, newData, ttl);
};

// Invalidación no bloqueante usando SCAN + DEL (nunca KEYS) para borrar claves por patrón
export const invalidateCachePattern = async (pattern) => {
  if (!isRedisReady()) return 0;
  let deletedCount = 0;

  try {
    for await (const batch of redisClient.scanIterator({ MATCH: pattern, COUNT: 100 })) {
      const keys = Array.isArray(batch) ? batch : [batch];
      if (keys.length > 0) {
        deletedCount += await redisClient.del(keys);
      }
    }
    return deletedCount;
  } catch (error) {
    console.warn(`[Redis] Error invalidando patrón "${pattern}": ${error.message}`);
    return deletedCount;
  }
};

// Helper conveniente para invalidar múltiples patrones en paralelo
export const invalidatePatterns = async (...patterns) => {
  if (!isRedisReady()) return;
  await Promise.all(patterns.map((pattern) => invalidateCachePattern(pattern)));
};
