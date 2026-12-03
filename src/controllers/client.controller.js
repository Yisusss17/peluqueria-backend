import { handleDbError, pool } from '../config/db.js';
import { invalidatePatterns } from '../config/redis.js';

// GET /api/clients — Lista clientes con búsqueda opcional (?search=) y cantidad de mascotas
export const getClients = async (req, res) => {
  try {
    const search = req.query.search?.trim();

    let query = `
      SELECT c.client_id, c.identification, c.first_name, c.last_name,
             c.phone, c.email, c.address,
             COUNT(p.pet_id)::int AS pets_count
      FROM clients c
      LEFT JOIN pets p ON p.owner_id = c.client_id
    `;
    const params = [];

    if (search) {
      params.push(`%${search}%`);
      query += `
        WHERE c.identification ILIKE $1
           OR c.first_name ILIKE $1
           OR c.last_name ILIKE $1
           OR c.phone ILIKE $1
      `;
    }

    query += `
      GROUP BY c.client_id
      ORDER BY c.client_id DESC
    `;

    const { rows } = await pool.query(query, params);
    return res.status(200).json(rows);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// GET /api/clients/:id — Obtiene un cliente y sus mascotas asociadas
export const getClientById = async (req, res) => {
  try {
    const { id } = req.params;

    const clientResult = await pool.query(
      'SELECT client_id, identification, first_name, last_name, phone, email, address FROM clients WHERE client_id = $1',
      [id]
    );

    if (clientResult.rows.length === 0) {
      return res.status(404).json({ message: 'Cliente no encontrado' });
    }

    const petsResult = await pool.query(
      `SELECT p.pet_id, p.name, p.species, p.birth_date, p.weight, p.observations,
              ps.size_id, ps.name AS size_name,
              b.breed_id, b.name AS breed_name
       FROM pets p
       JOIN pet_sizes ps ON p.size_id = ps.size_id
       LEFT JOIN breeds b ON p.breed_id = b.breed_id
       WHERE p.owner_id = $1
       ORDER BY p.name ASC`,
      [id]
    );

    return res.status(200).json({
      ...clientResult.rows[0],
      pets: petsResult.rows,
    });
  } catch (error) {
    return handleDbError(res, error);
  }
};

// POST /api/clients — Registra un nuevo cliente (dueño)
export const createClient = async (req, res) => {
  try {
    const { identification, first_name, last_name, phone, email, address } = req.body;

    const query = `
      INSERT INTO clients (identification, first_name, last_name, phone, email, address)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING client_id, identification, first_name, last_name, phone, email, address
    `;
    const { rows } = await pool.query(query, [
      identification,
      first_name,
      last_name,
      phone,
      email || null,
      address || null,
    ]);

    await invalidatePatterns('clients:*', 'pets:*', 'appointments:*', 'reports:*');

    return res.status(201).json(rows[0]);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// PUT /api/clients/:id — Actualiza los datos de un cliente existente
export const updateClient = async (req, res) => {
  try {
    const { id } = req.params;
    const { identification, first_name, last_name, phone, email, address } = req.body;

    const query = `
      UPDATE clients
      SET identification = $1,
          first_name = $2,
          last_name = $3,
          phone = $4,
          email = $5,
          address = $6
      WHERE client_id = $7
      RETURNING client_id, identification, first_name, last_name, phone, email, address
    `;
    const { rows } = await pool.query(query, [
      identification,
      first_name,
      last_name,
      phone,
      email || null,
      address || null,
      id,
    ]);

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Cliente no encontrado' });
    }

    await invalidatePatterns('clients:*', 'pets:*', 'appointments:*', 'reports:*');

    return res.status(200).json(rows[0]);
  } catch (error) {
    return handleDbError(res, error);
  }
};
