import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
test("simulação, autenticação, preços e histórico", async (t) => {
  const password = randomBytes(24).toString("hex");
  const child = spawn(process.execPath, ["server.mjs"], {
    env: {
      ...process.env,
      PORT: "3099",
      NODE_ENV: "test",
      DATABASE_URL: "",
      ADMIN_PASSWORD: password,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => child.kill());
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => reject(new Error("Servidor não iniciou")),
      10000,
    );
    child.stdout.on("data", () => {
      clearTimeout(timeout);
      resolve();
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      clearTimeout(timeout);
      reject(new Error(`Servidor terminou: ${code}`));
    });
  });
  const api = async (route, method = "GET", data, token) =>
    fetch(`http://localhost:3099${route}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
  assert.equal((await api("/")).status, 200);
  assert.equal((await api("/api/history")).status, 401);
  assert.equal((await api("/api/expenses")).status, 401);
  assert.equal((await api("/api/revenues")).status, 401);
  assert.equal((await api("/api/revenues", "POST", {})).status, 401);
  assert.equal((await api("/api/finance/monthly?month=2026-11")).status, 401);
  assert.equal((await api("/api/expenses", "POST", {})).status, 401);
  assert.equal((await api("/api/pricing", "PUT", {})).status, 401);
  assert.equal(
    (await api("/api/login", "POST", { password: "wrong-password" })).status,
    401,
  );
  const login = await (await api("/api/login", "POST", { password })).json();
  assert.ok(login.token);
  const config = await (await api("/api/pricing")).json();
  const input = {
    profile: "Um cliente",
    profession: "Arquitetura",
    property: "Moradia",
    stage: "new",
    area: 120,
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
  const response = await api("/api/simulations", "POST", input);
  assert.equal(response.status, 201);
  const first = await response.json();
  assert.equal(first.reference, "OR0001");
  assert.equal(first.result.min, 4050);
  assert.equal(
    (
      await api("/api/simulations", "POST", {
        ...input,
        quantities: { ...input.quantities, lighting: -1 },
      })
    ).status,
    400,
  );
  assert.equal(
    (
      await api("/api/simulations", "POST", {
        ...input,
        quantities: { ...input.quantities, lighting: 1.5 },
      })
    ).status,
    400,
  );
  config.base = 1650;
  const saved = await api("/api/pricing", "PUT", config, login.token);
  assert.equal(saved.status, 200);
  assert.equal(
    (await api("/api/pricing", "PUT", config, login.token)).status,
    409,
  );
  const second = await (await api("/api/simulations", "POST", input)).json();
  assert.equal(second.reference, "OR0002");
  assert.ok(second.result.min > first.result.min);
  const history = await (
    await api("/api/history", "GET", undefined, login.token)
  ).json();
  assert.equal(history.total, 2);
  assert.equal(history.simulations[1].reference, first.reference);
  assert.equal(history.simulations[1].result.min, first.result.min);
  assert.equal(history.versions.length, 1);
  const concurrent = await Promise.all(
    Array.from({ length: 5 }, async () =>
      (await api("/api/simulations", "POST", input)).json(),
    ),
  );
  assert.equal(new Set(concurrent.map((record) => record.reference)).size, 5);
  assert.ok(
    concurrent.every((record) => /^OR000[3-7]$/.test(record.reference)),
  );
  assert.equal((await api("/pricing.json")).status, 404);
  const expense = {
    description: "Alojamento",
    category: "Software e alojamento",
    expense_date: "2026-11-27",
    amount_cents: 725,
    supplier: "Render",
    project: "",
    notes: "",
    paid: true,
  };
  const createdResponse = await api(
    "/api/expenses",
    "POST",
    expense,
    login.token,
  );
  assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json();
  assert.equal(
    (
      await api(`/api/expenses/${created.id}`, "PUT", {
        ...expense,
        version: 1,
      })
    ).status,
    401,
  );
  assert.equal(
    (
      await api(
        "/api/expenses",
        "POST",
        { ...expense, amount_cents: -1 },
        login.token,
      )
    ).status,
    400,
  );
  const expenseList = await (
    await api("/api/expenses?month=2026-11", "GET", undefined, login.token)
  ).json();
  assert.equal(expenseList.total, 725);
  assert.equal(expenseList.paid, 725);
  assert.equal(
    (await api("/api/expenses?month=bad", "GET", undefined, login.token))
      .status,
    400,
  );
  assert.equal(
    (
      await api(
        `/api/expenses/${created.id}`,
        "PUT",
        { ...expense, amount_cents: 800, version: 1 },
        login.token,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await api(
        `/api/expenses/${created.id}`,
        "PUT",
        { ...expense, version: 1 },
        login.token,
      )
    ).status,
    409,
  );
  assert.equal(
    (
      await api(
        `/api/expenses/${created.id}`,
        "PATCH",
        { archived: true, version: 2 },
        login.token,
      )
    ).status,
    200,
  );
  const archivedList = await (
    await api("/api/expenses?archived=true", "GET", undefined, login.token)
  ).json();
  assert.equal(archivedList.items[0].id, created.id);
  assert.equal(archivedList.total, 800);
  const income = {
    description: "Instalação",
    category: "Instalações",
    revenue_date: "2026-11-27",
    amount_cents: 12345,
    customer: "Cliente",
    project: "OR0001",
    notes: "",
    received: true,
  };
  const incomeResponse = await api(
    "/api/revenues",
    "POST",
    income,
    login.token,
  );
  assert.equal(incomeResponse.status, 201);
  const revenue = await incomeResponse.json();
  assert.equal(
    (await api(`/api/revenues/${revenue.id}`, "PUT", { ...income, version: 1 }))
      .status,
    401,
  );
  assert.equal(
    (
      await api(
        "/api/revenues",
        "POST",
        { ...income, revenue_date: "2026-02-30" },
        login.token,
      )
    ).status,
    400,
  );
  assert.equal(
    (await api("/api/revenues?state=paid", "GET", undefined, login.token))
      .status,
    400,
  );
  const revenueList = await (
    await api("/api/revenues?state=received", "GET", undefined, login.token)
  ).json();
  assert.equal(revenueList.received, 12345);
  assert.ok(revenueList.categories.includes("Instalações"));
  let balance = await (
    await api(
      "/api/finance/monthly?month=2026-11",
      "GET",
      undefined,
      login.token,
    )
  ).json();
  assert.equal(balance.balance, 12345);
  assert.equal(balance.expenses, 0);
  assert.equal(
    (
      await api(
        "/api/finance/monthly?month=2026-13",
        "GET",
        undefined,
        login.token,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await api(
        `/api/revenues/${revenue.id}`,
        "PUT",
        { ...income, received: false, version: 1 },
        login.token,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await api(
        `/api/revenues/${revenue.id}`,
        "PUT",
        { ...income, version: 1 },
        login.token,
      )
    ).status,
    409,
  );
  balance = await (
    await api(
      "/api/finance/monthly?month=2026-11",
      "GET",
      undefined,
      login.token,
    )
  ).json();
  assert.equal(balance.settled_balance, 0);
  assert.equal(balance.pending_revenues, 12345);
  assert.equal(
    (
      await api(
        `/api/revenues/${revenue.id}`,
        "PATCH",
        { archived: true, version: 2 },
        login.token,
      )
    ).status,
    200,
  );
  balance = await (
    await api(
      "/api/finance/monthly?month=2026-11",
      "GET",
      undefined,
      login.token,
    )
  ).json();
  assert.equal(balance.balance, 0);
  assert.equal(
    (
      await api(
        `/api/revenues/${revenue.id}`,
        "PATCH",
        { archived: false, version: 3 },
        login.token,
      )
    ).status,
    200,
  );
  assert.equal(
    (await api("/api/finance/evolution?end=2026-11&months=6")).status,
    401,
  );
  assert.equal(
    (
      await api(
        "/api/finance/evolution?end=2026-11&months=999",
        "GET",
        undefined,
        login.token,
      )
    ).status,
    400,
  );
  assert.equal(
    (
      await api(
        "/api/finance/evolution?end=invalid",
        "GET",
        undefined,
        login.token,
      )
    ).status,
    400,
  );
  const trend = await (
    await api(
      "/api/finance/evolution?end=2026-11&months=6",
      "GET",
      undefined,
      login.token,
    )
  ).json();
  assert.equal(trend.items.length, 6);
  assert.equal(trend.items[0].balance, 0);
  assert.equal(trend.items[5].revenues, 12345);
  assert.equal(trend.items[5].settled_balance, 0);
  await api("/api/logout", "POST", {}, login.token);
  assert.equal(
    (await api("/api/history", "GET", undefined, login.token)).status,
    401,
  );
});
