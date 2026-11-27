const euro = (cents) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(
    cents / 100,
  );
const axisEuro = (cents) =>
  new Intl.NumberFormat("pt-PT", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(cents / 100) + " €";
const monthLabel = (month) => `${month.slice(5)}/${month.slice(2, 4)}`;
export function chartSeries(items, mode) {
  return items.map((row) => ({
    month: row.month,
    income: mode === "settled" ? row.received : row.revenues,
    cost: mode === "settled" ? row.paid : row.expenses,
    balance: mode === "settled" ? row.settled_balance : row.balance,
  }));
}
function svgElement(tag, attrs = {}, text) {
  const element = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs))
    element.setAttribute(key, String(value));
  if (text !== undefined) element.textContent = text;
  return element;
}
function frame(series, title, min, max) {
  const width = Math.max(640, series.length * 62 + 90),
    left = 82,
    right = width - 20,
    top = 24,
    bottom = 220;
  const svg = svgElement("svg", {
    viewBox: `0 0 ${width} 270`,
    role: "img",
    "aria-label": title,
  });
  svg.append(svgElement("title", {}, title));
  const y = (value) => bottom - ((value - min) / (max - min)) * (bottom - top);
  for (let i = 0; i <= 4; i++) {
    const value = min + ((max - min) * i) / 4;
    svg.append(
      svgElement("line", {
        x1: left,
        x2: right,
        y1: y(value),
        y2: y(value),
        class: "chart-grid",
      }),
      svgElement(
        "text",
        {
          x: left - 10,
          y: y(value) + 5,
          "text-anchor": "end",
          class: "chart-axis",
        },
        axisEuro(value),
      ),
    );
  }
  svg.append(
    svgElement("line", {
      x1: left,
      x2: right,
      y1: y(0),
      y2: y(0),
      class: "chart-zero",
    }),
  );
  const step = (right - left) / series.length,
    x = (i) => left + step * (i + 0.5);
  series.forEach((row, i) =>
    svg.append(
      svgElement(
        "text",
        { x: x(i), y: 246, "text-anchor": "middle", class: "chart-axis" },
        monthLabel(row.month),
      ),
    ),
  );
  return { svg, x, y, step };
}
export function renderCharts(items, mode) {
  const series = chartSeries(items, mode),
    comparison = document.querySelector("#trend-comparison"),
    balance = document.querySelector("#trend-balance");
  comparison.replaceChildren();
  balance.replaceChildren();
  if (!series.length) return;
  const max =
    Math.max(100, ...series.flatMap((row) => [row.income, row.cost])) * 1.12;
  const bars = frame(
    series,
    "Receitas e gastos por mês, em euros. Valores exatos na tabela abaixo.",
    0,
    max,
  );
  series.forEach((row, i) => {
    const barWidth = Math.min(19, bars.step * 0.28);
    for (const [key, offset, label, css] of [
      ["income", -barWidth - 2, "Receitas", "chart-income"],
      ["cost", 2, "Gastos", "chart-expense"],
    ]) {
      const bar = svgElement("rect", {
        x: bars.x(i) + offset,
        y: bars.y(row[key]),
        width: barWidth,
        height: bars.y(0) - bars.y(row[key]),
        rx: 2,
        class: css,
      });
      bar.append(
        svgElement(
          "title",
          {},
          `${monthLabel(row.month)} · ${label}: ${euro(row[key])}`,
        ),
      );
      bars.svg.append(bar);
    }
  });
  comparison.append(bars.svg);
  let low = Math.min(0, ...series.map((row) => row.balance)),
    high = Math.max(0, ...series.map((row) => row.balance));
  if (low === high) high = 100;
  else {
    if (low < 0) low *= 1.12;
    if (high > 0) high *= 1.12;
  }
  const line = frame(
    series,
    "Saldo de cada mês, em euros. A linha de zero separa saldos positivos e negativos.",
    low,
    high,
  );
  line.svg.append(
    svgElement("polyline", {
      points: series
        .map((row, i) => `${line.x(i)},${line.y(row.balance)}`)
        .join(" "),
      class: "chart-balance-line",
    }),
  );
  series.forEach((row, i) => {
    const dot = svgElement("circle", {
      cx: line.x(i),
      cy: line.y(row.balance),
      r: 5,
      class: row.balance < 0 ? "chart-negative" : "chart-positive",
    });
    dot.append(
      svgElement(
        "title",
        {},
        `${monthLabel(row.month)} · Saldo: ${euro(row.balance)}`,
      ),
    );
    line.svg.append(dot);
  });
  balance.append(line.svg);
  const body = document.querySelector("#trend-table");
  body.replaceChildren();
  for (const row of series) {
    const tr = document.createElement("tr");
    for (const [index, value] of [
      monthLabel(row.month),
      euro(row.income),
      euro(row.cost),
      euro(row.balance),
    ].entries()) {
      const cell = document.createElement(index === 0 ? "th" : "td");
      if (index === 0) cell.scope = "row";
      cell.textContent = value;
      tr.append(cell);
    }
    body.append(tr);
  }
}
export function setupCharts(request, getMonth) {
  const $ = (s) => document.querySelector(s);
  let items = [],
    generation = 0;
  function clear() {
    generation++;
    items = [];
    $("#trend-comparison").replaceChildren();
    $("#trend-balance").replaceChildren();
    $("#trend-table").replaceChildren();
    $("#trend-status").textContent = "";
    $("#trend-caption").textContent = "";
  }
  function draw() {
    const mode = $("#trend-mode").value;
    renderCharts(items, mode);
    $("#trend-balance-heading").textContent =
      mode === "settled" ? "Saldo liquidado por mês" : "Saldo previsto por mês";
    $("#trend-table-caption").textContent =
      mode === "settled"
        ? "Valores recebidos e pagos por mês, em euros"
        : "Valores registados por mês, em euros (inclui pendentes)";
    if (items.length)
      $("#trend-caption").textContent =
        `${monthLabel(items[0].month)} a ${monthLabel(items.at(-1).month)} · ${mode === "settled" ? "Receitas recebidas e gastos pagos" : "Receitas e gastos registados, incluindo pendentes"}`;
  }
  async function load() {
    clear();
    const current = generation;
    $("#trend-status").textContent = "A carregar a evolução mensal…";
    try {
      const data = await request(
        `/api/finance/evolution?end=${encodeURIComponent(getMonth())}&months=${$("#trend-period").value}`,
      );
      if (current !== generation) return;
      items = data.items;
      draw();
      $("#trend-status").textContent = items.some(
        (row) => row.revenues || row.expenses,
      )
        ? ""
        : "Sem movimentos ativos neste período. Os meses sem movimentos são apresentados a zero.";
    } catch (error) {
      if (current === generation)
        $("#trend-status").textContent = error.message;
    }
  }
  $("#trend-period").addEventListener("change", load);
  $("#trend-mode").addEventListener("change", draw);
  return { load, clear };
}
