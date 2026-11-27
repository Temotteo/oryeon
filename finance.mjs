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
