export const money = (cents) =>
  new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR" }).format(
    cents / 100,
  );
export function lineTotals(item) {
  const amount = Math.round(item.quantity * item.unit_cents);
  const net = item.vat_included
    ? Math.round((amount * 10000) / (10000 + item.vat_bps))
    : amount;
  const vat = item.vat_included
    ? amount - net
    : Math.round((net * item.vat_bps) / 10000);
  return { net, vat, total: net + vat };
}
export function proposalTotals(data) {
  const sections = data.sections.map((section) => {
    const result = { net: 0, vat: 0, total: 0, material: 0, labour: 0 };
    for (const item of section.items) {
      const line = lineTotals(item);
      for (const key of ["net", "vat", "total"]) result[key] += line[key];
      result[item.kind] += line.net;
    }
    return result;
  });
  const total = {
    net: 0,
    vat: 0,
    total: 0,
    material: 0,
    labour: 0,
    optional: 0,
  };
  sections.forEach((section, i) => {
    if (data.sections[i].optional) total.optional += section.total;
    else
      for (const key of ["net", "vat", "total", "material", "labour"])
        total[key] += section[key];
  });
  return { sections, ...total };
}
