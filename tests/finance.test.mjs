import test from "node:test";
import assert from "node:assert/strict";
import { createRevenueStore, validateRevenue } from "../revenues.mjs";
import { createExpenseStore } from "../expenses.mjs";
import {
  monthlyBalance,
  financialEvolution,
  trendMonths,
} from "../finance.mjs";
import { chartSeries } from "../public/admin-charts.js";
const income = {
  description: "Instalação",
  category: "Instalações",
  revenue_date: "2026-11-27",
  amount_cents: 10050,
  customer: "Cliente",
  project: "OR0042",
  notes: "",
  received: true,
};
const cost = {
  description: "Material",
  category: "Materiais",
  expense_date: "2026-11-27",
  amount_cents: 2055,
  supplier: "Fornecedor",
  project: "OR0042",
  notes: "",
  paid: true,
};
test("evolução mensal cruza anos e rejeita períodos inválidos", () => {
  assert.deepEqual(trendMonths("2026-03", 6), [
    "2025-10",
    "2025-11",
    "2025-12",
    "2026-01",
    "2026-02",
    "2026-03",
  ]);
  assert.deepEqual(trendMonths("2000-01", 12), ["2000-01"]);
  for (const [end, count] of [
    ["2026-13", 6],
    ["1999-12", 12],
    ["2026-11", 100],
    ["", 6],
  ])
    assert.throws(() => trendMonths(end, count));
});
test("gráficos preservam meses vazios, saldo negativo e valores liquidados", async () => {
  const revenues = createRevenueStore(null),
    expenses = createExpenseStore(null);
  const archived = await revenues.save({
    ...income,
    revenue_date: "2026-10-01",
    amount_cents: 99999,
  });
  await revenues.save({ archived: true }, archived.id, 1);
  await expenses.save({
    ...cost,
    expense_date: "2026-10-01",
    amount_cents: 1055,
  });
  await revenues.save({ ...income, received: false });
  await expenses.save(cost);
  await revenues.save({
    ...income,
    revenue_date: "2026-12-01",
    amount_cents: 99999,
  });
  const items = await financialEvolution(expenses, revenues, "2026-11", 6);
  assert.equal(items.length, 6);
  assert.equal(items[0].balance, 0);
  assert.equal(items[4].balance, -1055);
  assert.equal(items[5].balance, 7995);
  assert.equal(chartSeries(items, "registered")[5].income, 10050);
  assert.equal(chartSeries(items, "settled")[5].income, 0);
  assert.equal(chartSeries(items, "settled")[5].balance, -2055);
});
test("receitas validam datas, valores e estados sem aceitar campos adicionais", () => {
  assert.ok(validateRevenue(income));
  for (const change of [
    { revenue_date: "2026-02-30" },
    { amount_cents: -1 },
    { amount_cents: 1.2 },
    { received: "true" },
    { category: "Inválida" },
  ])
    assert.equal(validateRevenue({ ...income, ...change }), null);
  assert.equal(
    validateRevenue({ ...income, archived: true }).archived,
    undefined,
  );
});
test("saldo mensal distingue recebido, pendente, arquivo e meses diferentes", async () => {
  const revenues = createRevenueStore(null),
    expenses = createExpenseStore(null);
  const first = await revenues.save(income);
  await revenues.save({ ...income, amount_cents: 2000, received: false });
  await revenues.save({
    ...income,
    revenue_date: "2026-12-01",
    amount_cents: 99999,
  });
  await expenses.save(cost);
  await expenses.save({ ...cost, amount_cents: 1000, paid: false });
  let balance = await monthlyBalance(expenses, revenues, "2026-11");
  assert.equal(balance.revenues, 12050);
  assert.equal(balance.expenses, 3055);
  assert.equal(balance.balance, 8995);
  assert.equal(balance.settled_balance, 7995);
  assert.equal(balance.pending_revenues, 2000);
  assert.equal(balance.pending_expenses, 1000);
  const updated = await revenues.save(
    { ...income, amount_cents: 15000 },
    first.id,
    1,
  );
  assert.equal(updated.version, 2);
  assert.equal(await revenues.save(income, first.id, 1), null);
  const archived = await revenues.save({ archived: true }, first.id, 2);
  balance = await monthlyBalance(expenses, revenues, "2026-11");
  assert.equal(balance.balance, -1055);
  assert.equal(balance.settled_balance, -2055);
  await revenues.save({ archived: false }, first.id, archived.version);
  assert.equal(
    (await monthlyBalance(expenses, revenues, "2026-11")).revenues,
    17000,
  );
  const empty = await monthlyBalance(expenses, revenues, "2026-01");
  assert.equal(empty.balance, 0);
  assert.equal(empty.settled_balance, 0);
});
test("saldo inclui todos os registos para além da primeira página", async () => {
  const revenues = createRevenueStore(null),
    expenses = createExpenseStore(null);
  for (let i = 0; i < 30; i++)
    await revenues.save({ ...income, amount_cents: 101 });
  assert.equal(
    (await monthlyBalance(expenses, revenues, "2026-11")).balance,
    3030,
  );
});
