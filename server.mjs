import {
  proposalSchema,
  validateProposal,
  createProposalStore,
} from "./proposals.mjs";
import { proposalPDF } from "./proposal-pdf.mjs";
import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes, timingSafeEqual, randomUUID } from "node:crypto";
import pg from "pg";
import { estimate } from "./public/estimate.js";
import { monthlyBalance, financialEvolution, trendMonths } from "./finance.mjs";
import {
  categories,
  expenseSchema,
  validateExpense,
  createExpenseStore,
} from "./expenses.mjs";
import {
  categories as revenueCategories,
  revenueSchema,
  validateRevenue,
  createRevenueStore,
} from "./revenues.mjs";
const root = path.dirname(fileURLToPath(import.meta.url));
const sessions = new Map(),
  attempts = new Map(),
  requestRates = new Map();
const defaults = JSON.parse(
  await readFile(path.join(root, "pricing.json"), "utf8"),
);
const pool = process.env.DATABASE_URL
  ? new pg.Pool({ connectionString: process.env.DATABASE_URL })
  : null;
if (!pool && process.env.NODE_ENV === "production")
  throw new Error("DATABASE_URL é obrigatório em produção.");
if (pool) {
  await pool.query(proposalSchema);
  await pool.query(expenseSchema);
  await pool.query(revenueSchema);
  await pool.query(
    `CREATE TABLE IF NOT EXISTS pricing_versions (version BIGINT PRIMARY KEY, configuration JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE TABLE IF NOT EXISTS simulations (id UUID PRIMARY KEY, input JSONB NOT NULL, result JSONB NOT NULL, pricing_version BIGINT REFERENCES pricing_versions(version), created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()); CREATE INDEX IF NOT EXISTS simulations_created_at_idx ON simulations(created_at DESC);`,
  );
  await pool.query(
    "INSERT INTO pricing_versions(version,configuration) VALUES (1,$1) ON CONFLICT DO NOTHING",
    [defaults],
  );
  // Add persistent, concurrency-safe references without replacing existing UUIDs.
  await pool.query(
    `ALTER TABLE simulations ADD COLUMN IF NOT EXISTS reference_number BIGSERIAL;
     CREATE UNIQUE INDEX IF NOT EXISTS simulations_reference_number_idx ON simulations(reference_number);`,
  );
}
let localPricing = defaults;
const proposals = createProposalStore(pool);
const expenses = createExpenseStore(pool);
const revenues = createRevenueStore(pool);
let localReferenceNumber = 0;
function withReference(record) {
  return {
    ...record,
    reference: `OR${String(record.reference_number).padStart(4, "0")}`,
  };
}
const localHistory = [],
  localVersions = [];
