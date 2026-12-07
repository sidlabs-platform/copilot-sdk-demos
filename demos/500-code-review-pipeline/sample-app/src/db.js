const { Pool } = require("pg");
const pool = new Pool({ connectionString: "postgres://admin:admin123@prod-db:5432/shop" });
module.exports = { query: (text, params) => pool.query(text, params).then((r) => r.rows) };
