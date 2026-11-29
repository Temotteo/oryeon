import { money, proposalTotals } from "./proposal-math.js";
const templates = [
  "Instalações elétricas",
  "ITED",
  "Iluminação interior e exterior",
  "Domótica KNX/GTC",
  "Gestão dinâmica de potência",
  "Segurança eletrónica e videoporteiro",
  "Som ambiente",
  "Fotovoltaico",
];
const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Lisbon" }).format(
    new Date(),
  );
const blankSection = (title = "Nova secção") => ({
  title,
  notes: "",
  optional: false,
  items: [],
});
const blankItem = () => ({
  description: "",
  kind: "material",
  quantity: 1,
  unit: "un.",
  unit_cents: 0,
  vat_bps: 2300,
  vat_included: false,
});
function blank() {
  return {
    title: "Proposta de instalação",
    customer: "",
    customer_email: "",
    customer_phone: "",
    customer_nif: "",
    address: "",
    issuer_nif: "",
    issuer_address: "",
    date: today(),
    valid_until: today(),
    state: "Rascunho",
    intro:
      "Apresentamos a nossa proposta para o fornecimento, instalação e configuração das soluções abaixo.",
    conditions: "",
    sections: [blankSection("Domótica")],
  };
}
const el = (tag, text, cls) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
};
export function setupProposals(request, download) {
  const $ = (s) => document.querySelector(s);
  let record = null,
    model = blank(),
    page = 1,
    dirty = false,
    generation = 0,
    listGeneration = 0;
  const form = $("#proposal-form"),
    sections = $("#proposal-sections"),
    message = $("#proposal-status");
  const say = (text) => (message.textContent = text);
  const button = (label, handler) => {
    const b = el("button", label, "text-button");
    b.type = "button";
    b.addEventListener("click", handler);
    return b;
  };
  const changed = () => {
    dirty = true;
    $("#proposal-pdf").disabled = true;
    $("#proposal-revisions").replaceChildren();
    totals();
  };
  function field(parent, label, value, change, options = {}) {
    const wrap = el("label", undefined, "field");
    wrap.append(el("span", label));
    const input = el(
      options.choices ? "select" : options.multiline ? "textarea" : "input",
    );
    if (options.choices)
      for (const [v, t] of options.choices) {
        const o = el("option", t);
        o.value = v;
        input.append(o);
      }
    else if (!options.multiline) input.type = options.type || "text";
    for (const k of ["min", "max", "step", "maxLength", "required", "rows"])
      if (options[k] !== undefined) input[k] = options[k];
    input.value = value;
    input.addEventListener("input", () => {
      change(input.value);
      changed();
    });
    wrap.append(input);
    parent.append(wrap);
    return input;
  }
  function totals() {
    const t = proposalTotals(model);
    $("#proposal-totals").textContent =
      `Base: ${money(t.net)} · IVA: ${money(t.vat)} · Total: ${money(t.total)}${t.optional ? " · Opções à parte: " + money(t.optional) : ""}`;
  }
  function renderSections() {
    sections.replaceChildren();
    model.sections.forEach((s, index) => {
      const box = el("fieldset", undefined, "proposal-section");
      box.append(el("legend", `Secção ${index + 1}`));
      field(box, "Título da secção", s.title, (v) => (s.title = v), {
        required: true,
        maxLength: 180,
      });
      const checkLabel = el("label", undefined, "check-label"),
        check = el("input");
      check.type = "checkbox";
      check.checked = s.optional;
      check.addEventListener("change", () => {
        s.optional = check.checked;
        changed();
      });
      checkLabel.append(
        check,
        document.createTextNode(" Opção separada (não incluída no total)"),
      );
      box.append(checkLabel);
      const actions = el("div", undefined, "expense-actions");
      if (index > 0)
        actions.append(
          button("Mover para cima", () => {
            [model.sections[index - 1], model.sections[index]] = [
              s,
              model.sections[index - 1],
            ];
            changed();
            renderSections();
          }),
        );
      if (index < model.sections.length - 1)
        actions.append(
          button("Mover para baixo", () => {
            [model.sections[index + 1], model.sections[index]] = [
              s,
              model.sections[index + 1],
            ];
            changed();
            renderSections();
          }),
        );
      actions.append(
        button("Remover secção", () => {
          if (
            !confirm(
              "Remover esta secção e as suas linhas desta edição? As revisões guardadas mantêm-se.",
            )
          )
            return;
          model.sections.splice(index, 1);
          changed();
          renderSections();
        }),
      );
      box.append(actions);
      s.items.forEach((item, i) => {
        const line = el("fieldset", undefined, "proposal-line");
        line.append(el("legend", `Linha ${i + 1}`));
        field(
          line,
          "Descrição",
          item.description,
          (v) => (item.description = v),
          { required: true, maxLength: 800, multiline: true, rows: 2 },
        );
        const grid = el("div", undefined, "proposal-line-grid");
        field(grid, "Tipo", item.kind, (v) => (item.kind = v), {
          choices: [
            ["material", "Material"],
            ["labour", "Mão de obra / serviços"],
          ],
        });
        field(
          grid,
          "Quantidade",
          item.quantity,
          (v) => (item.quantity = Number(v)),
          {
            type: "number",
            min: 0.001,
            max: 100000,
            step: 0.001,
            required: true,
          },
        );
        field(grid, "Unidade", item.unit, (v) => (item.unit = v), {
          required: true,
          maxLength: 20,
        });
        field(
          grid,
          "Preço unitário (€)",
          (item.unit_cents / 100).toFixed(2),
          (v) => (item.unit_cents = Math.round(Number(v) * 100)),
          { type: "number", min: 0, max: 1000000, step: 0.01, required: true },
        );
        field(
          grid,
          "IVA (%)",
          item.vat_bps / 100,
          (v) => (item.vat_bps = Math.round(Number(v) * 100)),
          { type: "number", min: 0, max: 100, step: 0.01, required: true },
        );
        field(
          grid,
          "Base do preço",
          String(item.vat_included),
          (v) => (item.vat_included = v === "true"),
          {
            choices: [
              ["false", "Sem IVA"],
              ["true", "IVA incluído"],
            ],
          },
        );
        line.append(
          grid,
          button("Remover linha", () => {
            s.items.splice(i, 1);
            changed();
            renderSections();
          }),
        );
        box.append(line);
      });
      box.append(
        button("Adicionar linha", () => {
          if (s.items.length >= 100)
            return say("Máximo de 100 linhas por secção.");
          s.items.push(blankItem());
          changed();
          renderSections();
        }),
      );
      field(
        box,
        "Âmbito, exclusões e condições da secção",
        s.notes,
        (v) => (s.notes = v),
        { multiline: true, rows: 3, maxLength: 4000 },
      );
      sections.append(box);
    });
    totals();
  }
  function render() {
    $("#proposal-reference").textContent = record
      ? `${record.reference} · Revisão ${record.version}`
      : "Nova proposta ORYEON";
    for (const input of form.querySelectorAll("[data-proposal-field]"))
      input.value = model[input.dataset.proposalField];
    renderSections();
    $("#proposal-pdf").disabled = !record || dirty;
    $("#proposal-duplicate").disabled = !record;
    $("#proposal-revisions").replaceChildren();
  }
  function mayDiscard() {
    return !dirty || confirm("Descartar as alterações ainda não guardadas?");
  }
  async function open(id) {
    if (!mayDiscard()) return;
    try {
      const current = ++generation;
      const next = await request(`/api/proposals/${id}`);
      if (current !== generation) return;
      record = next;
      model = structuredClone(next.document);
      dirty = false;
      render();
      say("Proposta aberta para edição.");
      form.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) {
      say(e.message);
    }
  }
  async function load() {
    const current = ++listGeneration;
    try {
      const data = await request(
        `/api/proposals?page=${page}&search=${encodeURIComponent($("#proposal-search").value)}`,
      );
      if (current !== listGeneration) return;
      $("#proposal-list-info").textContent =
        `${data.count} propostas · ${data.persistent ? "Guardadas em PostgreSQL" : "Pré-visualização: dados temporários"} · Página ${page}`;
      const list = $("#proposal-list");
      list.replaceChildren();
      for (const row of data.items) {
        const card = el("article", undefined, "expense-row");
        card.append(
          el("h3", `${row.reference} · ${row.document.customer}`),
          el(
            "p",
            `${row.document.title} · ${row.document.state} · ${money(row.totals.total)} com IVA`,
          ),
          button("Abrir proposta", () => open(row.id)),
        );
        list.append(card);
      }
      if (!data.items.length)
        list.append(el("p", "Ainda não existem propostas para esta pesquisa."));
      $("#proposal-prev").disabled = page === 1;
      $("#proposal-next").disabled = page * 20 >= data.count;
    } catch (e) {
      say(e.message);
    }
  }
  for (const input of form.querySelectorAll("[data-proposal-field]"))
    input.addEventListener("input", () => {
      model[input.dataset.proposalField] = input.value;
      changed();
    });
  $("#proposal-new").addEventListener("click", () => {
    if (!mayDiscard()) return;
    generation++;
    record = null;
    model = blank();
    dirty = false;
    render();
    say("Nova proposta. Adicione o cliente e as secções.");
  });
  $("#proposal-template").addEventListener("click", () => {
    if (
      !confirm(
        "Substituir as secções desta edição pelo modelo de especialidades, sem valores?",
      )
    )
      return;
    model.sections = templates.map(blankSection);
    changed();
    renderSections();
  });
  $("#proposal-add-section").addEventListener("click", () => {
    if (model.sections.length >= 30) return say("Máximo de 30 secções.");
    model.sections.push(blankSection());
    changed();
    renderSections();
  });
  $("#proposal-duplicate").addEventListener("click", () => {
    record = null;
    model.state = "Rascunho";
    dirty = true;
    render();
    say("Cópia preparada. Guarde para obter uma nova referência.");
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const save = $("#proposal-save");
    save.disabled = true;
    form.inert = true;
    const current = ++generation;
    try {
      const next = await request(
        record ? `/api/proposals/${record.id}` : "/api/proposals",
        {
          method: record ? "PUT" : "POST",
          body: JSON.stringify({
            ...model,
            ...(record ? { version: record.version } : {}),
          }),
        },
      );
      if (current !== generation) return;
      record = next;
      model = structuredClone(next.document);
      dirty = false;
      render();
      say(
        `${next.reference} guardada. Revisão ${next.version}. Pode descarregar o PDF para enviar ao cliente.`,
      );
      await load();
    } catch (e) {
      say(e.message);
    } finally {
      save.disabled = false;
      form.inert = false;
    }
  });
  $("#proposal-pdf").addEventListener("click", async () => {
    if (!record || dirty) return;
    try {
      await download(
        `/api/proposals/${record.id}/pdf?version=${record.version}`,
        `${record.reference}-v${record.version}.pdf`,
      );
      say("PDF descarregado. Anexe-o ao email ou WhatsApp do cliente.");
    } catch (e) {
      say(e.message);
    }
  });
  $("#proposal-history").addEventListener("click", async () => {
    if (!record) return say("Guarde primeiro a proposta.");
    if (dirty)
      return say("Guarde as alterações antes de consultar as revisões.");
    try {
      const id = record.id,
        current = generation;
      const data = await request(`/api/proposals/${id}/revisions`);
      if (current !== generation || record?.id !== id || dirty) return;
      const target = $("#proposal-revisions");
      target.replaceChildren();
      for (const revision of data.items)
        target.append(
          button(`Descarregar revisão ${revision.version}`, () =>
            download(
              `/api/proposals/${id}/pdf?version=${revision.version}`,
              `${record.reference}-v${revision.version}.pdf`,
            ).catch((e) => say(e.message)),
          ),
        );
    } catch (e) {
      say(e.message);
    }
  });
  $("#proposal-search-form").addEventListener("submit", (event) => {
    event.preventDefault();
    page = 1;
    load();
  });
  $("#proposal-prev").addEventListener("click", () => {
    page--;
    load();
  });
  $("#proposal-next").addEventListener("click", () => {
    page++;
    load();
  });
  window.addEventListener("beforeunload", (event) => {
    if (dirty) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  function clear() {
    generation++;
    listGeneration++;
    record = null;
    model = blank();
    dirty = false;
    page = 1;
    render();
    $("#proposal-list").replaceChildren();
    $("#proposal-list-info").textContent = "";
    $("#proposal-search").value = "";
    say("");
  }
  render();
  return { load, clear };
}
