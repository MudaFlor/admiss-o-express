export const ASO_FIELDS = ["nome", "data_emissao", "medico_aso", "medico_pcmso", "exames_realizados"];

export const ASO_LABELS: Record<string, string> = {
  nome: "Nome do candidato",
  data_emissao: "Data de emissão",
  medico_aso: "Médico do ASO",
  medico_pcmso: "Médico do PCMSO",
  exames_realizados: "Exames realizados e data de cada exame",
};

export const ASO_INSTRUCTION = "Atestado de Saúde Ocupacional (ASO). Extraia o nome do trabalhador, a data de emissão do ASO, o médico examinador que assina o ASO (medico_aso) e o médico responsável/coordenador do PCMSO (medico_pcmso), sem confundir os papéis. Inclua CRM e UF junto ao nome de cada médico somente quando visíveis. Não copie automaticamente um médico para o outro papel. Em exames_realizados, retorne uma linha para CADA exame efetivamente realizado, no formato 'Nome do exame — DD/MM/AAAA'; associe a data à mesma linha/célula do exame no documento. Se a data não estiver legível, escreva 'data não legível' nessa linha, sem usar a data de emissão como substituta. Não inclua exames apenas solicitados, previstos ou em branco. Não extraia diagnósticos, resultados clínicos ou conclusões de aptidão. Não invente dados ausentes.";

export function asoDraft(values: Record<string, string>): Record<string, string> {
  return Object.fromEntries(ASO_FIELDS.map((field) => [field, field === "exames_realizados" ? normalizeAsoExams(values[field] ?? "") : values[field] ?? ""]));
}

export function normalizeAsoExams(value: string): string {
  return value.replace(/\\r\\n|\\n/g, "\n");
}