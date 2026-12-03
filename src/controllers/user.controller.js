import bcrypt from 'bcrypt';
import { handleDbError, pool } from '../config/db.js';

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

// PATCH /api/users/:id/status — Activa o desactiva la cuenta de un usuario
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

    return res.status(200).json(rows[0]);
  } catch (error) {
    return handleDbError(res, error);
  }
};
