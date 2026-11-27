import { randomUUID } from "node:crypto";

export const categories = [
  "Instalações",
  "Venda de equipamentos",
  "Consultoria",
  "Manutenção",
  "Outros",
];
export const revenueSchema = `CREATE TABLE IF NOT EXISTS revenues (
 id UUID PRIMARY KEY, description TEXT NOT NULL, category TEXT NOT NULL,
 revenue_date DATE NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
 customer TEXT NOT NULL DEFAULT '', project TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
 received BOOLEAN NOT NULL DEFAULT false, archived BOOLEAN NOT NULL DEFAULT false,
 version INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
); CREATE INDEX IF NOT EXISTS revenues_date_idx ON revenues(revenue_date DESC);`;

export function validateRevenue(data) {
  if (!data || typeof data !== "object") return null;
  const text = (key, max) =>
    typeof data[key] === "string" && data[key].trim().length <= max;
  if (
    !text("description", 200) ||
    !data.description.trim() ||
    !categories.includes(data.category) ||
    !text("customer", 200) ||
    !text("project", 80) ||
    !text("notes", 2000) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(data.revenue_date) ||
    data.revenue_date < "2000-01-01" ||
    data.revenue_date > "2100-12-31" ||
    !Number.isFinite(Date.parse(data.revenue_date)) ||
    new Date(data.revenue_date).toISOString().slice(0, 10) !==
      data.revenue_date ||
    !Number.isInteger(data.amount_cents) ||
    data.amount_cents < 1 ||
    data.amount_cents > 100000000 ||
    typeof data.received !== "boolean"
  )
    return null;
  return {
    description: data.description.trim(),
    category: data.category,
    revenue_date: data.revenue_date,
    amount_cents: data.amount_cents,
    customer: data.customer.trim(),
    project: data.project.trim(),
    notes: data.notes.trim(),
    received: data.received,
  };
}

export function createRevenueStore(pool) {
  const memory = new Map();
  const columns =
    "id, description, category, to_char(revenue_date, 'YYYY-MM-DD') AS revenue_date, amount_cents, customer, project, notes, received, archived, version";
  return {
    async save(input, id = null, version = null) {
      const keys = Object.keys(input),
        values = Object.values(input);
      if (pool) {
        if (!id) {
          const result = await pool.query(
            `INSERT INTO revenues(id,${keys.join(",")}) VALUES ($1,${values.map((_, i) => `$${i + 2}`).join(",")}) RETURNING ${columns}`,
            [randomUUID(), ...values],
          );
          return result.rows[0];
        }
        const result = await pool.query(
          `UPDATE revenues SET ${keys.map((key, i) => `${key}=$${i + 1}`).join(",")},version=version+1,updated_at=NOW() WHERE id=$${values.length + 1} AND version=$${values.length + 2} RETURNING ${columns}`,
          [...values, id, version],
        );
        return result.rows[0] || null;
      }
      if (id && (!memory.has(id) || memory.get(id).version !== version))
        return null;
      const record = id
        ? { ...memory.get(id), ...input, version: version + 1 }
        : { id: randomUUID(), ...input, archived: false, version: 1 };
      memory.set(record.id, record);
      return record;
    },
    async list(filters) {
      const { month, category, state, archived, page } = filters;
      if (pool) {
        const args = [archived],
          where = ["archived=$1"];
        const condition = (sql, value) => {
          args.push(value);
          where.push(sql.replace("?", `$${args.length}`));
        };
        if (month) condition("to_char(revenue_date,'YYYY-MM')=?", month);
        if (category) condition("category=?", category);
        if (state) condition("received=?", state === "received");
        const clause = where.join(" AND ");
        const totals = await pool.query(
          `SELECT COUNT(*)::int AS count, COALESCE(SUM(amount_cents),0)::text AS total, COALESCE(SUM(amount_cents) FILTER (WHERE received),0)::text AS received FROM revenues WHERE ${clause}`,
          args,
        );
        const rows = await pool.query(
          `SELECT ${columns} FROM revenues WHERE ${clause} ORDER BY revenue_date DESC,created_at DESC,id LIMIT 25 OFFSET $${args.length + 1}`,
          [...args, (page - 1) * 25],
        );
        const summary = totals.rows[0];
        return {
          items: rows.rows,
          count: summary.count,
          total: Number(summary.total),
          received: Number(summary.received),
        };
      }
      const items = [...memory.values()]
        .filter(
          (r) =>
            r.archived === archived &&
            (!month || r.revenue_date.startsWith(month)) &&
            (!category || r.category === category) &&
            (!state || r.received === (state === "received")),
        )
        .sort((a, b) => b.revenue_date.localeCompare(a.revenue_date));
      return {
        items: items.slice((page - 1) * 25, page * 25),
        count: items.length,
        total: items.reduce((n, r) => n + r.amount_cents, 0),
        received: items
          .filter((r) => r.received)
          .reduce((n, r) => n + r.amount_cents, 0),
      };
    },
  };
}