async function getPricing(client = pool) {
  if (!client) return localPricing;
  const { rows } = await client.query(
    "SELECT version,configuration FROM pricing_versions ORDER BY version DESC LIMIT 1",
  );
  return { ...rows[0].configuration, version: Number(rows[0].version) };
}
function valid(p) {
  return (
    p &&
    typeof p.demonstration === "boolean" &&
    /^\d{9,15}$/.test(p.whatsapp) &&
    [
      "base",
      "installation",
      "uncertainty",
      "renovationFactor",
      "premiumFactor",
    ].every((k) => Number.isFinite(p[k]) && p[k] >= 0) &&
    p.base <= 100000 &&
    p.installation <= 2 &&
    p.uncertainty <= 0.8 &&
    p.renovationFactor >= 1 &&
    p.renovationFactor <= 5 &&
    p.premiumFactor >= 1 &&
    p.premiumFactor <= 5 &&
    Object.keys(defaults.solutions).every(
      (k) =>
        Number.isFinite(p.solutions?.[k]?.price) &&
        p.solutions[k].price >= 0 &&
        p.solutions[k].price <= 100000,
    )
  );
}
function validInput(p) {
  return (
    p &&
    ["A minha casa", "Um cliente"].includes(p.profile) &&
    ["Moradia", "Apartamento"].includes(p.property) &&
    ["new", "existing"].includes(p.stage) &&
    ["essential", "premium"].includes(p.level) &&
    Number.isInteger(p.area) &&
    p.area >= 30 &&
    p.area <= 600 &&
    [
      "Arquitetura",
      "Construção",
      "Design de interiores",
      "Outro intermediário",
      "",
    ].includes(p.profession) &&
    p.quantities &&
    Object.keys(p.quantities).every((k) => k in defaults.solutions) &&
    Object.keys(defaults.solutions).every(
      (k) =>
        Number.isInteger(p.quantities[k]) &&
        p.quantities[k] >= 0 &&
        p.quantities[k] <= 100,
    ) &&
    Object.values(p.quantities).some((v) => v > 0)
  );
}
async function body(req, limit = 16000) {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > limit) throw new SyntaxError("Pedido demasiado grande.");
  }
  return JSON.parse(text);
}
function json(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
};
function authorized(req) {
  const token = (req.headers.authorization || "").replace(/^Bearer /, "");
  return (sessions.get(token) || 0) > Date.now();
}
function rateLimit(map, ip, limit) {
  const now = Date.now();
  for (const [key, value] of map) if (value.until < now) map.delete(key);
  const item = map.get(ip) || { count: 0, until: now + 900000 };
  item.count++;
  map.set(ip, item);
  return item.count > limit;
}
const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  );
  try {
    const url = new URL(req.url, "http://localhost");

    if (
      url.pathname === "/api/proposals" ||
      url.pathname.startsWith("/api/proposals/")
    ) {
      if (!authorized(req))
        return json(res, 401, {
          error: "Sessão expirada. Inicie sessão novamente.",
        });
      if (url.pathname === "/api/proposals") {
        if (req.method === "GET") {
          const page = Number(url.searchParams.get("page") || 1),
            search = url.searchParams.get("search") || "";
          if (
            !Number.isInteger(page) ||
            page < 1 ||
            page > 100000 ||
            search.length > 180
          )
            return json(res, 400, { error: "Filtros inválidos." });
          return json(res, 200, {
            ...(await proposals.list(page, search)),
            persistent: !!pool,
          });
        }
        if (req.method === "POST") {
          const input = validateProposal(await body(req, 1000000));
          if (!input)
            return json(res, 400, {
              error:
                "Verifique os campos, datas e valores da proposta (máximo 30 secções e 300 linhas).",
            });
          return json(res, 201, await proposals.save(input));
        }
      }
      const match = url.pathname.match(
        /^\/api\/proposals\/([0-9a-f-]{36})(?:\/(pdf|revisions))?$/i,
      );
      if (
        !match ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          match[1],
        )
      )
        return json(res, 404, { error: "Proposta não encontrada." });
      const [, id, action] = match;
      if (req.method === "PUT" && !action) {
        const data = await body(req, 1000000),
          input = validateProposal(data);
        if (!input || !Number.isInteger(data.version) || data.version < 1)
          return json(res, 400, { error: "Dados da proposta inválidos." });
        const result = await proposals.save(input, id, data.version);
        return result
          ? json(res, 200, result)
          : json(res, 409, {
              error:
                "A proposta foi alterada noutra sessão. Abra a versão atual antes de guardar.",
            });
      }
      if (req.method === "GET") {
        const version = url.searchParams.has("version")
          ? Number(url.searchParams.get("version"))
          : undefined;
        if (
          version !== undefined &&
          (!Number.isInteger(version) || version < 1)
        )
          return json(res, 400, { error: "Revisão inválida." });
        const record = await proposals.get(id, version);
        if (!record)
          return json(res, 404, { error: "Proposta não encontrada." });
        if (action === "revisions")
          return json(res, 200, { items: await proposals.history(id) });
        if (action === "pdf") {
          const pdf = await proposalPDF(record);
          res.writeHead(200, {
            "Content-Type": "application/pdf",
            "Content-Disposition":
              'attachment; filename="' +
              record.reference +
              "-v" +
              record.version +
              '.pdf"',
            "Cache-Control": "no-store",
          });
          return res.end(pdf);
        }
        return json(res, 200, record);
      }
      return json(res, 405, { error: "Método não permitido." });
    }
    if (url.pathname === "/api/finance/evolution" && req.method === "GET") {
      if (!authorized(req))
        return json(res, 401, {
          error: "Sessão expirada. Inicie sessão novamente.",
        });
      const end = url.searchParams.get("end") || "",
        count = Number(url.searchParams.get("months") || 12);
      try {
        trendMonths(end, count);
      } catch {
        return json(res, 400, {
          error: "Selecione um mês válido e um período de 6 ou 12 meses.",
        });
      }
      return json(res, 200, {
        items: await financialEvolution(expenses, revenues, end, count, pool),
        persistent: !!pool,
      });
    }
    if (url.pathname === "/api/finance/monthly" && req.method === "GET") {
      if (!authorized(req))
        return json(res, 401, {
          error: "Sessão expirada. Inicie sessão novamente.",
        });
      const month = url.searchParams.get("month") || "";
      if (!/^(20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(month))
        return json(res, 400, { error: "Selecione um mês válido." });
      return json(res, 200, {
        ...(await monthlyBalance(expenses, revenues, month)),
        persistent: !!pool,
      });
    }
    if (
      url.pathname === "/api/expenses" ||
      url.pathname.startsWith("/api/expenses/")
    ) {
      if (!authorized(req))
        return json(res, 401, {
          error: "Sessão expirada. Inicie sessão novamente.",
        });
      if (url.pathname === "/api/expenses" && req.method === "GET") {
        const month = url.searchParams.get("month") || "",
          category = url.searchParams.get("category") || "",
          state = url.searchParams.get("state") || "";
        const page = Number(url.searchParams.get("page") || 1);
        if (
          (month && !/^(20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(month)) ||
          (category && !categories.includes(category)) ||
          !["", "paid", "pending"].includes(state) ||
          !Number.isInteger(page) ||
          page < 1 ||
          page > 100000
        )
          return json(res, 400, { error: "Filtros inválidos." });
        return json(res, 200, {
          ...(await expenses.list({
            month,
            category,
            state,
            page,
            archived: url.searchParams.get("archived") === "true",
          })),
          categories,
          persistent: !!pool,
        });
      }
      const id = url.pathname.slice("/api/expenses/".length);
      if (req.method === "POST" && url.pathname === "/api/expenses") {
        const input = validateExpense(await body(req));
        if (!input)
          return json(res, 400, {
            error: "Verifique a descrição, data, categoria e valor da despesa.",
          });
        return json(res, 201, await expenses.save(input));
      }
      if (req.method === "PUT" || req.method === "PATCH") {
        if (
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            id,
          )
        )
          return json(res, 400, { error: "Despesa inválida." });
        const data = await body(req);
        const input =
          req.method === "PATCH"
            ? typeof data.archived === "boolean"
              ? { archived: data.archived }
              : null
            : validateExpense(data);
        if (!input || !Number.isInteger(data.version) || data.version < 1)
          return json(res, 400, { error: "Dados inválidos." });
        const result = await expenses.save(input, id, data.version);
        return result
          ? json(res, 200, result)
          : json(res, 409, {
              error:
                "A despesa foi alterada ou já não existe. Atualize a lista antes de editar.",
            });
      }
      return json(res, 405, { error: "Método não permitido." });
    }
    if (
      url.pathname === "/api/revenues" ||
      url.pathname.startsWith("/api/revenues/")
    ) {
      if (!authorized(req))
        return json(res, 401, {
          error: "Sessão expirada. Inicie sessão novamente.",
        });
      if (url.pathname === "/api/revenues" && req.method === "GET") {
        const month = url.searchParams.get("month") || "",
          category = url.searchParams.get("category") || "",
          state = url.searchParams.get("state") || "";
        const page = Number(url.searchParams.get("page") || 1);
        if (
          (month && !/^(20\d{2}|2100)-(0[1-9]|1[0-2])$/.test(month)) ||
          (category && !revenueCategories.includes(category)) ||
          !["", "received", "pending"].includes(state) ||
          !Number.isInteger(page) ||
          page < 1 ||
          page > 100000
        )
          return json(res, 400, { error: "Filtros inválidos." });
        return json(res, 200, {
          ...(await revenues.list({
            month,
            category,
            state,
            page,
            archived: url.searchParams.get("archived") === "true",
          })),
          categories: revenueCategories,
          persistent: !!pool,
        });
      }
      const id = url.pathname.slice("/api/revenues/".length);
      if (req.method === "POST" && url.pathname === "/api/revenues") {
        const input = validateRevenue(await body(req));
        if (!input)
          return json(res, 400, {
            error: "Verifique a descrição, data, categoria e valor da receita.",
          });
        return json(res, 201, await revenues.save(input));
      }
      if (req.method === "PUT" || req.method === "PATCH") {
        if (
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            id,
          )
        )
          return json(res, 400, { error: "Receita inválida." });
        const data = await body(req);
        const input =
          req.method === "PATCH"
            ? typeof data.archived === "boolean"
              ? { archived: data.archived }
              : null
            : validateRevenue(data);
        if (!input || !Number.isInteger(data.version) || data.version < 1)
          return json(res, 400, { error: "Dados inválidos." });
        const result = await revenues.save(input, id, data.version);
        return result
          ? json(res, 200, result)
          : json(res, 409, {
              error:
                "A receita foi alterada ou já não existe. Atualize a lista antes de editar.",
            });
      }
      return json(res, 405, { error: "Método não permitido." });
    }
    if (url.pathname === "/api/pricing" && req.method === "GET")
      return json(res, 200, await getPricing());
    if (url.pathname === "/api/health") {
      if (pool) await pool.query("SELECT 1");
      return json(res, 200, { ok: true, persistent: !!pool });
    }
    if (url.pathname === "/api/login" && req.method === "POST") {
      const secret = process.env.ADMIN_PASSWORD;
      if (!secret || secret.length < 12)
        return json(res, 503, {
          error:
            "Define ADMIN_PASSWORD com pelo menos 12 caracteres no servidor.",
        });
      const ip = req.socket.remoteAddress;
      if (rateLimit(attempts, ip, 15))
        return json(res, 429, {
          error: "Demasiadas tentativas. Aguarde 15 minutos.",
        });
      const input = await body(req);
      const supplied = Buffer.from(String(input.password || ""));
      const expected = Buffer.from(secret);
      if (
        supplied.length !== expected.length ||
        !timingSafeEqual(supplied, expected)
      )
        return json(res, 401, { error: "Palavra-passe incorreta." });
      attempts.delete(ip);
      const now = Date.now();
      for (const [key, until] of sessions)
        if (until < now) sessions.delete(key);
      const token = randomBytes(32).toString("hex");
      sessions.set(token, now + 3600000);
      return json(res, 200, { token });
    }
    if (url.pathname === "/api/logout" && req.method === "POST") {
      sessions.delete(
        (req.headers.authorization || "").replace(/^Bearer /, ""),
      );
      return json(res, 200, { ok: true });
    }
    if (url.pathname === "/api/pricing" && req.method === "PUT") {
      if (!authorized(req))
        return json(res, 401, {
          error: "Sessão expirada. Inicie sessão novamente.",
        });
      const p = await body(req);
      if (!valid(p))
        return json(res, 400, {
          error: "Verifique os preços, margens e número de WhatsApp.",
        });
      const client = pool ? await pool.connect() : null;
      try {
        if (client) {
          await client.query("BEGIN");
          await client.query("LOCK TABLE pricing_versions IN EXCLUSIVE MODE");
        }
        const current = await getPricing(client);
        if (p.version !== current.version) {
          if (client) await client.query("ROLLBACK");
          return json(res, 409, {
            error:
              "Os preços foram alterados noutra sessão. Atualize a página.",
          });
        }
        const next = {
          ...defaults,
          demonstration: p.demonstration,
          whatsapp: p.whatsapp,
          base: p.base,
          installation: p.installation,
          uncertainty: p.uncertainty,
          renovationFactor: p.renovationFactor,
          premiumFactor: p.premiumFactor,
          version: current.version + 1,
          solutions: Object.fromEntries(
            Object.entries(defaults.solutions).map(([k, v]) => [
              k,
              { ...v, price: p.solutions[k].price },
            ]),
          ),
        };
        if (client) {
          await client.query(
            "INSERT INTO pricing_versions(version,configuration) VALUES ($1,$2)",
            [next.version, next],
          );
          await client.query("COMMIT");
        } else {
          localPricing = next;
          localVersions.unshift({
            version: next.version,
            configuration: next,
            created_at: new Date().toISOString(),
          });
        }
        return json(res, 200, next);
      } catch (error) {
        if (client) await client.query("ROLLBACK");
        throw error;
      } finally {
        client?.release();
      }
    }
    if (url.pathname === "/api/simulations" && req.method === "POST") {
      if (rateLimit(requestRates, req.socket.remoteAddress, 100))
        return json(res, 429, {
          error: "Demasiadas simulações. Tente mais tarde.",
        });
      const supplied = await body(req);
      if (!validInput(supplied))
        return json(res, 400, {
          error: "Verifique as características e quantidades do projeto.",
        });
      const input = Object.fromEntries(
        [
          "profile",
          "profession",
          "property",
          "stage",
          "level",
          "area",
          "quantities",
        ].map((k) => [k, supplied[k]]),
      );
      const pricing = await getPricing();
      const result = estimate(input, pricing);
      const record = {
        id: randomUUID(),
        input,
        result,
        pricing_version: pricing.version,
        created_at: new Date().toISOString(),
      };
      if (pool) {
        const inserted = await pool.query(
          "INSERT INTO simulations(id,input,result,pricing_version) VALUES ($1,$2,$3,$4) RETURNING reference_number",
          [record.id, input, result, pricing.version],
        );
        record.reference_number = inserted.rows[0].reference_number;
      } else {
        record.reference_number = ++localReferenceNumber;
        localHistory.unshift(record);
        localHistory.length = Math.min(localHistory.length, 100);
      }
      return json(res, 201, {
        ...withReference(record),
        demonstration: pricing.demonstration,
        whatsapp: pricing.whatsapp,
        persistent: !!pool,
      });
    }
    if (url.pathname === "/api/history" && req.method === "GET") {
      if (!authorized(req))
        return json(res, 401, {
          error: "Sessão expirada. Inicie sessão novamente.",
        });
      const page = Math.max(
        1,
        Math.min(100000, Number(url.searchParams.get("page")) || 1),
      );
      const offset = (Math.floor(page) - 1) * 25;
      if (pool) {
        const [s, p, count] = await Promise.all([
          pool.query(
            "SELECT * FROM simulations ORDER BY created_at DESC LIMIT 25 OFFSET $1",
            [offset],
          ),
          pool.query(
            "SELECT * FROM pricing_versions ORDER BY version DESC LIMIT 25",
          ),
          pool.query("SELECT COUNT(*) FROM simulations"),
        ]);
        return json(res, 200, {
          simulations: s.rows.map(withReference),
          versions: p.rows,
          total: Number(count.rows[0].count),
          persistent: true,
        });
      }
      return json(res, 200, {
        simulations: localHistory.slice(offset, offset + 25).map(withReference),
        versions: localVersions,
        total: localHistory.length,
        persistent: false,
      });
    }
    if (url.pathname.startsWith("/api/"))
      return json(res, 404, { error: "Não encontrado." });
    if (req.method !== "GET" && req.method !== "HEAD")
      return json(res, 405, { error: "Método não permitido." });
    const relative =
      url.pathname === "/"
        ? "index.html"
        : url.pathname === "/admin"
          ? "admin.html"
          : decodeURIComponent(url.pathname).replace(/^\//, "");
    const file = path.resolve(root, "public", relative);
    if (!file.startsWith(path.join(root, "public") + path.sep))
      return json(res, 403, { error: "Acesso negado." });
    const content = await readFile(file);
    res.writeHead(200, {
      "Content-Type": mime[path.extname(file)] || "application/octet-stream",
    });
    res.end(req.method === "HEAD" ? undefined : content);
  } catch (error) {
    if (error.code !== "ENOENT" && !(error instanceof SyntaxError))
      console.error("Falha no pedido:", error.code || error.name);
    json(
      res,
      error.code === "ENOENT" ? 404 : error instanceof SyntaxError ? 400 : 503,
      {
        error:
          error.code === "ENOENT"
            ? "Não encontrado."
            : "Não foi possível concluir o pedido. Tente novamente.",
      },
    );
  }
});
server.listen(Number(process.env.PORT) || 3000, "0.0.0.0", () =>
  console.log(
    `ORYEON em http://localhost:${process.env.PORT || 3000}${pool ? " · PostgreSQL" : " · pré-visualização sem persistência"}`,
  ),
);
