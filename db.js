

const { Pool } = require('pg');

const pool = new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    user: process.env.DB_USER || 'devops_user',
    password: process.env.DB_PASSWORD || 'devops_password',
    database: process.env.DB_NAME || 'devops_dashboard',
});

/**
 * Run a parameterised query against the database.
 * This helper makes it easy to swap implementation later if needed.
 */
async function query(text, params) {
    return pool.query(text, params);
}

async function initDb(retries = 10, delayMs = 3000) {
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            console.log(`DB init attempt ${attempt}/${retries}`);

            await query(`
        CREATE TABLE IF NOT EXISTS services (
          id SERIAL PRIMARY KEY,
          name TEXT NOT NULL,
          current_version TEXT NOT NULL,
          status TEXT NOT NULL,
          last_deployed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

            await query(`
        CREATE TABLE IF NOT EXISTS incidents (
          id SERIAL PRIMARY KEY,
          service_id INTEGER REFERENCES services(id) ON DELETE CASCADE,
          severity TEXT NOT NULL,
          description TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

            const { rows } = await query(`SELECT COUNT(*)::int AS count FROM services;`);
            if (rows[0].count === 0) {
                await query(`
          INSERT INTO services (name, current_version, status)
          VALUES
            ('Auth API', '1.0.0', 'Healthy'),
            ('Frontend Web', '1.1.2', 'Degraded'),
            ('Reporting Worker', '0.9.3', 'Healthy');
        `);
            }

            console.log('Database initialised successfully');
            return;
        } catch (err) {
            console.warn(`Database not ready (${err.message})`);
            if (attempt === retries) {
                throw err;
            }
            await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
    }
}

/**
 * Fetch all services and their latest incident counts.
 */
async function getServiceOverview() {
    const result = await query(
        `
    SELECT
      s.id,
      s.name,
      s.current_version,
      s.status,
      s.last_deployed_at,
      COUNT(i.id)::int AS incident_count
    FROM services s
    LEFT JOIN incidents i ON i.service_id = s.id
    GROUP BY s.id
    ORDER BY s.id;
  `
    );

    return result.rows;
}

/**
 * Create an incident for a given service.
 */
async function createIncident(serviceId, severity, description) {
    const result = await query(
        `
    INSERT INTO incidents (service_id, severity, description)
    VALUES ($1, $2, $3)
    RETURNING id, service_id, severity, description, created_at;
  `,
        [serviceId, severity, description]
    );

    return result.rows[0];
}

module.exports = {
    query,
    initDb,
    getServiceOverview,
    createIncident,
};
