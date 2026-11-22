export function estimate(input, pricing) {
  const factor =
    (input.stage === "existing" ? pricing.renovationFactor : 1) *
    (input.level === "premium" ? pricing.premiumFactor : 1);
  const items = Object.entries(pricing.solutions)
    .filter(([key]) => Number(input.quantities[key]) > 0)
    .map(([key, item]) => ({
      name: item.name,
      quantity: Number(input.quantities[key]),
      total: Number(input.quantities[key]) * item.price * factor,
    }));
  const equipment = items.reduce((sum, item) => sum + item.total, 0);
  const installation = equipment * pricing.installation;
  const total = equipment + installation + pricing.base;
  return {
    items,
    equipment,
    installation,
    base: pricing.base,
    min: Math.floor((total * (1 - pricing.uncertainty)) / 50) * 50,
    max: Math.ceil((total * (1 + pricing.uncertainty)) / 50) * 50,
  };
}
export const euros = (value) =>
  new Intl.NumberFormat("pt-PT", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(value);
