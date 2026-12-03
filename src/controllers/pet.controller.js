import { handleDbError, pool } from '../config/db.js';
import { invalidatePatterns } from '../config/redis.js';

// Helper local para sincronizar las condiciones médicas de una mascota (tabla pet_conditions)
const syncPetConditions = async (client, petId, conditionIds) => {
  await client.query('DELETE FROM pet_conditions WHERE pet_id = $1', [petId]);

  const uniqueIds = [...new Set(conditionIds)];
  for (const conditionId of uniqueIds) {
    await client.query(
      'INSERT INTO pet_conditions (pet_id, medical_condition_id) VALUES ($1, $2)',
      [petId, conditionId]
    );
  }
};

// GET /api/pets — Lista mascotas con dueño, tamaño, raza y condiciones médicas (filtros: ?owner_id= o ?search=)
export const getPets = async (req, res) => {
  try {
    const { owner_id, search } = req.query;
    const conditions = [];
    const params = [];

    if (owner_id !== undefined) {
      const parsedOwnerId = Number(owner_id);
      if (!Number.isInteger(parsedOwnerId) || parsedOwnerId <= 0) {
        return res.status(400).json({ message: 'El filtro owner_id debe ser un entero positivo.' });
      }
      params.push(parsedOwnerId);
      conditions.push(`p.owner_id = $${params.length}`);
    }

    if (search?.trim()) {
      params.push(`%${search.trim()}%`);
      conditions.push(
        `(p.name ILIKE $${params.length} OR c.first_name ILIKE $${params.length} OR c.last_name ILIKE $${params.length} OR c.identification ILIKE $${params.length})`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const query = `
      SELECT p.pet_id, p.owner_id, p.size_id, p.breed_id,
             p.name, p.species, p.birth_date, p.weight, p.observations,
             c.identification AS owner_identification,
             c.first_name AS owner_first_name,
             c.last_name AS owner_last_name,
             c.phone AS owner_phone,
             ps.name AS size_name,
             b.name AS breed_name,
             COALESCE(
               JSON_AGG(
                 JSON_BUILD_OBJECT('condition_id', mc.condition_id, 'name', mc.name)
               ) FILTER (WHERE mc.condition_id IS NOT NULL),
               '[]'
             ) AS medical_conditions
      FROM pets p
      JOIN clients c ON p.owner_id = c.client_id
      JOIN pet_sizes ps ON p.size_id = ps.size_id
      LEFT JOIN breeds b ON p.breed_id = b.breed_id
      LEFT JOIN pet_conditions pc ON p.pet_id = pc.pet_id
      LEFT JOIN medical_conditions mc ON pc.medical_condition_id = mc.condition_id
      ${whereClause}
      GROUP BY p.pet_id, c.client_id, ps.size_id, b.breed_id
      ORDER BY p.pet_id DESC
    `;

    const { rows } = await pool.query(query, params);
    return res.status(200).json(rows);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// GET /api/pets/:id — Obtiene el perfil completo de una mascota
export const getPetById = async (req, res) => {
  try {
    const { id } = req.params;

    const query = `
      SELECT p.pet_id, p.owner_id, p.size_id, p.breed_id,
             p.name, p.species, p.birth_date, p.weight, p.observations,
             c.identification AS owner_identification,
             c.first_name AS owner_first_name,
             c.last_name AS owner_last_name,
             c.phone AS owner_phone,
             ps.name AS size_name,
             b.name AS breed_name,
             COALESCE(
               JSON_AGG(
                 JSON_BUILD_OBJECT(
                   'condition_id', mc.condition_id,
                   'name', mc.name,
                   'description', mc.description
                 )
               ) FILTER (WHERE mc.condition_id IS NOT NULL),
               '[]'
             ) AS medical_conditions
      FROM pets p
      JOIN clients c ON p.owner_id = c.client_id
      JOIN pet_sizes ps ON p.size_id = ps.size_id
      LEFT JOIN breeds b ON p.breed_id = b.breed_id
      LEFT JOIN pet_conditions pc ON p.pet_id = pc.pet_id
      LEFT JOIN medical_conditions mc ON pc.medical_condition_id = mc.condition_id
      WHERE p.pet_id = $1
      GROUP BY p.pet_id, c.client_id, ps.size_id, b.breed_id
    `;

    const { rows } = await pool.query(query, [id]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Mascota no encontrada' });
    }

    return res.status(200).json(rows[0]);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// POST /api/pets — Registra una nueva mascota y sus condiciones médicas (si se envían)
export const createPet = async (req, res) => {
  const client = await pool.connect();

  try {
    const {
      owner_id,
      size_id,
      breed_id,
      name,
      species,
      birth_date,
      weight,
      observations,
      condition_ids,
    } = req.body;

    await client.query('BEGIN');

    const insertQuery = `
      INSERT INTO pets (owner_id, size_id, breed_id, name, species, birth_date, weight, observations)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *
    `;
    const { rows } = await client.query(insertQuery, [
      owner_id,
      size_id,
      breed_id ?? null,
      name,
      species,
      birth_date || null,
      weight ?? null,
      observations ?? null,
    ]);

    const newPet = rows[0];

    if (condition_ids && condition_ids.length > 0) {
      await syncPetConditions(client, newPet.pet_id, condition_ids);
    }

    await client.query('COMMIT');
    await invalidatePatterns('pets:*', 'clients:*', 'appointments:*', 'reports:*');
    return res.status(201).json({
      ...newPet,
      condition_ids: condition_ids ? [...new Set(condition_ids)] : [],
    });
  } catch (error) {
    await client.query('ROLLBACK');
    return handleDbError(res, error);
  } finally {
    client.release();
  }
};

// PUT /api/pets/:id — Actualiza los datos de una mascota y opcionalmente sus condiciones médicas
export const updatePet = async (req, res) => {
  const client = await pool.connect();

  try {
    const { id } = req.params;
    const {
      owner_id,
      size_id,
      breed_id,
      name,
      species,
      birth_date,
      weight,
      observations,
      condition_ids,
    } = req.body;

    await client.query('BEGIN');

    const updateQuery = `
      UPDATE pets
      SET owner_id = $1,
          size_id = $2,
          breed_id = $3,
          name = $4,
          species = $5,
          birth_date = $6,
          weight = $7,
          observations = $8
      WHERE pet_id = $9
      RETURNING *
    `;
    const { rows } = await client.query(updateQuery, [
      owner_id,
      size_id,
      breed_id ?? null,
      name,
      species,
      birth_date || null,
      weight ?? null,
      observations ?? null,
      id,
    ]);

    if (rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Mascota no encontrada' });
    }

    if (condition_ids !== undefined) {
      await syncPetConditions(client, id, condition_ids);
    }

    await client.query('COMMIT');
    await invalidatePatterns('pets:*', 'clients:*', 'appointments:*', 'reports:*');
    return res.status(200).json(rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    return handleDbError(res, error);
  } finally {
    client.release();
  }
};
