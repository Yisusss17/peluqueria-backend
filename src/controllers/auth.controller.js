import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { handleDbError, pool } from '../config/db.js';

// POST /api/auth/login — Inicia sesión, valida contraseña con Bcrypt y emite un JWT
export const login = async (req, res) => {
  try {
    const { email, password } = req.body;

    // Buscar usuario, nombre de su rol y su groomer_id (si es peluquero)
    const query = `
      SELECT u.user_id, u.first_name, u.last_name, u.email, u.password, u.status,
             r.name AS role_name, g.groomer_id
      FROM users u
      JOIN roles r ON u.role_id = r.role_id
      LEFT JOIN groomers g ON u.user_id = g.user_id
      WHERE u.email = $1
    `;
    const { rows } = await pool.query(query, [email]);
    const user = rows[0];

    if (!user || user.status !== 'Active') {
      return res.status(401).json({ message: 'Credenciales inválidas' });
    }

    const validPassword = await bcrypt.compare(password, user.password);
    if (!validPassword) {
      return res.status(401).json({ message: 'Credenciales inválidas' });
    }

    const token = jwt.sign(
      { user_id: user.user_id, role: user.role_name, groomer_id: user.groomer_id },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );

    return res.status(200).json({
      userId: user.user_id,
      firstName: user.first_name,
      lastName: user.last_name,
      email: user.email,
      role: user.role_name,
      groomerId: user.groomer_id,
      token,
    });
  } catch (error) {
    return handleDbError(res, error);
  }
};

// GET /api/auth/me — Devuelve el perfil del usuario autenticado usando su Token
export const getProfile = async (req, res) => {
  try {
    const query = `
      SELECT u.user_id, u.identification, u.first_name, u.last_name, u.email, u.status,
             r.name AS role, g.groomer_id, g.groomer_code, g.specialty, g.shift
      FROM users u
      JOIN roles r ON u.role_id = r.role_id
      LEFT JOIN groomers g ON u.user_id = g.user_id
      WHERE u.user_id = $1
    `;
    const { rows } = await pool.query(query, [req.user.user_id]);

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Usuario no encontrado' });
    }

    return res.status(200).json(rows[0]);
  } catch (error) {
    return handleDbError(res, error);
  }
};
