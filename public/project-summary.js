import { euros } from "./estimate.js";

export function projectSummary(record) {
  const { input, result } = record;
  const purpose = input.profile === "Um cliente"
    ? `Projeto para um cliente${input.profession ? ` · ${input.profession}` : ""}`
    : "Projeto para a minha casa";
  return [
    "Olá, ORYEON! Fiz uma simulação no vosso site e gostaria de saber mais sobre o meu projeto.",
    "",
    `Referência: ${record.reference || record.id}`,
    purpose,
    `Imóvel: ${input.property} · ${input.area} m²`,
    `Fase: ${input.stage === "new" ? "Construção / remodelação integral" : "Casa existente"}`,
    "",
    `Investimento estimado: ${euros(result.min)} – ${euros(result.max)} (sem IVA).`,
    record.demonstration
      ? "Valores demonstrativos, sujeitos a avaliação técnica."
      : "Estimativa indicativa, sujeita a avaliação técnica.",
    "",
    "Podemos conversar sobre as soluções mais adequadas e os próximos passos?",
  ].join("\n");
}
