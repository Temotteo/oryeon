import { randomUUID } from "node:crypto";

export const categories = [
  "Equipamentos",
  "Materiais",
  "Serviços",
  "Deslocações",
  "Software e alojamento",
  "Marketing",
  "Outros",
];
export const expenseSchema = `CREATE TABLE IF NOT EXISTS expenses (
 id UUID PRIMARY KEY, description TEXT NOT NULL, category TEXT NOT NULL,
 expense_date DATE NOT NULL, amount_cents INTEGER NOT NULL CHECK(amount_cents > 0),
 supplier TEXT NOT NULL DEFAULT '', project TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
 paid BOOLEAN NOT NULL DEFAULT false, archived BOOLEAN NOT NULL DEFAULT false,
 version INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
); CREATE INDEX IF NOT EXISTS expenses_date_idx ON expenses(expense_date DESC);`;

export function validateExpense(data) {
  if (!data || typeof data !== "object") return null;
  const text = (key, max) =>
    typeof data[key] === "string" && data[key].trim().length <= max;
  if (
    !text("description", 200) ||
    !data.description.trim() ||
    !categories.includes(data.category) ||
    !text("supplier", 200) ||
    !text("project", 80) ||
    !text("notes", 2000) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(data.expense_date) ||
    data.expense_date < "2000-01-01" ||
    data.expense_date > "2100-12-31" ||
    !Number.isFinite(Date.parse(data.expense_date)) ||
    new Date(data.expense_date).toISOString().slice(0, 10) !==
      data.expense_date ||
    !Number.isInteger(data.amount_cents) ||
    data.amount_cents < 1 ||
    data.amount_cents > 100000000 ||
    typeof data.paid !== "boolean"
  )
    return null;
  return {
    description: data.description.trim(),
    category: data.category,
    expense_date: data.expense_date,
    amount_cents: data.amount_cents,
    supplier: data.supplier.trim(),
    project: data.project.trim(),
    notes: data.notes.trim(),
    paid: data.paid,
  };
}

export function createExpenseStore(pool) {
  const memory = new Map();
  const columns =
    "id, description, category, to_char(expense_date, 'YYYY-MM-DD') AS expense_date, amount_cents, supplier, project, notes, paid, archived, version";
  return {
    async save(input, id = null, version = null) {
      const keys = Object.keys(input),
        values = Object.values(input);
      if (pool) {
        if (!id) {
          const result = await pool.query(
            `INSERT INTO expenses(id,${keys.join(",")}) VALUES ($1,${values.map((_, i) => `$${i + 2}`).join(",")}) RETURNING ${columns}`,
            [randomUUID(), ...values],
          );
          return result.rows[0];
        }
        const result = await pool.query(
          `UPDATE expenses SET ${keys.map((key, i) => `${key}=$${i + 1}`).join(",")},version=version+1,updated_at=NOW() WHERE id=$${values.length + 1} AND version=$${values.length + 2} RETURNING ${columns}`,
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
        if (month) condition("to_char(expense_date,'YYYY-MM')=?", month);
        if (category) condition("category=?", category);
        if (state) condition("paid=?", state === "paid");
        const clause = where.join(" AND ");
        const totals = await pool.query(
          `SELECT COUNT(*)::int AS count, COALESCE(SUM(amount_cents),0)::text AS total, COALESCE(SUM(amount_cents) FILTER (WHERE paid),0)::text AS paid FROM expenses WHERE ${clause}`,
          args,
        );
        const rows = await pool.query(
          `SELECT ${columns} FROM expenses WHERE ${clause} ORDER BY expense_date DESC,created_at DESC,id LIMIT 25 OFFSET $${args.length + 1}`,
          [...args, (page - 1) * 25],
        );
        const summary = totals.rows[0];
        return {
          items: rows.rows,
          count: summary.count,
          total: Number(summary.total),
          paid: Number(summary.paid),
        };
      }
      const items = [...memory.values()]
        .filter(
          (r) =>
            r.archived === archived &&
            (!month || r.expense_date.startsWith(month)) &&
            (!category || r.category === category) &&
            (!state || r.paid === (state === "paid")),
        )
        .sort((a, b) => b.expense_date.localeCompare(a.expense_date));
      return {
        items: items.slice((page - 1) * 25, page * 25),
        count: items.length,
        total: items.reduce((n, r) => n + r.amount_cents, 0),
        paid: items
          .filter((r) => r.paid)
          .reduce((n, r) => n + r.amount_cents, 0),
      };
    },
  };
}
