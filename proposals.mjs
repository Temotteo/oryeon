import { randomUUID } from "node:crypto";
import { proposalTotals } from "./public/proposal-math.js";
export const proposalSchema = `CREATE TABLE IF NOT EXISTS proposals (
 id UUID PRIMARY KEY, reference_number BIGSERIAL UNIQUE NOT NULL, document JSONB NOT NULL,
 version INTEGER NOT NULL DEFAULT 1, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
); CREATE TABLE IF NOT EXISTS proposal_revisions (
 proposal_id UUID NOT NULL REFERENCES proposals(id), version INTEGER NOT NULL, document JSONB NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), PRIMARY KEY(proposal_id,version)
);`;
export const states = ["Rascunho", "Enviada", "Aceite", "Recusada"];
export function validateProposal(value) {
  if (!value || typeof value !== "object") return null;
  const text = (obj, key, max, required = false) =>
    typeof obj[key] === "string" &&
    obj[key].length <= max &&
    (!required || obj[key].trim().length > 0);
  const date = (s) =>
    typeof s === "string" &&
    /^20\d{2}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s;
  for (const [key, max, required] of [
    ["title", 180, true],
    ["customer", 180, true],
    ["customer_email", 180],
    ["customer_phone", 30],
    ["customer_nif", 30],
    ["address", 400],
    ["issuer_nif", 30],
    ["issuer_address", 400],
    ["intro", 4000],
    ["conditions", 6000],
  ])
    if (!text(value, key, max, required)) return null;
  if (
    !date(value.date) ||
    !date(value.valid_until) ||
    value.valid_until < value.date ||
    !states.includes(value.state) ||
    !Array.isArray(value.sections) ||
    !value.sections.length ||
    value.sections.length > 30
  )
    return null;
  let count = 0;
  for (const s of value.sections) {
    if (
      !s ||
      !text(s, "title", 180, true) ||
      !text(s, "notes", 4000) ||
      typeof s.optional !== "boolean" ||
      !Array.isArray(s.items) ||
      s.items.length > 100
    )
      return null;
    count += s.items.length;
    for (const item of s.items) {
      if (
        !item ||
        !text(item, "description", 800, true) ||
        !text(item, "unit", 20, true) ||
        !["material", "labour"].includes(item.kind) ||
        !Number.isFinite(item.quantity) ||
        item.quantity <= 0 ||
        item.quantity > 100000 ||
        Math.abs(item.quantity * 1000 - Math.round(item.quantity * 1000)) >
          0.00001 ||
        !Number.isInteger(item.unit_cents) ||
        item.unit_cents < 0 ||
        item.unit_cents > 100000000 ||
        !Number.isInteger(item.vat_bps) ||
        item.vat_bps < 0 ||
        item.vat_bps > 10000 ||
        typeof item.vat_included !== "boolean"
      )
        return null;
    }
  }
  if (count > 300) return null;
  const clean = Object.fromEntries(
    [
      "title",
      "customer",
      "customer_email",
      "customer_phone",
      "customer_nif",
      "address",
      "issuer_nif",
      "issuer_address",
      "intro",
      "conditions",
      "date",
      "valid_until",
      "state",
    ].map((k) => [k, value[k].trim()]),
  );
  clean.sections = value.sections.map((s) => ({
    title: s.title.trim(),
    notes: s.notes.trim(),
    optional: s.optional,
    items: s.items.map((i) =>
      Object.fromEntries(
        [
          "description",
          "unit",
          "kind",
          "quantity",
          "unit_cents",
          "vat_bps",
          "vat_included",
        ].map((k) => [k, typeof i[k] === "string" ? i[k].trim() : i[k]]),
      ),
    ),
  }));
  if (proposalTotals(clean).total > 1000000000000) return null;
  return clean;
}
const decorate = (row) =>
  row
    ? {
        ...row,
        reference: `ORP${String(row.reference_number).padStart(5, "0")}`,
        totals: proposalTotals(row.document),
      }
    : null;
export function createProposalStore(pool) {
  const memory = new Map(),
    revisions = new Map();
  let sequence = 0;
  return {
    async get(id, version) {
      if (!pool) {
        const row = memory.get(id);
        if (!row) return null;
        if (version) {
          const document = revisions.get(id)?.get(version);
          return document ? decorate({ ...row, version, document }) : null;
        }
        return decorate(row);
      }
      const result = version
        ? await pool.query(
            "SELECT p.id,p.reference_number,r.version,r.document,r.created_at FROM proposals p JOIN proposal_revisions r ON r.proposal_id=p.id WHERE p.id=$1 AND r.version=$2",
            [id, version],
          )
        : await pool.query("SELECT * FROM proposals WHERE id=$1", [id]);
      return decorate(result.rows[0]);
    },
    async list(page, search) {
      if (pool) {
        const pattern = `%${search}%`;
        const where =
          "document->>'customer' ILIKE $1 OR document->>'title' ILIKE $1 OR ('ORP'||LPAD(reference_number::text,5,'0')) ILIKE $1";
        const result = await pool.query(
          `SELECT * FROM proposals WHERE ${where} ORDER BY updated_at DESC,id LIMIT 20 OFFSET $2`,
          [pattern, (page - 1) * 20],
        );
        const count = await pool.query(
          `SELECT COUNT(*)::int AS count FROM proposals WHERE ${where}`,
          [pattern],
        );
        return { items: result.rows.map(decorate), count: count.rows[0].count };
      }
      const items = [...memory.values()]
        .map(decorate)
        .filter((r) =>
          `${r.reference} ${r.document.customer} ${r.document.title}`
            .toLowerCase()
            .includes(search.toLowerCase()),
        )
        .reverse();
      return {
        items: items.slice((page - 1) * 20, page * 20),
        count: items.length,
      };
    },
    async history(id) {
      if (pool)
        return (
          await pool.query(
            "SELECT version,created_at FROM proposal_revisions WHERE proposal_id=$1 ORDER BY version DESC",
            [id],
          )
        ).rows;
      return [...(revisions.get(id)?.keys() || [])]
        .reverse()
        .map((version) => ({ version }));
    },
    async save(document, id = null, version = null) {
      if (!pool) {
        if (id && memory.get(id)?.version !== version) return null;
        const row = id
          ? { ...memory.get(id), document, version: version + 1 }
          : {
              id: randomUUID(),
              reference_number: ++sequence,
              version: 1,
              document,
            };
        memory.set(row.id, structuredClone(row));
        if (!revisions.has(row.id)) revisions.set(row.id, new Map());
        revisions.get(row.id).set(row.version, structuredClone(document));
        return decorate(row);
      }
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const result = id
          ? await client.query(
              "UPDATE proposals SET document=$1,version=version+1,updated_at=NOW() WHERE id=$2 AND version=$3 RETURNING *",
              [document, id, version],
            )
          : await client.query(
              "INSERT INTO proposals(id,document) VALUES ($1,$2) RETURNING *",
              [randomUUID(), document],
            );
        const row = result.rows[0];
        if (!row) {
          await client.query("ROLLBACK");
          return null;
        }
        await client.query(
          "INSERT INTO proposal_revisions(proposal_id,version,document) VALUES ($1,$2,$3)",
          [row.id, row.version, document],
        );
        await client.query("COMMIT");
        return decorate(row);
      } catch (e) {
        await client.query("ROLLBACK");
        throw e;
      } finally {
        client.release();
      }
    },
  };
}
