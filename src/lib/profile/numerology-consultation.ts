import { z } from "zod";
import { NUMEROLOGY_MEANINGS, parseBirthDate, type NumerologyNumber } from "./numerology";

export const MIN_BIRTH_DATE = "1955-01-01";
export const MAX_DESAFIOS = 2;

export const MOMENTOS = [
  "Buscando primeiro emprego",
  "Transição de carreira",
  "Crescimento na área atual",
  "Liderança e gestão",
  "Empreendendo",
] as const;

export const AREAS = ["Tecnologia", "Saúde", "Vendas", "Administrativo", "Criativo", "Operacional", "Educação", "Outra"] as const;

export const DESAFIOS = [
  "Sobrecarga e dificuldade de delegar",
  "Falta de foco e prazos",
  "Dificuldade com conflitos",
  "Rigidez ou perfeccionismo",
  "Insegurança para decidir",
  "Impaciência com a equipe",
] as const;

/** Dia de hoje em São Paulo (AAAA-MM-DD), referência para bloquear datas futuras. */
export function saoPauloToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(now);
}

export type BirthDateCheck = { ok: true; iso: string } | { ok: false; message: string };

/** A consulta aceita somente datas válidas entre 01/01/1955 e hoje. */
export function validateConsultationBirthDate(value: string | null | undefined, todayIso: string): BirthDateCheck {
  if (!value?.trim()) return { ok: false, message: "Informe a data de nascimento." };
  const date = parseBirthDate(value);
  if (!date) return { ok: false, message: "Data de nascimento inválida. Confira dia, mês e ano." };
  if (date.iso < MIN_BIRTH_DATE) return { ok: false, message: "A data de nascimento deve ser a partir de 01/01/1955." };
  if (date.iso > todayIso) return { ok: false, message: "A data de nascimento não pode estar no futuro." };
  return { ok: true, iso: date.iso };
}

export type MasterNumber = 11 | 22 | 33;

export type ProfessionalNumerology = {
  birthDate: string;
  displayDate: string;
  dayNumber: NumerologyNumber;
  dayCalculation: string;
  lifePath: NumerologyNumber;
  lifeCalculation: string;
  /** Número mestre pelo qual a soma passou antes da redução final (11 → 2, 22 → 4, 33 → 6). */
  masterNumber: MasterNumber | null;
};

function reduceDigits(digits: string[]): { steps: number[]; text: string } {
  const steps = [digits.reduce((total, digit) => total + Number(digit), 0)];
  let text = `${digits.join(" + ")} = ${steps[0]}`;
  while ((steps[steps.length - 1] ?? 0) > 9) {
    const parts = String(steps[steps.length - 1]).split("");
    const next = parts.reduce((total, digit) => total + Number(digit), 0);
    steps.push(next);
    text += ` → ${parts.join(" + ")} = ${next}`;
  }
  return { steps, text };
}

/** Número do Dia (algarismos do dia) e Caminho de Vida (todos os algarismos), ambos reduzidos a 1–9. */
export function calculateProfessionalNumerology(value: string | null | undefined): ProfessionalNumerology | null {
  const date = parseBirthDate(value);
  if (!date) return null;
  const dd = String(date.day).padStart(2, "0");
  const mm = String(date.month).padStart(2, "0");
  const day = reduceDigits(dd.split(""));
  const life = reduceDigits(`${dd}${mm}${date.year}`.split(""));
  const dayNumber = day.steps[day.steps.length - 1] ?? 0;
  const lifePath = life.steps[life.steps.length - 1] ?? 0;
  if (dayNumber < 1 || dayNumber > 9 || lifePath < 1 || lifePath > 9) return null;
  const master = life.steps.find((step) => step === 11 || step === 22 || step === 33);
  const displayDate = `${dd}/${mm}/${date.year}`;
  return {
    birthDate: date.iso,
    displayDate,
    dayNumber: dayNumber as NumerologyNumber,
    dayCalculation: `Dia ${dd} → ${day.text}`,
    lifePath: lifePath as NumerologyNumber,
    lifeCalculation: `${displayDate} → ${life.text}`,
    masterNumber: (master as MasterNumber | undefined) ?? null,
  };
}

