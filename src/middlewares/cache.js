import { getCache, isRedisReady, setCache } from '../config/redis.js';

// Construye una llave única y determinista según prefijo, usuario/peluquero JWT, params y query
export const buildCacheKey = (keyPrefix, req, options = {}) => {
  const parts = [keyPrefix];
  const scopeBy =
    options.scopeBy ??
    (keyPrefix === 'auth:me'
      ? 'user'
      : keyPrefix === 'appointments:my-agenda'
        ? 'groomer'
        : 'none');

  if (scopeBy === 'user' && req.user?.user_id) {
    parts.push(String(req.user.user_id));
  } else if (scopeBy === 'groomer' && req.user?.groomer_id) {
    parts.push('groomer', String(req.user.groomer_id));
  }

  const paramKeys = Object.keys(req.params || {}).sort();
  if (paramKeys.length > 0) {
    const serializedParams = paramKeys.map((k) => `${k}=${req.params[k]}`).join('&');
    parts.push(`p:${serializedParams}`);
  }

  const queryKeys = Object.keys(req.query || {})
    .filter((k) => req.query[k] !== undefined && req.query[k] !== '')
    .sort();
  if (queryKeys.length > 0) {
    const serializedQuery = queryKeys.map((k) => `${k}=${req.query[k]}`).join('&');
    parts.push(`q:${serializedQuery}`);
  }

  return parts.join(':');
};

// Middleware genérico de caché para peticiones GET con TTL configurable (por defecto 60s)
export const cacheMiddleware = (keyPrefix, ttlSeconds = 60, options = {}) => {
  return async (req, res, next) => {
    if (req.method !== 'GET') {
      return next();
    }

    // Fail-Safe: si Redis no está disponible, consulta directo a PostgreSQL sin romper
    if (!isRedisReady()) {
      res.setHeader('X-Cache', 'BYPASS');
      return next();
    }

    const cacheKey = buildCacheKey(keyPrefix, req, options);

    try {
      const cachedData = await getCache(cacheKey);
      if (cachedData !== null) {
        res.setHeader('X-Cache', 'HIT');
        return res.status(200).json(cachedData);
      }
    } catch (error) {
      console.warn(`[Cache] Fallo al leer "${cacheKey}", continuando con PostgreSQL:`, error.message);
      return next();
    }

    // Cache MISS: interceptamos res.json() para guardar la respuesta exitosa en Redis
    res.setHeader('X-Cache', 'MISS');
    const originalJson = res.json.bind(res);

    res.json = (body) => {
      if (res.statusCode >= 200 && res.statusCode < 300) {
        // Guardado en segundo plano; si Redis falla no afecta la respuesta HTTP
        setCache(cacheKey, body, ttlSeconds).catch((err) => {
          console.warn(`[Cache] No se pudo guardar "${cacheKey}":`, err.message);
        });
      }
      return originalJson(body);
    };

    return next();
  };
};
