import { euros } from "./estimate.js";
const $ = (selector) => document.querySelector(selector);
const form = $("#sim-form");
form.noValidate = true;
let pricing,
  step = 0,
  lastArea = 0,
  summary = "";
$("#year").textContent = new Date().getFullYear();
$("#privacy-open").addEventListener("click", () => $("#privacy").showModal());
$("#privacy-close").addEventListener("click", () => $("#privacy").close());
function showStep(value) {
  step = value;
  document
    .querySelectorAll("[data-panel]")
    .forEach((el) => (el.hidden = Number(el.dataset.panel) !== step));
  document.querySelectorAll("[data-step]").forEach((el) => {
    el.classList.toggle("active", Number(el.dataset.step) === step);
    if (Number(el.dataset.step) === step)
      el.setAttribute("aria-current", "step");
    else el.removeAttribute("aria-current");
  });
  $("#previous").hidden = step === 0;
  $("#next").hidden = step === 2;
  $("#form-footnote").hidden = step > 0;
  $("#next").replaceChildren(
    document.createTextNode(
      step === 0 ? "Personalizar soluções" : "Ver o meu investimento",
    ),
  );
  $("#form-error").textContent = "";
  const heading = $(`[data-panel="${step}"] h3`);
  heading.tabIndex = -1;
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ behavior: "smooth", block: "start" });
}
function updateProfile() {
  $("#professional-field").hidden =
    form.elements.profile.value !== "Um cliente";
}
form.elements.profile.forEach((el) =>
  el.addEventListener("change", updateProfile),
);
$("#professional-start").addEventListener("click", () => {
  form.elements.profile.value = "Um cliente";
  updateProfile();
  showStep(0);
  $("#simulador").scrollIntoView({ behavior: "smooth" });
});
$("#area").addEventListener("input", () => {
  $("#area-output").textContent = `${$("#area").value} m²`;
});
function suggestedQuantities() {
  const area = Number($("#area").value);
  if (area === lastArea) return;
  lastArea = area;
  const counts = {
    lighting: Math.ceil(area / 12),
    blinds: Math.ceil(area / 20),
    climate: Math.ceil(area / 35),
    security: Math.ceil(area / 30),
    audio: Math.ceil(area / 40),
    energy: 1,
  };
  for (const key of Object.keys(pricing.solutions))
    $(`#qty-${key}`).value = counts[key];
}
function getInput() {
  const data = new FormData(form);
  return {
    profile: data.get("profile"),
    profession:
      data.get("profile") === "Um cliente" ? data.get("profession") : "",
    property: data.get("property"),
    stage: data.get("stage"),
    area: Number(data.get("area")),
    level: data.get("level"),
    quantities: Object.fromEntries(
      Object.keys(pricing.solutions).map((key) => [
        key,
        $(`#enable-${key}`).checked ? Number($(`#qty-${key}`).value) : 0,
      ]),
    ),
  };
}
function renderResult(record) {
  const { result, input } = record;
  $("#result-range").textContent =
    `${euros(result.min)} – ${euros(result.max)}`;
  $("#demo-notice").textContent = record.demonstration
    ? "Valores demonstrativos. A tabela de preços aguarda validação da ORYEON."
    : "Estimativa indicativa, sujeita a avaliação técnica.";
  $("#result-details").replaceChildren();
  for (const item of [
    ...result.items.map((i) => ({
      label: `${i.name} × ${i.quantity}`,
      total: i.total,
    })),
    { label: "Instalação e configuração", total: result.installation },
    { label: "Integração e arranque", total: result.base },
  ]) {
    const row = document.createElement("div");
    row.className = "breakdown";
    const label = document.createElement("span");
    label.textContent = item.label;
    const amount = document.createElement("span");
    amount.textContent = euros(item.total);
    row.append(label, amount);
    $("#result-details").append(row);
  }
  summary = `Olá, ORYEON! Gostaria de falar sobre este projeto.\n\nReferência: ${record.id}\nPerfil: ${input.profile}${input.profession ? " · " + input.profession : ""}\nImóvel: ${input.property} · ${input.area} m²\nFase: ${input.stage === "new" ? "Construção / remodelação integral" : "Casa existente"}\nNível: ${input.level === "premium" ? "Personalizado" : "Essencial"}\n\n${result.items.map((i) => `${i.name}: ${i.quantity}`).join("\n")}\n\nIntervalo indicativo: ${euros(result.min)} – ${euros(result.max)} (sem IVA).\nTabela de preços: v${record.pricing_version}. ${record.demonstration ? "Valores demonstrativos. " : ""}Sujeito a avaliação técnica. Exclui obras civis, equipamentos de climatização, luminárias, estores e cortinas.`;
  $("#whatsapp-result").href =
    `https://wa.me/${record.whatsapp}?text=${encodeURIComponent(summary)}`;
}
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const panel = document.querySelector(`[data-panel="${step}"]`);
  for (const control of panel.querySelectorAll("input, select")) {
    if (!control.disabled && !control.reportValidity()) return;
  }
  if (step === 0) {
    suggestedQuantities();
    showStep(1);
    return;
  }
  if (step !== 1) return;
  const input = getInput();
  if (!Object.values(input.quantities).some((v) => v > 0)) {
    $("#form-error").textContent = "Escolha pelo menos uma solução.";
    return;
  }
  $("#next").disabled = true;
  $("#form-error").textContent = "";
  try {
    const response = await fetch("/api/simulations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    const record = await response.json();
    if (!response.ok) throw new Error(record.error);
    renderResult(record);
    showStep(2);
  } catch (error) {
    $("#form-error").textContent =
      error.message || "Não foi possível calcular. Tente novamente.";
  } finally {
    $("#next").disabled = false;
  }
});
$("#previous").addEventListener("click", () => showStep(step - 1));
$("#download-summary").addEventListener("click", () => {
  const url = URL.createObjectURL(
    new Blob([summary], { type: "text/plain;charset=utf-8" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "oryeon-o-meu-projeto.txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
async function init() {
  try {
    const response = await fetch("/api/pricing");
    if (!response.ok) throw new Error();
    pricing = await response.json();
    for (const [key, item] of Object.entries(pricing.solutions)) {
      const row = document.createElement("div");
      row.className = "solution-row";
      const label = document.createElement("label");
      const check = document.createElement("input");
      check.type = "checkbox";
      check.id = `enable-${key}`;
      check.checked = ["lighting", "blinds", "climate"].includes(key);
      label.append(check, document.createTextNode(item.name));
      const quantity = document.createElement("label");
      quantity.className = "quantity-field";
      const unit = document.createElement("span");
      unit.textContent = item.unit;
      const number = document.createElement("input");
      number.type = "number";
      number.id = `qty-${key}`;
      number.min = "1";
      number.max = "100";
      number.step = "1";
      number.required = true;
      number.value = "1";
      number.disabled = !check.checked;
      number.setAttribute(
        "aria-label",
        `Quantidade de ${item.name.toLowerCase()}`,
      );
      check.addEventListener(
        "change",
        () => (number.disabled = !check.checked),
      );
      quantity.append(unit, number);
      row.append(label, quantity);
      $("#solution-inputs").append(row);
    }
    suggestedQuantities();
    $("#contact-whatsapp").href = `https://wa.me/${pricing.whatsapp}`;
    $("#loading").hidden = true;
    form.hidden = false;
  } catch {
    $("#loading").textContent =
      "Não foi possível carregar o simulador. Atualize a página ou fale connosco pelo WhatsApp.";
  }
}
init();
