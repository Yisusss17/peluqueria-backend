import { handleDbError, pool } from '../config/db.js';
import { invalidatePatterns } from '../config/redis.js';

const VALID_STATUSES = ['Pending', 'In Progress', 'Completed', 'Paid', 'Cancelled'];
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

// Flujo estricto de estados permitidos para el peluquero
const GROOMER_TRANSITIONS = {
  Pending: 'In Progress',
  'In Progress': 'Completed',
};

// GET /api/appointments — Agenda Global (Admin) con filtros opcionales ?date=YYYY-MM-DD, ?status=, ?groomer_id=
export const getAppointments = async (req, res) => {
  try {
    const { date, status, groomer_id } = req.query;
    const conditions = [];
    const params = [];

    if (date !== undefined) {
      if (!DATE_REGEX.test(date)) {
        return res.status(400).json({ message: 'El filtro date debe tener formato YYYY-MM-DD.' });
      }
      params.push(date);
      conditions.push(`DATE(s.datetime) = $${params.length}::date`);
    }

    if (status !== undefined) {
      if (!VALID_STATUSES.includes(status)) {
        return res.status(400).json({
          message: `Estado inválido. Valores válidos: ${VALID_STATUSES.join(', ')}`,
        });
      }
      params.push(status);
      conditions.push(`s.status = $${params.length}`);
    }

    if (groomer_id !== undefined) {
      const parsedGroomerId = Number(groomer_id);
      if (!Number.isInteger(parsedGroomerId) || parsedGroomerId <= 0) {
        return res.status(400).json({ message: 'El filtro groomer_id debe ser un entero positivo.' });
      }
      params.push(parsedGroomerId);
      conditions.push(`s.groomer_id = $${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const query = `
      SELECT s.service_id, s.datetime, s.status, s.observations, s.total,
             p.pet_id, p.name AS pet_name, p.species, p.weight, p.observations AS pet_observations,
             ps.name AS size_name, b.name AS breed_name,
             c.client_id, c.identification AS client_identification,
             c.first_name AS client_first_name, c.last_name AS client_last_name, c.phone AS client_phone,
             g.groomer_id, g.groomer_code,
             gu.first_name AS groomer_first_name, gu.last_name AS groomer_last_name,
             COALESCE(
               (SELECT JSON_AGG(
                  JSON_BUILD_OBJECT(
                    'service_detail_id', sd.service_detail_id,
                    'service_type_id', st.service_type_id,
                    'name', st.name,
                    'charged_price', sd.charged_price
                  ) ORDER BY sd.service_detail_id
                )
                FROM service_details sd
                JOIN service_types st ON sd.service_type_id = st.service_type_id
                WHERE sd.service_id = s.service_id),
               '[]'
             ) AS details
      FROM services s
      JOIN pets p ON s.pet_id = p.pet_id
      JOIN clients c ON p.owner_id = c.client_id
      JOIN pet_sizes ps ON p.size_id = ps.size_id
      LEFT JOIN breeds b ON p.breed_id = b.breed_id
      JOIN groomers g ON s.groomer_id = g.groomer_id
      JOIN users gu ON g.user_id = gu.user_id
      ${whereClause}
      ORDER BY s.datetime ASC
    `;

    const { rows } = await pool.query(query, params);
    return res.status(200).json(rows);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// GET /api/appointments/:id — Detalle completo de una cita (Admin)
export const getAppointmentById = async (req, res) => {
  try {
    const { id } = req.params;

    const query = `
      SELECT s.service_id, s.datetime, s.status, s.observations, s.total,
             p.pet_id, p.name AS pet_name, p.species, p.weight, p.observations AS pet_observations,
             ps.size_id, ps.name AS size_name, b.name AS breed_name,
             c.client_id, c.identification AS client_identification,
             c.first_name AS client_first_name, c.last_name AS client_last_name, c.phone AS client_phone,
             g.groomer_id, g.groomer_code,
             gu.first_name AS groomer_first_name, gu.last_name AS groomer_last_name,
             COALESCE(
               (SELECT JSON_AGG(
                  JSON_BUILD_OBJECT(
                    'service_detail_id', sd.service_detail_id,
                    'service_type_id', st.service_type_id,
                    'name', st.name,
                    'charged_price', sd.charged_price
                  ) ORDER BY sd.service_detail_id
                )
                FROM service_details sd
                JOIN service_types st ON sd.service_type_id = st.service_type_id
                WHERE sd.service_id = s.service_id),
               '[]'
             ) AS details,
             COALESCE(
               (SELECT JSON_AGG(
                  JSON_BUILD_OBJECT(
                    'condition_id', mc.condition_id,
                    'name', mc.name,
                    'description', mc.description
                  ) ORDER BY mc.name
                )
                FROM pet_conditions pc
                JOIN medical_conditions mc ON pc.medical_condition_id = mc.condition_id
                WHERE pc.pet_id = p.pet_id),
               '[]'
             ) AS medical_conditions
      FROM services s
      JOIN pets p ON s.pet_id = p.pet_id
      JOIN clients c ON p.owner_id = c.client_id
      JOIN pet_sizes ps ON p.size_id = ps.size_id
      LEFT JOIN breeds b ON p.breed_id = b.breed_id
      JOIN groomers g ON s.groomer_id = g.groomer_id
      JOIN users gu ON g.user_id = gu.user_id
      WHERE s.service_id = $1
    `;

    const { rows } = await pool.query(query, [id]);
    if (rows.length === 0) {
      return res.status(404).json({ message: 'Cita no encontrada' });
    }

    await invalidatePatterns(
      `appointments:my-agenda:groomer:${rows[0].groomer_id}*`,
      'appointments:list*',
      `appointments:detail:p:id=${id}*`,
      'reports:*'
    );

    return res.status(200).json(rows[0]);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// POST /api/appointments — Crea una cita con transacción SQL, valida restricciones médicas y calcula el precio por tamaño
export const createAppointment = async (req, res) => {
  const client = await pool.connect();

  try {
    const { pet_id, groomer_id, datetime, service_type_ids, observations } = req.body;
    const uniqueServiceTypeIds = [...new Set(service_type_ids)];

    await client.query('BEGIN');

    // 1. Verificar que la mascota exista y obtener su tamaño (size_id)
    const petResult = await client.query(
      `SELECT p.pet_id, p.name, p.size_id, ps.name AS size_name
       FROM pets p
       JOIN pet_sizes ps ON p.size_id = ps.size_id
       WHERE p.pet_id = $1`,
      [pet_id]
    );
    if (petResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'La mascota seleccionada no existe' });
    }
    const pet = petResult.rows[0];

    // 2. Verificar que el peluquero exista y esté activo
    const groomerResult = await client.query(
      `SELECT g.groomer_id, u.status
       FROM groomers g
       JOIN users u ON g.user_id = u.user_id
       WHERE g.groomer_id = $1`,
      [groomer_id]
    );
    if (groomerResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'El peluquero seleccionado no existe' });
    }
    if (groomerResult.rows[0].status !== 'Active') {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'El peluquero seleccionado está inactivo' });
    }

    // 3. Evitar choque de horario exacto para el mismo peluquero
    const conflictResult = await client.query(
      `SELECT service_id
       FROM services
       WHERE groomer_id = $1 AND datetime = $2::timestamp AND status <> 'Cancelled'`,
      [groomer_id, datetime]
    );
    if (conflictResult.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        message: 'El peluquero ya tiene otra cita programada exactamente en esa fecha y hora.',
      });
    }

    // 4. Validar restricciones médicas (pet_conditions vs service_restrictions)
    const restrictionsResult = await client.query(
      `SELECT mc.name AS condition_name, st.name AS service_name, sr.reason
       FROM pet_conditions pc
       JOIN service_restrictions sr ON pc.medical_condition_id = sr.condition_id
       JOIN medical_conditions mc ON pc.medical_condition_id = mc.condition_id
       JOIN service_types st ON sr.service_type_id = st.service_type_id
       WHERE pc.pet_id = $1 AND sr.service_type_id = ANY($2::int[])`,
      [pet_id, uniqueServiceTypeIds]
    );
    if (restrictionsResult.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        message: `La mascota "${pet.name}" tiene restricciones médicas para uno o más servicios seleccionados.`,
        restrictions: restrictionsResult.rows,
      });
    }

    // 5. Consultar precios oficiales en la BD según el tamaño de la mascota (service_size_prices)
    const pricesResult = await client.query(
      `SELECT st.service_type_id, st.name, ssp.price
       FROM service_types st
       LEFT JOIN service_size_prices ssp
         ON st.service_type_id = ssp.service_type_id AND ssp.size_id = $1
       WHERE st.service_type_id = ANY($2::int[])`,
      [pet.size_id, uniqueServiceTypeIds]
    );

    if (pricesResult.rows.length !== uniqueServiceTypeIds.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Uno o más tipos de servicio seleccionados no existen.' });
    }

    const missingPrices = pricesResult.rows.filter((row) => row.price === null);
    if (missingPrices.length > 0) {
      await client.query('ROLLBACK');
      const names = missingPrices.map((m) => m.name).join(', ');
      return res.status(400).json({
        message: `Falta configurar el precio para tamaño "${pet.size_name}" en los servicios: ${names}.`,
      });
    }

    const total = Number(
      pricesResult.rows.reduce((sum, item) => sum + Number(item.price), 0).toFixed(2)
    );

    // 6. Insertar cabecera de la cita en services
    const serviceInsert = await client.query(
      `INSERT INTO services (groomer_id, pet_id, datetime, status, observations, total)
       VALUES ($1, $2, $3::timestamp, 'Pending', $4, $5)
       RETURNING *`,
      [groomer_id, pet_id, datetime, observations ?? null, total]
    );
    const createdService = serviceInsert.rows[0];

    // 7. Insertar cada servicio contratado en service_details con su precio congelado
    const details = [];
    for (const item of pricesResult.rows) {
      const detailResult = await client.query(
        `INSERT INTO service_details (service_id, service_type_id, charged_price)
         VALUES ($1, $2, $3)
         RETURNING service_detail_id, service_type_id, charged_price`,
        [createdService.service_id, item.service_type_id, item.price]
      );
      details.push({
        ...detailResult.rows[0],
        name: item.name,
      });
    }

    await client.query('COMMIT');

    await invalidatePatterns(
      `appointments:my-agenda:groomer:${groomer_id}*`,
      'appointments:list*',
      'reports:*'
    );

    return res.status(201).json({
      ...createdService,
      details,
    });
  } catch (error) {
    await client.query('ROLLBACK');
    return handleDbError(res, error);
  } finally {
    client.release();
  }
};

// PATCH /api/appointments/:id/status — Cambia el estado de la cita (Admin: incluye Paid y Cancelled)
export const updateAppointmentStatusByAdmin = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const { rows } = await pool.query(
      `UPDATE services
       SET status = $1
       WHERE service_id = $2
       RETURNING service_id, groomer_id, pet_id, datetime, status, observations, total`,
      [status, id]
    );

    if (rows.length === 0) {
      return res.status(404).json({ message: 'Cita no encontrada' });
    }

    await invalidatePatterns(
      `appointments:my-agenda:groomer:${rows[0].groomer_id}*`,
      'appointments:list*',
      `appointments:detail:p:id=${id}*`,
      'reports:*'
    );

    return res.status(200).json(rows[0]);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// GET /api/appointments/my-agenda — "Mi Agenda" del Peluquero (citas de hoy ordenadas por hora, SIN precios)
export const getMyAgenda = async (req, res) => {
  try {
    if (!req.user.groomer_id) {
      return res.status(403).json({
        message: 'Tu cuenta no tiene un perfil de peluquero (groomer_id) vinculado.',
      });
    }

    const { date } = req.query;
    if (date !== undefined && !DATE_REGEX.test(date)) {
      return res.status(400).json({ message: 'El parámetro date debe tener formato YYYY-MM-DD.' });
    }

    const query = `
      SELECT s.service_id, s.datetime, s.status,
             s.observations AS appointment_observations,
             p.pet_id, p.name AS pet_name, p.species, p.weight,
             p.observations AS pet_observations,
             ps.name AS size_name,
             b.name AS breed_name,
             c.first_name AS owner_first_name,
             c.last_name AS owner_last_name,
             c.phone AS owner_phone,
             COALESCE(
               (SELECT JSON_AGG(
                  JSON_BUILD_OBJECT(
                    'service_type_id', st.service_type_id,
                    'name', st.name,
                    'description', st.description
                  ) ORDER BY sd.service_detail_id
                )
                FROM service_details sd
                JOIN service_types st ON sd.service_type_id = st.service_type_id
                WHERE sd.service_id = s.service_id),
               '[]'
             ) AS services_to_perform,
             COALESCE(
               (SELECT JSON_AGG(
                  JSON_BUILD_OBJECT(
                    'condition_id', mc.condition_id,
                    'name', mc.name,
                    'description', mc.description
                  ) ORDER BY mc.name
                )
                FROM pet_conditions pc
                JOIN medical_conditions mc ON pc.medical_condition_id = mc.condition_id
                WHERE pc.pet_id = p.pet_id),
               '[]'
             ) AS medical_conditions
      FROM services s
      JOIN pets p ON s.pet_id = p.pet_id
      JOIN clients c ON p.owner_id = c.client_id
      JOIN pet_sizes ps ON p.size_id = ps.size_id
      LEFT JOIN breeds b ON p.breed_id = b.breed_id
      WHERE s.groomer_id = $1
        AND DATE(s.datetime) = COALESCE($2::date, CURRENT_DATE)
      ORDER BY s.datetime ASC
    `;

    const { rows } = await pool.query(query, [req.user.groomer_id, date ?? null]);
    return res.status(200).json(rows);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// PATCH /api/appointments/:id/groomer-status — Flujo del Peluquero: Pending -> In Progress -> Completed
export const updateAppointmentStatusByGroomer = async (req, res) => {
  try {
    if (!req.user.groomer_id) {
      return res.status(403).json({
        message: 'Tu cuenta no tiene un perfil de peluquero (groomer_id) vinculado.',
      });
    }

    const { id } = req.params;
    const { status: nextStatus } = req.body;

    const existing = await pool.query(
      'SELECT service_id, status FROM services WHERE service_id = $1 AND groomer_id = $2',
      [id, req.user.groomer_id]
    );

    if (existing.rows.length === 0) {
      return res.status(404).json({
        message: 'Cita no encontrada o no pertenece a tu agenda asignada.',
      });
    }

    const currentStatus = existing.rows[0].status;
    if (GROOMER_TRANSITIONS[currentStatus] !== nextStatus) {
      return res.status(400).json({
        message: `Transición no permitida: no se puede pasar de "${currentStatus}" a "${nextStatus}". Flujo válido: Pending -> In Progress -> Completed.`,
      });
    }

    const { rows } = await pool.query(
      `UPDATE services
       SET status = $1
       WHERE service_id = $2
       RETURNING service_id, datetime, status, observations`,
      [nextStatus, id]
    );

    // Invalida agenda del peluquero, agenda global, detalle y reportes de caja
    await invalidatePatterns(
      `appointments:my-agenda:groomer:${req.user.groomer_id}*`,
      'appointments:list*',
      `appointments:detail:p:id=${id}*`,
      'reports:*'
    );

    return res.status(200).json(rows[0]);
  } catch (error) {
    return handleDbError(res, error);
  }
};

// PATCH /api/appointments/:id/notes — Bitácora / Notas internas del peluquero sobre la cita
export const updateGroomerNotes = async (req, res) => {
  try {
    if (!req.user.groomer_id) {
      return res.status(403).json({
        message: 'Tu cuenta no tiene un perfil de peluquero (groomer_id) vinculado.',
      });
    }

    const { id } = req.params;
    const { observations } = req.body;

    const existing = await pool.query(
      'SELECT service_id, status FROM services WHERE service_id = $1 AND groomer_id = $2',
      [id, req.user.groomer_id]
    );

    if (existing.rows.length === 0) {
      return res.status(404).json({
        message: 'Cita no encontrada o no pertenece a tu agenda asignada.',
      });
    }

    if (existing.rows[0].status === 'Cancelled') {
      return res.status(400).json({
        message: 'No se pueden agregar notas a una cita cancelada.',
      });
    }

    const { rows } = await pool.query(
      `UPDATE services
       SET observations = $1
       WHERE service_id = $2
       RETURNING service_id, datetime, status, observations`,
      [observations, id]
    );

    await invalidatePatterns(
      `appointments:my-agenda:groomer:${req.user.groomer_id}*`,
      'appointments:list*',
      `appointments:detail:p:id=${id}*`,
      'reports:*'
    );

    return res.status(200).json(rows[0]);
  } catch (error) {
    return handleDbError(res, error);
  }
};
