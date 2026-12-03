import bcrypt from 'bcrypt';
import dotenv from 'dotenv';
import { pool } from './config/db.js';

dotenv.config();

// Inserta un registro si no existe por su columna 'name' y devuelve su fila
const ensureByName = async (client, table, name, description) => {
  const existing = await client.query(`SELECT * FROM ${table} WHERE name = $1`, [name]);
  if (existing.rows.length > 0) {
    return existing.rows[0];
  }
  const inserted = await client.query(
    `INSERT INTO ${table} (name, description) VALUES ($1, $2) RETURNING *`,
    [name, description]
  );
  return inserted.rows[0];
};

const runSeed = async () => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 1. Roles base
    const adminRole = await ensureByName(
      client,
      'roles',
      'Admin',
      'Administrador del local con acceso total'
    );
    const groomerRole = await ensureByName(
      client,
      'roles',
      'Groomer',
      'Peluquero operativo enfocado en su agenda diaria'
    );

    // 2. Usuario Administrador de prueba (admin@peluqueria.com / admin123)
    const adminCheck = await client.query(
      'SELECT user_id FROM users WHERE email = $1',
      ['admin@peluqueria.com']
    );
    if (adminCheck.rows.length === 0) {
      const adminHash = await bcrypt.hash('admin123', 10);
      await client.query(
        `INSERT INTO users (identification, first_name, last_name, email, password, role_id, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'Active', NOW(), NOW())`,
        ['V-10000001', 'Carlos', 'Administrador', 'admin@peluqueria.com', adminHash, adminRole.role_id]
      );
    }

    // 3. Usuario Peluquero de prueba (peluquero@peluqueria.com / groomer123)
    const groomerCheck = await client.query(
      'SELECT user_id FROM users WHERE email = $1',
      ['peluquero@peluqueria.com']
    );
    if (groomerCheck.rows.length === 0) {
      const groomerHash = await bcrypt.hash('groomer123', 10);
      const userRes = await client.query(
        `INSERT INTO users (identification, first_name, last_name, email, password, role_id, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'Active', NOW(), NOW())
         RETURNING user_id`,
        ['V-20000002', 'Laura', 'Peluquera', 'peluquero@peluqueria.com', groomerHash, groomerRole.role_id]
      );
      await client.query(
        `INSERT INTO groomers (groomer_code, user_id, specialty, shift, contact_phone)
         VALUES ($1, $2, $3, 'Full', $4)`,
        [101, userRes.rows[0].user_id, 'Corte estético y baño medicado', '04141234567']
      );
    }

    // 4. Tamaños de mascota
    const small = await ensureByName(client, 'pet_sizes', 'Pequeño', 'Mascotas menores a 10 kg');
    const medium = await ensureByName(client, 'pet_sizes', 'Mediano', 'Mascotas entre 10 kg y 25 kg');
    const large = await ensureByName(client, 'pet_sizes', 'Grande', 'Mascotas mayores a 25 kg');

    // 5. Razas iniciales
    await ensureByName(client, 'breeds', 'Poodle', 'Raza de pelo rizado');
    await ensureByName(client, 'breeds', 'Golden Retriever', 'Perro mediano/grande de pelo largo');
    await ensureByName(client, 'breeds', 'Mestizo', 'Cruza o sin raza definida');
    await ensureByName(client, 'breeds', 'Persa', 'Gato de pelo largo');

    // 6. Condiciones médicas de ejemplo
    const fleaAllergy = await ensureByName(
      client,
      'medical_conditions',
      'Alergia al champú antipulgas',
      'Presenta irritación cutánea con químicos antipulgas convencionales'
    );
    await ensureByName(
      client,
      'medical_conditions',
      'Ansiedad con secadora',
      'Requiere secado suave o a baja temperatura'
    );

    // 7. Tipos de servicio y precios por tamaño
    const bath = await ensureByName(client, 'service_types', 'Baño Básico', 'Baño con champú neutro, secado y cepillado');
    const haircut = await ensureByName(client, 'service_types', 'Corte de Pelo', 'Corte higiénico y estético según raza');
    const fleaBath = await ensureByName(client, 'service_types', 'Baño Antipulgas', 'Tratamiento tópico contra pulgas y garrapatas');

    const pricePairs = [
      [bath.service_type_id, small.size_id, 15.0],
      [bath.service_type_id, medium.size_id, 22.0],
      [bath.service_type_id, large.size_id, 30.0],
      [haircut.service_type_id, small.size_id, 18.0],
      [haircut.service_type_id, medium.size_id, 25.0],
      [haircut.service_type_id, large.size_id, 35.0],
      [fleaBath.service_type_id, small.size_id, 20.0],
      [fleaBath.service_type_id, medium.size_id, 28.0],
      [fleaBath.service_type_id, large.size_id, 38.0],
    ];

    for (const [serviceTypeId, sizeId, price] of pricePairs) {
      const checkPrice = await client.query(
        'SELECT price_id FROM service_size_prices WHERE service_type_id = $1 AND size_id = $2',
        [serviceTypeId, sizeId]
      );
      if (checkPrice.rows.length === 0) {
        await client.query(
          'INSERT INTO service_size_prices (service_type_id, size_id, price) VALUES ($1, $2, $3)',
          [serviceTypeId, sizeId, price]
        );
      }
    }

    // 8. Restricción médica de ejemplo (Alergia al champú antipulgas <-> Baño Antipulgas)
    const checkRestriction = await client.query(
      'SELECT restriction_id FROM service_restrictions WHERE condition_id = $1 AND service_type_id = $2',
      [fleaAllergy.condition_id, fleaBath.service_type_id]
    );
    if (checkRestriction.rows.length === 0) {
      await client.query(
        'INSERT INTO service_restrictions (condition_id, service_type_id, reason) VALUES ($1, $2, $3)',
        [
          fleaAllergy.condition_id,
          fleaBath.service_type_id,
          'El champú antipulgas puede provocar dermatitis o reacción alérgica grave en la mascota.',
        ]
      );
    }

    await client.query('COMMIT');
    console.log('Seed completado con éxito.');
    console.log('Admin de prueba:     admin@peluqueria.com / admin123');
    console.log('Peluquero de prueba: peluquero@peluqueria.com / groomer123');
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error ejecutando seed:', error.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
};

runSeed();
