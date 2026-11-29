import { setupProposals } from "./admin-proposals.js";
import { euros } from "./estimate.js";
import { setupExpenses } from "./admin-expenses.js";
import { setupRevenues } from "./admin-revenues.js";
import { setupBalance } from "./admin-balance.js";
const $ = (s) => document.querySelector(s);
let token = "",
  pricing,
  page = 1;
async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });
  if (options.download && response.ok) {
    const blob = await response.blob(),
      href = URL.createObjectURL(blob),
      a = document.createElement("a");
    a.href = href;
    a.download = options.download;
    a.click();
    setTimeout(() => URL.revokeObjectURL(href), 60000);
    return;
  }
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) {
      token = "";
      expenseArea.clear();
      revenueArea.clear();
      balanceArea.clear();
      proposalArea.clear();
      $("#dashboard").hidden = true;
      $("#login").hidden = false;
      $("#logout").hidden = true;
    }
    throw new Error(data.error || "Falha no pedido.");
  }
  return data;
}
function status(message) {
  $("#status").textContent = message;
}
const expenseArea = setupExpenses(request);
const revenueArea = setupRevenues(request);
const balanceArea = setupBalance(request);
const proposalArea = setupProposals(request, (url, filename) =>
  request(url, { download: filename }),
);
document.querySelectorAll("[data-admin-target]").forEach((button) =>
  button.addEventListener("click", () => {
    document
      .querySelectorAll("[data-admin-panel]")
      .forEach(
        (panel) =>
          (panel.hidden =
            panel.dataset.adminPanel !== button.dataset.adminTarget),
      );
    document
      .querySelectorAll("[data-admin-target]")
      .forEach((item) =>
        item.setAttribute("aria-pressed", String(item === button)),
      );
    if (button.dataset.adminTarget === "proposals") proposalArea.load();
    if (button.dataset.adminTarget === "expenses") expenseArea.load();
    if (button.dataset.adminTarget === "revenues") revenueArea.load();
    if (button.dataset.adminTarget === "balance") balanceArea.load();
  }),
);
function fill() {
  const form = $("#pricing-form");
  $("#price-fields").replaceChildren();
  for (const [key, item] of Object.entries(pricing.solutions)) {
    const label = document.createElement("label");
    label.className = "field";
    label.textContent = `${item.name} (€ / ${item.unit})`;
    const input = document.createElement("input");
    Object.assign(input, {
      type: "number",
      name: key,
      min: "0",
      max: "100000",
      step: "0.01",
      required: true,
      value: item.price,
    });
    label.append(input);
    $("#price-fields").append(label);
  }
  for (const key of ["base", "renovationFactor", "premiumFactor", "whatsapp"])
    form.elements[key].value = pricing[key];
  for (const key of ["installation", "uncertainty"])
    form.elements[key].value = Math.round(pricing[key] * 10000) / 100;
  form.elements.demonstration.checked = pricing.demonstration;
}
function detail(title, lines) {
  const el = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = title;
  el.append(summary);
  for (const line of lines) {
    const p = document.createElement("p");
    p.textContent = line;
    el.append(p);
  }
  return el;
}
async function history() {
  const data = await request(`/api/history?page=${page}`);
  $("#history-info").textContent =
    `${data.total} simulações${data.persistent ? " · Guardadas em PostgreSQL" : " · Pré-visualização: dados temporários, sem PostgreSQL"}`;
  $("#history").replaceChildren();
  for (const row of data.simulations) {
    const input = row.input;
    $("#history").append(
      detail(
        `${row.reference || row.id} · ${new Date(row.created_at).toLocaleString("pt-PT")} · ${input.property} · ${euros(row.result.min)} – ${euros(row.result.max)}`,
        [
          `Referência: ${row.reference || row.id}`,
          `Identificador interno / referência anterior: ${row.id}`,
          `${input.profile}${input.profession ? " · " + input.profession : ""} · ${input.area} m² · ${input.stage === "new" ? "Construção / remodelação integral" : "Casa existente"} · ${input.level === "premium" ? "Personalizado" : "Essencial"}`,
          `Tabela v${row.pricing_version} · Sem IVA`,
          ...row.result.items.map(
            (item) => `${item.name}: ${item.quantity} · ${euros(item.total)}`,
          ),
          `Instalação: ${euros(row.result.installation)} · Integração: ${euros(row.result.base)}`,
        ],
      ),
    );
  }
  if (!data.simulations.length)
    $("#history").textContent = "Ainda não há simulações nesta página.";
  $("#prev-page").disabled = page <= 1;
  $("#next-page").disabled = page * 25 >= data.total;
  $("#page-label").textContent = `Página ${page}`;
  $("#versions").replaceChildren();
  for (const version of data.versions) {
    const c = version.configuration;
    $("#versions").append(
      detail(
        `Versão ${version.version} · ${new Date(version.created_at).toLocaleString("pt-PT")}`,
        [
          ...Object.values(c.solutions).map(
            (item) => `${item.name}: ${euros(item.price)}`,
          ),
          `Integração: ${euros(c.base)} · Instalação: ${Math.round(c.installation * 100)}% · Amplitude: ±${Math.round(c.uncertainty * 100)}%`,
          `Casa existente: ×${c.renovationFactor} · Personalização: ×${c.premiumFactor}`,
          `WhatsApp: ${c.whatsapp} · ${c.demonstration ? "Demonstrativo" : "Validado"}`,
        ],
      ),
    );
  }
}
$("#login").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector("button");
  button.disabled = true;
  try {
    const result = await request("/api/login", {
      method: "POST",
      body: JSON.stringify({
        password: event.currentTarget.elements.password.value,
      }),
    });
    token = result.token;
    $("#login").reset();
    pricing = await request("/api/pricing");
    fill();
    await history();
    $("#login").hidden = true;
    $("#dashboard").hidden = false;
    $("#logout").hidden = false;
    if (!document.querySelector('[data-admin-panel="expenses"]').hidden)
      await expenseArea.load();
    if (!document.querySelector('[data-admin-panel="revenues"]').hidden)
      await revenueArea.load();
    if (!document.querySelector('[data-admin-panel="balance"]').hidden)
      await balanceArea.load();
    if (!document.querySelector('[data-admin-panel="proposals"]').hidden)
      await proposalArea.load();
    status("Sessão iniciada. As alterações de preços ficam registadas.");
  } catch (error) {
    status(error.message);
  } finally {
    button.disabled = false;
  }
});
$("#pricing-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  const updated = structuredClone(pricing);
  for (const key of Object.keys(pricing.solutions))
    updated.solutions[key].price = Number(form.elements[key].value);
  for (const key of ["base", "renovationFactor", "premiumFactor"])
    updated[key] = Number(form.elements[key].value);
  for (const key of ["installation", "uncertainty"])
    updated[key] = Number(form.elements[key].value) / 100;
  updated.whatsapp = form.elements.whatsapp.value;
  updated.demonstration = form.elements.demonstration.checked;
  try {
    pricing = await request("/api/pricing", {
      method: "PUT",
      body: JSON.stringify(updated),
    });
    fill();
    status(
      `Preços guardados. Versão ${pricing.version} já disponível no simulador.`,
    );
    await history();
  } catch (error) {
    status(error.message);
  } finally {
    button.disabled = false;
  }
});
$("#logout").addEventListener("click", async () => {
  try {
    await request("/api/logout", { method: "POST" });
  } finally {
    token = "";
    expenseArea.clear();
    revenueArea.clear();
    balanceArea.clear();
    proposalArea.clear();
    $("#dashboard").hidden = true;
    $("#login").hidden = false;
    $("#logout").hidden = true;
    status("Sessão terminada.");
  }
});
$("#refresh").addEventListener("click", () =>
  history().catch((error) => status(error.message)),
);
$("#prev-page").addEventListener("click", () => {
  page--;
  history().catch((error) => status(error.message));
});
$("#next-page").addEventListener("click", () => {
  page++;
  history().catch((error) => status(error.message));
});
