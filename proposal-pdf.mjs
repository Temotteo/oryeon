import PDFDocument from "pdfkit";
import { money, lineTotals, proposalTotals } from "./public/proposal-math.js";
export function proposalPDF(record) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: "A4",
      margin: 44,
      bufferPages: true,
      info: {
        Title: `${record.reference} - ${record.document.title}`,
        Author: "ORYEON",
      },
    });
    const chunks = [];
    doc.on("data", (c) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    const data = record.document,
      totals = proposalTotals(data);
    let y = 110;
    const width = 507,
      bottom = 756;
    const font = (size = 10, bold = false) =>
      doc
        .font(bold ? "Helvetica-Bold" : "Helvetica")
        .fontSize(size)
        .fillColor("#102d3a");
    function page() {
      doc.addPage();
      y = 110;
    }
    function need(h) {
      if (y + h > bottom) page();
    }
    function text(value, size = 10, bold = false) {
      // Paragraphs are split at line boundaries so long notes can flow over pages.
      font(size, bold);
      for (const paragraph of String(value).split("\n")) {
        const words = paragraph.split(/\s+/);
        let line = "";
        for (const word of words) {
          if (
            font(size, bold).widthOfString(line + (line ? " " : "") + word) >
              width &&
            line
          ) {
            need(size + 6);
            font(size, bold).text(line, 44, y, { width, lineBreak: false });
            y += size + 6;
            line = "";
          }
          // Break unspaced identifiers as well as ordinary words.
          for (const char of (line ? " " : "") + word) {
            if (font(size, bold).widthOfString(line + char) > width) {
              need(size + 6);
              font(size, bold).text(line, 44, y, { lineBreak: false });
              y += size + 6;
              line = "";
            }
            line += char;
          }
        }
        need(size + 6);
        font(size, bold).text(line, 44, y, { width, lineBreak: false });
        y += size + 6;
      }
      y += 6;
    }
    function band(label, value) {
      need(52);
      doc.rect(44, y, width, 46).fill("#e8efed");
      font(10, true).text(label, 56, y + 10, { width: 300 });
      font(19, true).text(value, 320, y + 15, { width: 219, align: "right" });
      y += 60;
    }
    function row(cells, widths, bold = false) {
      font(9, bold);
      const h =
        Math.max(
          ...cells.map((s, i) =>
            doc.heightOfString(String(s), { width: widths[i] - 14 }),
          ),
        ) + 18;
      need(h);
      doc.rect(44, y, width, h).fill(bold ? "#e8efed" : "#f4f6f6");
      let x = 44;
      cells.forEach((s, i) => {
        font(9, bold).text(String(s), x + 7, y + 8, {
          width: widths[i] - 14,
          align: i ? "right" : "left",
        });
        x += widths[i];
      });
      y += h + 2;
    }
    text("PROPOSTA COMERCIAL", 11, true);
    if (data.issuer_nif) text(`ORYEON | NIF ${data.issuer_nif}`, 9);
    if (data.issuer_address) text(data.issuer_address, 9);
    text(data.title, 23, true);
    text(
      `${record.reference} | Revisão ${record.version} | ${data.date.split("-").reverse().join("/")} | ${data.state}`,
    );
    text(`Cliente: ${data.customer}`, 12, true);
    if (data.customer_nif) text(`NIF do cliente: ${data.customer_nif}`);
    if (data.address) text(`Local da obra: ${data.address}`);
    if (data.customer_email || data.customer_phone)
      text(
        [data.customer_email, data.customer_phone].filter(Boolean).join(" | "),
      );
    text(`Validade: ${data.valid_until.split("-").reverse().join("/")}`);
    if (data.intro) text(data.intro);
    band("TOTAL DA PROPOSTA COM IVA", money(totals.total));
    text("Resumo por secção", 15, true);
    row(
      ["Secção", "Material s/IVA", "Serviços s/IVA", "Total c/IVA"],
      [222, 95, 95, 95],
      true,
    );
    data.sections.forEach((s, i) => {
      const t = totals.sections[i];
      row(
        [
          `${i + 1}. ${s.title}${s.optional ? " (opcional)" : ""}`,
          money(t.material),
          money(t.labour),
          money(t.total),
        ],
        [222, 95, 95, 95],
      );
    });
    text(
      `Base sem IVA: ${money(totals.net)} | IVA: ${money(totals.vat)}`,
      11,
      true,
    );
    if (totals.optional)
      text(`Opções não incluídas no total: ${money(totals.optional)} com IVA.`);
    for (const [index, s] of data.sections.entries()) {
      page();
      text(
        `SECÇÃO ${index + 1}${s.optional ? " | OPCIONAL - NÃO INCLUÍDA NO TOTAL" : ""}`,
        10,
        true,
      );
      text(s.title, 21, true);
      band(
        s.optional ? "VALOR DA OPÇÃO COM IVA" : "TOTAL DA SECÇÃO COM IVA",
        money(totals.sections[index].total),
      );
      for (const kind of ["material", "labour"]) {
        const items = s.items.filter((i) => i.kind === kind);
        if (!items.length) continue;
        need(90);
        text(
          kind === "material"
            ? "Materiais e equipamentos"
            : "Mão de obra e serviços",
          14,
          true,
        );
        row(
          ["Descrição", "Qtd.", "Preço/un.", "IVA", "Total c/IVA"],
          [247, 48, 76, 50, 86],
          true,
        );
        for (const item of items) {
          const t = lineTotals(item);
          row(
            [
              item.description,
              `${item.quantity} ${item.unit}`,
              `${money(item.unit_cents)}\n${item.vat_included ? "c/IVA" : "s/IVA"}`,
              `${item.vat_bps / 100}%`,
              money(t.total),
            ],
            [247, 48, 76, 50, 86],
          );
        }
      }
      y += 12;
      text(
        `Base: ${money(totals.sections[index].net)} | IVA: ${money(totals.sections[index].vat)}`,
        11,
        true,
      );
      if (s.notes) {
        need(60);
        text("Âmbito, exclusões e condições", 14, true);
        text(s.notes);
      }
    }
    if (data.conditions) {
      page();
      text("Condições gerais", 21, true);
      text(data.conditions);
    }
    const range = doc.bufferedPageRange();
    for (let i = 0; i < range.count; i++) {
      doc.switchToPage(i);
      doc.rect(0, 0, 595, 86).fill("#071f2a");
      doc
        .font("Helvetica-Bold")
        .fontSize(23)
        .fillColor("#e8bb70")
        .text("ORYEON", 44, 23, { lineBreak: false });
      doc
        .font("Helvetica")
        .fontSize(9)
        .fillColor("#ffffff")
        .text("DOMÓTICA INTELIGENTE", 44, 52, { lineBreak: false });
      doc
        .fontSize(9)
        .text("www.oryeon.pt | geral@oryeon.pt\n+351 939 648 882", 290, 25, {
          width: 260,
          align: "right",
        });
      doc.moveTo(44, 776).lineTo(551, 776).strokeColor("#d4dede").stroke();
      font(8).text(
        `${record.reference} | Revisão ${record.version} | Proposta comercial - não é fatura`,
        44,
        786,
        { width: 420, lineBreak: false },
      );
      font(8).text(`${i + 1} / ${range.count}`, 505, 786, {
        width: 46,
        align: "right",
        lineBreak: false,
      });
    }
    doc.end();
  });
}
