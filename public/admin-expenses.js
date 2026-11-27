const money = (cents) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(
    cents / 100,
  );
const today = () =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Lisbon",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
export function setupExpenses(request) {
  const $ = (s) => document.querySelector(s);
  const form = $("#expense-form"),
    filters = $("#expense-filters");
  let page = 1,
    editing = null,
    generation = 0,
    saving = false;
  filters.elements.month.value = today().slice(0, 7);
  const message = (text) => ($("#expense-status").textContent = text);
  function reset() {
    editing = null;
    form.reset();
    form.elements.expense_date.value = today();
    $("#expense-editor-title").textContent = "Registar despesa";
  }
  reset();
  function edit(row) {
    reset();
    editing = row;
    for (const key of [
      "description",
      "expense_date",
      "category",
      "supplier",
      "project",
      "notes",
    ])
      form.elements[key].value = row[key];
    form.elements.amount.value = (row.amount_cents / 100).toFixed(2);
    form.elements.paid.checked = row.paid;
    $("#expense-editor-title").textContent = "Editar despesa";
    $("#expense-editor").open = true;
    form.elements.description.focus();
  }
  async function load() {
    const current = ++generation;
    const params = new URLSearchParams(new FormData(filters));
    params.set("page", page);
    try {
      const data = await request(`/api/expenses?${params}`);
      if (current !== generation) return;
      if (page > 1 && !data.items.length) {
        page--;
        return load();
      }
      if (!form.elements.category.options.length)
        for (const name of data.categories) {
          form.elements.category.add(new Option(name, name));
          filters.elements.category.add(new Option(name, name));
        }
      $("#expense-total").textContent = money(data.total);
      $("#expense-paid").textContent = money(data.paid);
      $("#expense-pending").textContent = money(data.total - data.paid);
      $("#expense-count").textContent =
        `${data.count} despesas nos filtros selecionados${data.persistent ? "" : " · Pré-visualização: dados temporários"}`;
      $("#expense-page").textContent = `Página ${page}`;
      $("#expense-prev").disabled = page === 1;
      $("#expense-next").disabled = page * 25 >= data.count;
      $("#expense-list").replaceChildren();
      if (!data.items.length)
        $("#expense-list").textContent =
          "Sem despesas para estes filtros. Registe uma despesa ou escolha outro período.";
      for (const row of data.items) {
        const card = document.createElement("article");
        card.className = "expense-row";
        const title = document.createElement("h3");
        title.textContent = row.description;
        const amount = document.createElement("strong");
        amount.textContent = money(row.amount_cents);
        const head = document.createElement("div");
        head.className = "admin-title";
        head.append(title, amount);
        const info = document.createElement("p");
        info.textContent = `${row.expense_date.split("-").reverse().join("/")} · ${row.category} · ${row.paid ? "Pago" : "Pendente"}`;
        card.append(head, info);
        for (const [label, value] of [
          ["Fornecedor", row.supplier],
          ["Projeto", row.project],
          ["Notas", row.notes],
        ])
          if (value) {
            const line = document.createElement("p");
            line.textContent = `${label}: ${value}`;
            card.append(line);
          }
        const actions = document.createElement("div");
        actions.className = "expense-actions";
        const change = document.createElement("button");
        change.type = "button";
        change.className = "text-button";
        change.textContent = "Editar";
        change.addEventListener("click", () => {
          if (!saving) edit(row);
        });
        const archive = document.createElement("button");
        archive.type = "button";
        archive.className = "text-button";
        archive.textContent = row.archived ? "Restaurar" : "Arquivar";
        archive.addEventListener("click", async () => {
          if (saving) return;
          archive.disabled = true;
          try {
            await request(`/api/expenses/${row.id}`, {
              method: "PATCH",
              body: JSON.stringify({
                version: row.version,
                archived: !row.archived,
              }),
            });
            if (editing?.id === row.id) {
              reset();
              $("#expense-editor").open = false;
            }
            message(
              row.archived
                ? "Despesa restaurada."
                : "Despesa arquivada. Pode recuperá-la no filtro Arquivados.",
            );
            await load();
          } catch (error) {
            message(error.message);
          } finally {
            archive.disabled = false;
          }
        });
        actions.append(change, archive);
        card.append(actions);
        $("#expense-list").append(card);
      }
    } catch (error) {
      if (current === generation) message(error.message);
    }
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (saving) return;
    saving = true;
    const button = form.querySelector("button[type=submit]");
    button.disabled = true;
    const data = Object.fromEntries(new FormData(form));
    data.amount_cents = Math.round(Number(data.amount) * 100);
    delete data.amount;
    data.paid = form.elements.paid.checked;
    if (editing) data.version = editing.version;
    try {
      await request(editing ? `/api/expenses/${editing.id}` : "/api/expenses", {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify(data),
      });
      reset();
      $("#expense-editor").open = false;
      message(
        "Despesa guardada. A lista e os totais respeitam os filtros selecionados.",
      );
      await load();
    } catch (error) {
      message(error.message);
    } finally {
      saving = false;
      button.disabled = false;
    }
  });
  $("#expense-cancel").addEventListener("click", () => {
    if (saving) return;
    reset();
    $("#expense-editor").open = false;
  });
  filters.addEventListener("submit", (event) => {
    event.preventDefault();
    page = 1;
    load();
  });
  $("#expense-clear").addEventListener("click", () => {
    filters.elements.month.value = "";
    page = 1;
    load();
  });
  $("#expense-refresh").addEventListener("click", () => load());
  $("#expense-prev").addEventListener("click", () => {
    page--;
    load();
  });
  $("#expense-next").addEventListener("click", () => {
    page++;
    load();
  });
  return {
    load,
    clear() {
      generation++;
      reset();
      $("#expense-editor").open = false;
      $("#expense-list").replaceChildren();
      message("");
    },
  };
}