export const consultationInputSchema = z.object({
  birth_date: z.string().trim().min(1, "Informe a data de nascimento.").max(30),
  person_name: z.string().trim().max(120).optional(),
  momento: z.enum(MOMENTOS).optional(),
  area: z.string().trim().max(60).optional(),
  desafios: z.array(z.enum(DESAFIOS)).max(MAX_DESAFIOS, "Escolha até 2 desafios.").default([]),
});
export type ConsultationInput = z.infer<typeof consultationInputSchema>;

const text = z.string().trim().min(1);
const row = z.object({ numero_dia: text, caminho_vida: text, sintese_pratica: text });

export const numerologyReportSchema = z.object({
  resumo_perfil: text,
  pontos_fortes: z.array(text).min(3).transform((items) => items.slice(0, 3)),
  tendencias_negativas: z.array(text).min(3).transform((items) => items.slice(0, 4)),
  plano_equilibrio: z.array(text).min(2).transform((items) => items.slice(0, 2)),
  tabela_sintese: z.object({ forca_principal: row, ponto_negativo_sob_pressao: row, foco_de_ajuste: row }),
});
export type NumerologyReport = z.infer<typeof numerologyReportSchema>;

export const SYNTHESIS_ROWS = [
  { key: "forca_principal", label: "Força principal" },
  { key: "ponto_negativo_sob_pressao", label: "Ponto negativo sob pressão" },
  { key: "foco_de_ajuste", label: "Foco de ajuste" },
] as const;

export type NumerologyConsultation = {
  id: string | null;
  created_at: string;
  person_name: string | null;
  momento: string | null;
  area: string | null;
  desafios: string[];
  numbers: ProfessionalNumerology;
  report: NumerologyReport;
};

/** Texto pronto para colar no WhatsApp ou em e-mail. */
export function formatNumerologyReport(c: NumerologyConsultation): string {
  const n = c.numbers;
  const list = (items: string[]) => items.map((item, index) => `${index + 1}. ${item}`).join("\n");
  const context = [
    c.momento && `Momento profissional: ${c.momento}`,
    c.area && `Área de atuação: ${c.area}`,
    c.desafios.length > 0 && `Desafio hoje: ${c.desafios.join("; ")}`,
  ].filter(Boolean).join("\n");
  return [
    `*Tendência profissional por numerologia*${c.person_name ? ` — ${c.person_name}` : ""}`,
    `Data de nascimento: ${n.displayDate}`,
    context,
    `*Número do Dia (Energia de Ação):* ${n.dayNumber} — ${NUMEROLOGY_MEANINGS[n.dayNumber].title}\n*Caminho de Vida (Direção Profissional):* ${n.lifePath} — ${NUMEROLOGY_MEANINGS[n.lifePath].title}${n.masterNumber ? ` (passou pelo número mestre ${n.masterNumber})` : ""}`,
    `*Resumo do perfil*\n${c.report.resumo_perfil}`,
    `*Pontos fortes*\n${list(c.report.pontos_fortes)}`,
    `*Tendências negativas sob pressão*\n${list(c.report.tendencias_negativas)}`,
    `*Plano de equilíbrio*\n${list(c.report.plano_equilibrio)}`,
    `*Tabela síntese*\n${SYNTHESIS_ROWS.map(({ key, label }) => {
      const item = c.report.tabela_sintese[key];
      return `• ${label}\n  Número do Dia: ${item.numero_dia}\n  Caminho de Vida: ${item.caminho_vida}\n  Síntese prática: ${item.sintese_pratica}`;
    }).join("\n")}`,
    "_Leitura simbólica, para reflexão e autoconhecimento. Não é critério de decisão de RH._",
  ].filter(Boolean).join("\n\n");
}
