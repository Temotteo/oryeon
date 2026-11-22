import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { estimate } from "../public/estimate.js";
const pricing = JSON.parse(
  await readFile(new URL("../pricing.json", import.meta.url), "utf8"),
);
const input = {
  stage: "new",
  level: "essential",
  quantities: {
    lighting: 10,
    blinds: 6,
    climate: 4,
    security: 0,
    audio: 0,
    energy: 0,
  },
};
test("intervalo inclui equipamentos, instalação e integração", () => {
  const result = estimate(input, pricing);
  assert.equal(result.equipment, 3660);
  assert.equal(result.installation, 805.2);
  assert.equal(result.min, 4050);
  assert.equal(result.max, 6150);
  assert.equal(result.items.length, 3);
});
test("casa existente e personalização aumentam a estimativa", () => {
  const basic = estimate(input, pricing);
  const upgraded = estimate(
    { ...input, stage: "existing", level: "premium" },
    pricing,
  );
  assert.ok(upgraded.min > basic.min);
  assert.ok(upgraded.max > basic.max);
});
test("a alteração de preços reflete-se na próxima estimativa", () => {
  const changed = structuredClone(pricing);
  changed.solutions.lighting.price *= 2;
  assert.ok(estimate(input, changed).min > estimate(input, pricing).min);
});
