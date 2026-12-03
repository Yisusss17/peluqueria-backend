import { handleDbError, pool } from '../config/db.js';
import { invalidatePatterns } from '../config/redis.js';

// Helper interno reutilizado para construir tipos de servicio con precios y restricciones
const fetchServiceTypesWithMatrix = async () => {
  const [typesResult, pricesResult, restrictionsResult] = await Promise.all([
    pool.query('SELECT service_type_id, name, description FROM service_types ORDER BY service_type_id ASC'),
    pool.query(`
      SELECT ssp.price_id, ssp.service_type_id, ssp.size_id, ps.name AS size_name, ssp.price
      FROM service_size_prices ssp
      JOIN pet_sizes ps ON ssp.size_id = ps.size_id
      ORDER BY ssp.size_id ASC
    `),
    pool.query(`
      SELECT sr.restriction_id, sr.service_type_id, sr.condition_id,
             mc.name AS condition_name, sr.reason
      FROM service_restrictions sr
      JOIN medical_conditions mc ON sr.condition_id = mc.condition_id
      ORDER BY mc.name ASC
    `),
  ]);

  return typesResult.rows.map((st) => ({
    ...st,
    prices: pricesResult.rows.filter((p) => p.service_type_id === st.service_type_id),
    restrictions: restrictionsResult.rows.filter(
      (r) => r.service_type_id === st.service_type_id
    ),
  }));
};

// Helper local para insertar ítems simples de catálogo (razas, condiciones o tipos de servicio)
const insertSimpleCatalog = async (tableName, req, res) => {
  try {
    const { name, description } = req.body;
    const query = `
      INSERT INTO ${tableName} (name, description)
      VALUES ($1, $2)
      RETURNING *
    `;
    const { rows } = await pool.query(query, [name, description ?? null]);
    await invalidatePatterns('catalog:*');
    return res.status(201).json(rows[0]);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// GET /api/catalogs — Devuelve todos los catálogos maestros y matriz de precios en una sola llamada
export const getAllCatalogs = async (req, res) => {
  try {
    const [roles, sizes, breeds, conditions, service_types] = await Promise.all([
      pool.query('SELECT role_id, name, description FROM roles ORDER BY role_id ASC'),
      pool.query('SELECT size_id, name, description FROM pet_sizes ORDER BY size_id ASC'),
      pool.query('SELECT breed_id, name, description FROM breeds ORDER BY name ASC'),
      pool.query('SELECT condition_id, name, description FROM medical_conditions ORDER BY name ASC'),
      fetchServiceTypesWithMatrix(),
    ]);

    return res.status(200).json({
      roles: roles.rows,
      sizes: sizes.rows,
      breeds: breeds.rows,
      conditions: conditions.rows,
      service_types,
    });
  } catch (error) {
    return handleDbError(res, error);
  }
};

// GET /api/catalog/roles — Lista los roles disponibles (Admin, Groomer)
export const getRoles = async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT role_id, name, description FROM roles ORDER BY role_id ASC'
    );
    return res.status(200).json(rows);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// GET /api/catalog/sizes — Lista los tamaños de mascota (Pequeño, Mediano, Grande, etc.)
export const getSizes = async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT size_id, name, description FROM pet_sizes ORDER BY size_id ASC'
    );
    return res.status(200).json(rows);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// GET /api/catalog/breeds — Lista las razas registradas
export const getBreeds = async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT breed_id, name, description FROM breeds ORDER BY name ASC'
    );
    return res.status(200).json(rows);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// POST /api/catalog/breeds — Registra una nueva raza
export const createBreed = (req, res) => insertSimpleCatalog('breeds', req, res);

// GET /api/catalog/conditions — Lista las condiciones médicas / alergias
export const getMedicalConditions = async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT condition_id, name, description FROM medical_conditions ORDER BY name ASC'
    );
    return res.status(200).json(rows);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// POST /api/catalog/conditions — Registra una nueva condición médica
export const createMedicalCondition = (req, res) =>
  insertSimpleCatalog('medical_conditions', req, res);

// GET /api/catalog/service-types — Lista tipos de servicio con sus precios por tamaño y restricciones médicas
export const getServiceTypes = async (req, res) => {
  try {
    const serviceTypes = await fetchServiceTypesWithMatrix();
    return res.status(200).json(serviceTypes);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// GET /api/catalog/prices — Lista la matriz de precios por servicio y tamaño
export const getServicePrices = async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT ssp.price_id, ssp.service_type_id, st.name AS service_name,
             ssp.size_id, ps.name AS size_name, ssp.price
      FROM service_size_prices ssp
      JOIN service_types st ON ssp.service_type_id = st.service_type_id
      JOIN pet_sizes ps ON ssp.size_id = ps.size_id
      ORDER BY st.service_type_id ASC, ps.size_id ASC
    `);
    return res.status(200).json(rows);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// POST /api/catalog/service-types — Crea un nuevo tipo de servicio (ej: Baño Medicado)
export const createServiceType = (req, res) =>
  insertSimpleCatalog('service_types', req, res);

// PUT /api/catalog/prices — Crea o actualiza el precio de un servicio para un tamaño específico
export const upsertServicePrice = async (req, res) => {
  try {
    const { service_type_id, size_id, price } = req.body;

    const existing = await pool.query(
      'SELECT price_id FROM service_size_prices WHERE service_type_id = $1 AND size_id = $2',
      [service_type_id, size_id]
    );

    if (existing.rows.length > 0) {
      const { rows } = await pool.query(
        'UPDATE service_size_prices SET price = $1 WHERE price_id = $2 RETURNING *',
        [price, existing.rows[0].price_id]
      );
      await invalidatePatterns('catalog:*');
      return res.status(200).json(rows[0]);
    }

    const { rows } = await pool.query(
      'INSERT INTO service_size_prices (service_type_id, size_id, price) VALUES ($1, $2, $3) RETURNING *',
      [service_type_id, size_id, price]
    );
    await invalidatePatterns('catalog:*');
    return res.status(201).json(rows[0]);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// POST /api/catalog/restrictions — Asocia una restricción médica a un tipo de servicio
export const createRestriction = async (req, res) => {
  try {
    const { condition_id, service_type_id, reason } = req.body;

    const existing = await pool.query(
      'SELECT restriction_id FROM service_restrictions WHERE condition_id = $1 AND service_type_id = $2',
      [condition_id, service_type_id]
    );

    if (existing.rows.length > 0) {
      const { rows } = await pool.query(
        'UPDATE service_restrictions SET reason = $1 WHERE restriction_id = $2 RETURNING *',
        [reason, existing.rows[0].restriction_id]
      );
      await invalidatePatterns('catalog:*');
      return res.status(200).json(rows[0]);
    }

    const { rows } = await pool.query(
      'INSERT INTO service_restrictions (condition_id, service_type_id, reason) VALUES ($1, $2, $3) RETURNING *',
      [condition_id, service_type_id, reason]
    );
    await invalidatePatterns('catalog:*');
    return res.status(201).json(rows[0]);
  } catch (error) {
    return handleDbError(res, error);
  }
};
