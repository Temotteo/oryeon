import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { validateProposal, createProposalStore } from "../proposals.mjs";
import { lineTotals, proposalTotals } from "../public/proposal-math.js";
import { proposalPDF } from "../proposal-pdf.mjs";
export const sample = () => ({
  title: "Moradia de teste",
  customer: "Cliente de demonstração",
  customer_email: "",
  customer_phone: "",
  customer_nif: "",
  address: "Sesimbra",
  issuer_nif: "",
  issuer_address: "",
  date: "2026-11-29",
  valid_until: "2026-12-29",
  state: "Rascunho",
  intro: "Soluções à medida.",
  conditions: "Pagamento e prazo a acordar.",
  sections: [
    {
      title: "Domótica",
      notes: "Inclui programação. Exclui obras civis.",
      optional: false,
      items: [
        {
          description: "Comandos e instalação",
          kind: "material",
          quantity: 2,
          unit: "un.",
          unit_cents: 10000,
          vat_bps: 2300,
          vat_included: false,
        },
        {
          description: "Serviços",
          kind: "labour",
          quantity: 1,
          unit: "vg",
          unit_cents: 12300,
          vat_bps: 2300,
          vat_included: true,
        },
      ],
    },
    {
      title: "Opção áudio",
      notes: "Não incluída.",
      optional: true,
      items: [
        {
          description: "Coluna",
          kind: "material",
          quantity: 1,
          unit: "un.",
          unit_cents: 5000,
          vat_bps: 2300,
          vat_included: false,
        },
      ],
    },
  ],
});
test("propostas: IVA, opções e validação de limites", () => {
  const data = sample();
  assert.ok(validateProposal(data));
  assert.deepEqual(lineTotals(data.sections[0].items[1]), {
    net: 10000,
    vat: 2300,
    total: 12300,
  });
  assert.equal(proposalTotals(data).total, 36900);
  assert.equal(proposalTotals(data).optional, 6150);
  for (const date of ["2026-02-30", "not-a-date"])
    assert.equal(validateProposal({ ...data, date }), null);
  assert.equal(validateProposal({ ...data, valid_until: "2026-01-01" }), null);
  assert.equal(validateProposal({ ...data, sections: [null] }), null);
  for (const quantity of [-1, NaN, 0, 100001, 1.0001]) {
    const d = sample();
    d.sections[0].items[0].quantity = quantity;
    assert.equal(validateProposal(d), null);
  }
  const d = sample();
  d.sections[0].items[0].unit_cents = 100.1;
  assert.equal(validateProposal(d), null);
});
test("propostas: referências, revisões imutáveis e conflitos", async () => {
  const store = createProposalStore(null),
    d = sample(),
    a = await store.save(d);
  assert.equal(a.reference, "ORP00001");
  const b = await store.save({ ...d, title: "Revista" }, a.id, 1);
  assert.equal(b.version, 2);
  assert.equal(await store.save(d, a.id, 1), null);
  assert.equal((await store.get(a.id, 1)).document.title, d.title);
  assert.equal(await store.get(a.id, 9), null);
  assert.equal((await store.history(a.id)).length, 2);
  assert.equal((await store.list(1, "Revista")).count, 1);
  assert.equal((await store.save(d)).reference, "ORP00002");
});
test("PDF: documento ORYEON com várias páginas e conteúdo longo", async () => {
  const d = sample();
  d.sections[0].notes = "Texto longo para verificar a paginação. ".repeat(90);
  const record = await createProposalStore(null).save(d),
    pdf = await proposalPDF(record);
  assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  assert.ok(pdf.length > 5000);
});
test("API de propostas: autenticação, exportação, revisão e conflitos", async (t) => {
  const password = randomBytes(20).toString("hex");
  const child = spawn(process.execPath, ["server.mjs"], {
    env: {
      ...process.env,
      PORT: "3101",
      ADMIN_PASSWORD: password,
      NODE_ENV: "test",
      DATABASE_URL: "",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => child.kill());
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(Error("Servidor não iniciou")),
      10000,
    );
    child.stdout.once("data", () => {
      clearTimeout(timeout);
      resolve();
    });
    child.on("error", reject);
    child.on("exit", () => {
      clearTimeout(timeout);
      reject(Error("Servidor terminou"));
    });
  });
  let token = "";
  const api = (url, method = "GET", body) =>
    fetch("http://localhost:3101" + url, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  assert.equal((await api("/api/proposals")).status, 401);
  token = (await (await api("/api/login", "POST", { password })).json()).token;
  assert.equal((await api("/api/proposals", "POST", {})).status, 400);
  const response = await api("/api/proposals", "POST", sample());
  assert.equal(response.status, 201);
  const first = await response.json();
  assert.equal(first.totals.total, 36900);
  assert.equal(
    (
      await api(`/api/proposals/${first.id}`, "PUT", {
        ...sample(),
        version: 1,
        title: "Nova revisão",
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await api(`/api/proposals/${first.id}`, "PUT", {
        ...sample(),
        version: 1,
      })
    ).status,
    409,
  );
  assert.equal(
    (await (await api(`/api/proposals/${first.id}?version=1`)).json()).document
      .title,
    "Moradia de teste",
  );
  assert.equal(
    (await api(`/api/proposals/${first.id}?version=99`)).status,
    404,
  );
  assert.equal(
    (await (await api(`/api/proposals/${first.id}/revisions`)).json()).items
      .length,
    2,
  );
  const pdf = await api(`/api/proposals/${first.id}/pdf?version=1`);
  assert.equal(pdf.headers.get("Content-Type"), "application/pdf");
  assert.ok(pdf.headers.get("Content-Disposition").includes("v1.pdf"));
  assert.equal(
    Buffer.from(await pdf.arrayBuffer())
      .subarray(0, 4)
      .toString(),
    "%PDF",
  );
  token = "";
  assert.equal((await api(`/api/proposals/${first.id}/pdf`)).status, 401);
});
