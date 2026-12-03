import { handleDbError, pool } from '../config/db.js';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_REGEX = /^\d{4}-\d{2}$/;

// GET /api/reports/cash-register — Cierre de caja y reporte de servicios (?date=YYYY-MM-DD o ?month=YYYY-MM)
export const getCashRegisterReport = async (req, res) => {
  try {
    const { date, month } = req.query;

    if (date && month) {
      return res.status(400).json({
        message: 'Envía solo un parámetro de periodo a la vez: date (YYYY-MM-DD) o month (YYYY-MM).',
      });
    }

    let filterSql;
    const params = [];
    let periodLabel;

    if (month !== undefined) {
      if (!MONTH_REGEX.test(month)) {
        return res.status(400).json({ message: 'El parámetro month debe tener formato YYYY-MM.' });
      }
      params.push(month);
      filterSql = `TO_CHAR(s.datetime, 'YYYY-MM') = $1`;
      periodLabel = { type: 'month', value: month };
    } else if (date !== undefined) {
      if (!DATE_REGEX.test(date)) {
        return res.status(400).json({ message: 'El parámetro date debe tener formato YYYY-MM-DD.' });
      }
      params.push(date);
      filterSql = `DATE(s.datetime) = $1::date`;
      periodLabel = { type: 'date', value: date };
    } else {
      filterSql = `DATE(s.datetime) = CURRENT_DATE`;
      periodLabel = { type: 'date', value: 'today' };
    }

    const summaryQuery = `
      SELECT
        COUNT(*)::int AS total_appointments,
        COUNT(*) FILTER (WHERE s.status = 'Pending')::int AS pending_count,
        COUNT(*) FILTER (WHERE s.status = 'In Progress')::int AS in_progress_count,
        COUNT(*) FILTER (WHERE s.status = 'Completed')::int AS completed_count,
        COUNT(*) FILTER (WHERE s.status = 'Paid')::int AS paid_count,
        COUNT(*) FILTER (WHERE s.status = 'Cancelled')::int AS cancelled_count,
        COALESCE(SUM(s.total) FILTER (WHERE s.status = 'Paid'), 0)::numeric(10,2) AS total_paid_revenue,
        COALESCE(SUM(s.total) FILTER (WHERE s.status = 'Completed'), 0)::numeric(10,2) AS total_pending_collection,
        COALESCE(SUM(s.total) FILTER (WHERE s.status IN ('Completed', 'Paid')), 0)::numeric(10,2) AS total_generated
      FROM services s
      WHERE ${filterSql}
    `;

    const servicesQuery = `
      SELECT s.service_id, s.datetime, s.status, s.total, s.observations,
             p.name AS pet_name,
             c.first_name AS client_first_name, c.last_name AS client_last_name,
             gu.first_name AS groomer_first_name, gu.last_name AS groomer_last_name,
             COALESCE(
               (SELECT JSON_AGG(
                  JSON_BUILD_OBJECT('name', st.name, 'charged_price', sd.charged_price)
                  ORDER BY sd.service_detail_id
                )
                FROM service_details sd
                JOIN service_types st ON sd.service_type_id = st.service_type_id
                WHERE sd.service_id = s.service_id),
               '[]'
             ) AS services
      FROM services s
      JOIN pets p ON s.pet_id = p.pet_id
      JOIN clients c ON p.owner_id = c.client_id
      JOIN groomers g ON s.groomer_id = g.groomer_id
      JOIN users gu ON g.user_id = gu.user_id
      WHERE ${filterSql}
        AND s.status IN ('Completed', 'Paid')
      ORDER BY s.datetime DESC
    `;

    const [summaryResult, servicesResult] = await Promise.all([
      pool.query(summaryQuery, params),
      pool.query(servicesQuery, params),
    ]);

    return res.status(200).json({
      period: periodLabel,
      summary: summaryResult.rows[0],
      completed_services: servicesResult.rows,
    });
  } catch (error) {
    return handleDbError(res, error);
  }
};
