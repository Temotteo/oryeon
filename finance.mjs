export async function monthlyBalance(expenses, revenues, month) {
  const filters = { month, category: "", state: "", archived: false, page: 1 };
  const [costs, income] = await Promise.all([
    expenses.list(filters),
    revenues.list(filters),
  ]);
  return {
    month,
    expenses: costs.total,
    revenues: income.total,
    balance: income.total - costs.total,
    paid: costs.paid,
    received: income.received,
    settled_balance: income.received - costs.paid,
    pending_expenses: costs.total - costs.paid,
    pending_revenues: income.total - income.received,
  };
}

export function trendMonths(end, count) {
  if (!/^(20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(end) || ![6, 12].includes(count))
    throw new Error("Período inválido.");
  const [year, month] = end.split("-").map(Number),
    last = year * 12 + month - 1;
  return Array.from(
    { length: Math.min(count, last - 2000 * 12 + 1) },
    (_, i) => last - Math.min(count, last - 2000 * 12 + 1) + 1 + i,
  ).map(
    (value) =>
      `${Math.floor(value / 12)}-${String((value % 12) + 1).padStart(2, "0")}`,
  );
}

export async function financialEvolution(
  expenses,
  revenues,
  end,
  count,
  pool = null,
) {
  const months = trendMonths(end, count);
  if (!pool) {
    const items = [];
    for (const month of months)
      items.push(await monthlyBalance(expenses, revenues, month));
    return items;
  }
  const [year, month] = end.split("-").map(Number);
  const next = `${year + (month === 12 ? 1 : 0)}-${String(month === 12 ? 1 : month + 1).padStart(2, "0")}-01`;
  const { rows } = await pool.query(
    `
    SELECT month, SUM(revenues)::text AS revenues, SUM(expenses)::text AS expenses,
      SUM(received)::text AS received, SUM(paid)::text AS paid
    FROM (
      SELECT to_char(revenue_date,'YYYY-MM') AS month, SUM(amount_cents) AS revenues,
        0::bigint AS expenses, COALESCE(SUM(amount_cents) FILTER(WHERE received),0) AS received, 0::bigint AS paid
      FROM revenues WHERE NOT archived AND revenue_date >= $1::date AND revenue_date < $2::date GROUP BY 1
      UNION ALL
      SELECT to_char(expense_date,'YYYY-MM'),0::bigint,SUM(amount_cents),0::bigint,
        COALESCE(SUM(amount_cents) FILTER(WHERE paid),0)
      FROM expenses WHERE NOT archived AND expense_date >= $1::date AND expense_date < $2::date GROUP BY 1
    ) movements GROUP BY month ORDER BY month`,
    [`${months[0]}-01`, next],
  );
  const indexed = new Map(rows.map((row) => [row.month, row]));
  return months.map((month) => {
    const row = indexed.get(month) || {};
    const revenues = Number(row.revenues || 0),
      expenses = Number(row.expenses || 0),
      received = Number(row.received || 0),
      paid = Number(row.paid || 0);
    return {
      month,
      revenues,
      expenses,
      received,
      paid,
      balance: revenues - expenses,
      settled_balance: received - paid,
      pending_revenues: revenues - received,
      pending_expenses: expenses - paid,
    };
  });
}
