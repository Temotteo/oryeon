import test from "node:test";
import assert from "node:assert/strict";
import { projectSummary } from "../public/project-summary.js";

const record = {
  reference: "OR0042",
  id: "internal-uuid",
  pricing_version: 2,
  demonstration: false,
  input: { profile: "A minha casa", property: "Moradia", area: 120, stage: "existing", level: "essential" },
  result: { min: 3900, max: 7350, items: [{ name: "Estores e cortinas", quantity: 6 }] },
};
test("mensagem pública usa referência curta e omite detalhes internos", () => {
  const text = projectSummary(record);
  assert.match(text, /Referência: OR0042/);
  assert.match(text, /Moradia · 120 m²/);
  assert.match(text, /sem IVA/);
  assert.match(text, /sujeita a avaliação técnica/);
  assert.doesNotMatch(text, /internal-uuid|Tabela|Nível|Essencial|Estores|v2/);
  assert.ok(text.includes("\n\n"));
});
test("mensagem distingue profissional e mantém aviso demonstrativo quando aplicável", () => {
  const text = projectSummary({ ...record, demonstration: true, input: { ...record.input, profile: "Um cliente", profession: "Arquitetura" } });
  assert.match(text, /Projeto para um cliente · Arquitetura/);
  assert.match(text, /Valores demonstrativos/);
});
