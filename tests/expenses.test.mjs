import test from "node:test";
import assert from "node:assert/strict";
import { validateExpense, createExpenseStore } from "../expenses.mjs";
const input = {
  description: "Material elétrico",
  category: "Materiais",
  expense_date: "2026-11-27",
  amount_cents: 12345,
  supplier: "Fornecedor",
  project: "OR0042",
  notes: "Compra para instalação",
  paid: false,
};
test("despesas rejeitam datas inexistentes, valores inválidos e campos inesperados", () => {
  assert.ok(validateExpense(input));
  for (const change of [
    { expense_date: "2026-02-30" },
    { amount_cents: 0 },
    { amount_cents: 12.5 },
    { amount_cents: -1 },
    { category: "Inválida" },
    { paid: "false" },
    { description: " " },
  ])
    assert.equal(validateExpense({ ...input, ...change }), null);
  assert.equal(
    validateExpense({ ...input, archived: true }).archived,
    undefined,
  );
});
test("totais, filtros, edição concorrente, arquivo e recuperação", async () => {
  const store = createExpenseStore(null);
  const first = await store.save(input);
  await store.save({ ...input, paid: true, amount_cents: 2055 });
  await store.save({ ...input, expense_date: "2026-10-01", amount_cents: 100 });
  const filters = {
    month: "2026-11",
    category: "",
    state: "",
    archived: false,
    page: 1,
  };
  let list = await store.list(filters);
  assert.equal(list.total, 14400);
  assert.equal(list.paid, 2055);
  assert.equal(list.count, 2);
  assert.equal((await store.list({ ...filters, state: "pending" })).count, 1);
  assert.equal(
    (await store.list({ ...filters, category: "Equipamentos" })).count,
    0,
  );
  const updated = await store.save(
    { ...input, amount_cents: 10000 },
    first.id,
    first.version,
  );
  assert.equal(updated.version, 2);
  assert.equal(await store.save(input, first.id, first.version), null);
  const archived = await store.save(
    { archived: true },
    first.id,
    updated.version,
  );
  assert.equal((await store.list(filters)).count, 1);
  assert.equal(
    (await store.list({ ...filters, archived: true })).items[0].id,
    first.id,
  );
  await store.save({ archived: false }, first.id, archived.version);
  assert.equal((await store.list(filters)).count, 2);
});
