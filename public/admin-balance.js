import { setupCharts } from "./admin-charts.js";
const money = (cents) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(
    cents / 100,
  );
export function setupBalance(request) {
  const $ = (s) => document.querySelector(s),
    form = $("#balance-filter");
  form.elements.month.value = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Lisbon",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
  let generation = 0;
  const charts = setupCharts(request, () => form.elements.month.value);
  const fields = {
    revenues: "revenues",
    expenses: "expenses",
    total: "balance",
    received: "received",
    paid: "paid",
    settled: "settled_balance",
  };
  function clear() {
    generation++;
    charts.clear();
    for (const key of Object.keys(fields)) {
      $(`#balance-${key}`).textContent = "—";
      $(`#balance-${key}`).classList.remove("negative");
    }
    $("#balance-pending").textContent = "";
    $("#balance-status").textContent = "";
  }
  async function load() {
    clear();
    const current = generation;
    if (!form.reportValidity()) return;
    $("#balance-status").textContent = "A atualizar o resumo…";
    try {
      const data = await request(
        `/api/finance/monthly?month=${encodeURIComponent(form.elements.month.value)}`,
      );
      if (current !== generation) return;
      for (const [key, field] of Object.entries(fields)) {
        $(`#balance-${key}`).textContent = money(data[field]);
        $(`#balance-${key}`).classList.toggle("negative", data[field] < 0);
      }
      $("#balance-pending").textContent =
        `Por receber: ${money(data.pending_revenues)} · Por pagar: ${money(data.pending_expenses)}`;
      $("#balance-status").textContent = data.persistent
        ? "Resumo atualizado."
        : "Pré-visualização: dados temporários.";
      await charts.load();
    } catch (error) {
      if (current === generation)
        $("#balance-status").textContent = error.message;
    }
  }
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    load();
  });
  return { load, clear };
}
