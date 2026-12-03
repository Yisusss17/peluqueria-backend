import bcrypt from 'bcrypt';
import { handleDbError, pool } from '../config/db.js';
import { invalidatePatterns, updateCacheKey } from '../config/redis.js';

// Consulta el perfil en el mismo formato exacto que GET /api/auth/me para sincronizar Write-Through
const fetchUserProfileForCache = async (dbClient, userId) => {
  const { rows } = await dbClient.query(
    `SELECT u.user_id, u.identification, u.first_name, u.last_name, u.email, u.status,
            r.name AS role, g.groomer_id, g.groomer_code, g.specialty, g.shift
     FROM users u
     JOIN roles r ON u.role_id = r.role_id
     LEFT JOIN groomers g ON u.user_id = g.user_id
     WHERE u.user_id = $1`,
    [userId]
  );
  return rows[0] || null;
};

// GET /api/users — Lista todos los usuarios del sistema con su rol y perfil de peluquero (sin contraseñas)
export const getUsers = async (req, res) => {
  try {
    const query = `
      SELECT u.user_id, u.identification, u.first_name, u.last_name, u.email,
             u.status, u.created_at, u.updated_at,
             r.role_id, r.name AS role_name,
             g.groomer_id, g.groomer_code, g.specialty, g.shift, g.contact_phone
      FROM users u
      JOIN roles r ON u.role_id = r.role_id
      LEFT JOIN groomers g ON u.user_id = g.user_id
      ORDER BY u.user_id DESC
    `;
    const { rows } = await pool.query(query);
    return res.status(200).json(rows);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// GET /api/users/groomers — Lista únicamente los peluqueros activos para asignar citas
export const getGroomers = async (req, res) => {
  try {
    const query = `
      SELECT g.groomer_id, g.groomer_code, g.specialty, g.shift, g.contact_phone,
             u.user_id, u.first_name, u.last_name, u.email
      FROM groomers g
      JOIN users u ON g.user_id = u.user_id
      WHERE u.status = 'Active'
      ORDER BY u.first_name ASC, u.last_name ASC
    `;
    const { rows } = await pool.query(query);
    return res.status(200).json(rows);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// POST /api/users — Registra un nuevo usuario (y su fila en groomers si el rol es Groomer)
export const createUser = async (req, res) => {
  const client = await pool.connect();

  try {
    const {
      identification,
      first_name,
      last_name,
      email,
      password,
      role_id,
      groomer_code,
      specialty,
      shift,
      contact_phone,
    } = req.body;

    await client.query('BEGIN');

    // Verificar que el rol exista
    const roleResult = await client.query(
      'SELECT role_id, name FROM roles WHERE role_id = $1',
      [role_id]
    );
    if (roleResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'El rol especificado no existe' });
    }

    const roleName = roleResult.rows[0].name;

    if (roleName === 'Groomer' && (!groomer_code || !shift)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        message: 'Para registrar un peluquero (Groomer) debes enviar groomer_code y shift (Morning, Afternoon o Full).',
      });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const userInsert = `
      INSERT INTO users (
        identification, first_name, last_name, email, password, role_id, status, created_at, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, 'Active', NOW(), NOW())
      RETURNING user_id, identification, first_name, last_name, email, role_id, status, created_at
    `;
    const userResult = await client.query(userInsert, [
      identification,
      first_name,
      last_name,
      email,
      hashedPassword,
      role_id,
    ]);
    const newUser = userResult.rows[0];

    let groomer = null;
    if (roleName === 'Groomer') {
      const groomerInsert = `
        INSERT INTO groomers (groomer_code, user_id, specialty, shift, contact_phone)
        VALUES ($1, $2, $3, $4, $5)
        RETURNING groomer_id, groomer_code, specialty, shift, contact_phone
      `;
      const groomerResult = await client.query(groomerInsert, [
        groomer_code,
        newUser.user_id,
        specialty ?? null,
        shift,
        contact_phone ?? null,
      ]);
      groomer = groomerResult.rows[0];
    }

    await client.query('COMMIT');

    // Invalidamos las listas de usuarios y peluqueros cacheadas
    await invalidatePatterns('users:*');

    return res.status(201).json({
      ...newUser,
      role_name: roleName,
      groomer,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    return handleDbError(res, error);
  } finally {
    client.release();
  }
};

// PUT / PATCH /api/users/:id — Actualiza perfil de usuario y sincroniza caché (Write-Through en auth:me:<user_id>)
export const updateUser = async (req, res) => {
  const client = await pool.connect();

  try {
    const { id } = req.params;
    const {
      identification,
      first_name,
      last_name,
      email,
      status,
      specialty,
      shift,
      contact_phone,
    } = req.body;

    await client.query('BEGIN');

    const userFields = { identification, first_name, last_name, email, status };
    const setClauses = [];
    const params = [];

    for (const [column, value] of Object.entries(userFields)) {
      if (value !== undefined) {
        params.push(value);
        setClauses.push(`${column} = $${params.length}`);
      }
    }

    if (setClauses.length > 0) {
      params.push(id);
      const userUpdate = await client.query(
        `UPDATE users
         SET ${setClauses.join(', ')}, updated_at = NOW()
         WHERE user_id = $${params.length}
         RETURNING user_id`,
        params
      );

      if (userUpdate.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'Usuario no encontrado' });
      }
    } else {
      const exists = await client.query('SELECT user_id FROM users WHERE user_id = $1', [id]);
      if (exists.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'Usuario no encontrado' });
      }
    }

    // Si se enviaron campos operativos de peluquero, actualizar tabla groomers si aplica
    const groomerFields = { specialty, shift, contact_phone };
    const groomerClauses = [];
    const groomerParams = [];

    for (const [column, value] of Object.entries(groomerFields)) {
      if (value !== undefined) {
        groomerParams.push(value);
        groomerClauses.push(`${column} = $${groomerParams.length}`);
      }
    }

    if (groomerClauses.length > 0) {
      groomerParams.push(id);
      await client.query(
        `UPDATE groomers
         SET ${groomerClauses.join(', ')}
         WHERE user_id = $${groomerParams.length}`,
        groomerParams
      );
    }

    const updatedProfile = await fetchUserProfileForCache(client, id);
    await client.query('COMMIT');

    // Write-Through: actualiza inmediatamente auth:me:<user_id> e invalida listas y citas afectadas
    await Promise.all([
      updateCacheKey(`auth:me:${id}`, updatedProfile, 60),
      invalidatePatterns('users:*', 'appointments:*'),
    ]);

    return res.status(200).json(updatedProfile);
  } catch (error) {
    await client.query('ROLLBACK');
    return handleDbError(res, error);
  } finally {
    client.release();
  }
};

// PATCH /api/users/:id/status — Activa o desactiva la cuenta de un usuario y sincroniza caché
export const updateUserStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const query = `
      UPDATE users
      SET status = $1, updated_at = NOW()
      WHERE user_id = $2
      RETURNING user_id, first_name, last_name, email, status, updated_at
    `;
    const { rows } = await pool.query(query, [status, id]);

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Usuario no encontrado' });
    }

    const updatedProfile = await fetchUserProfileForCache(pool, id);
    await Promise.all([
      updateCacheKey(`auth:me:${id}`, updatedProfile, 60),
      invalidatePatterns('users:*'),
    ]);

    return res.status(200).json(rows[0]);
  } catch (error) {
    return handleDbError(res, error);
  }
};
