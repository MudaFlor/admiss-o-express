import { describe, expect, it } from "vitest";
import {
  calculateProfessionalNumerology, consultationInputSchema, DESAFIOS, formatNumerologyReport,
  numerologyReportSchema, validateConsultationBirthDate, type NumerologyConsultation,
} from "./numerology-consultation";

const TODAY = "2026-12-15";

describe("data de nascimento da consulta", () => {
  it("aceita a partir de 01/01/1955 até hoje", () => {
    expect(validateConsultationBirthDate("1955-01-01", TODAY)).toEqual({ ok: true, iso: "1955-01-01" });
    expect(validateConsultationBirthDate("15/12/2026", TODAY)).toEqual({ ok: true, iso: "2026-12-15" });
  });
  it("bloqueia anos anteriores a 1955", () => {
    expect(validateConsultationBirthDate("1954-12-31", TODAY)).toEqual({ ok: false, message: "A data de nascimento deve ser a partir de 01/01/1955." });
  });
  it("bloqueia datas futuras", () => {
    expect(validateConsultationBirthDate("2026-12-16", TODAY)).toEqual({ ok: false, message: "A data de nascimento não pode estar no futuro." });
  });
  it("bloqueia datas vazias ou inexistentes", () => {
    expect(validateConsultationBirthDate("", TODAY).ok).toBe(false);
    expect(validateConsultationBirthDate("1990-02-30", TODAY).ok).toBe(false);
  });
});

describe("cálculo duplo", () => {
  it("reduz o dia e a data completa a um algarismo de 1 a 9", () => {
    const r = calculateProfessionalNumerology("1990-03-15")!;
    expect(r.dayNumber).toBe(6); // 1 + 5
    expect(r.lifePath).toBe(1); // 1+5+0+3+1+9+9+0 = 28 → 10 → 1
    expect(r.masterNumber).toBeNull();
    expect(r.dayCalculation).toBe("Dia 15 → 1 + 5 = 6");
    expect(r.lifeCalculation).toBe("15/03/1990 → 1 + 5 + 0 + 3 + 1 + 9 + 9 + 0 = 28 → 2 + 8 = 10 → 1 + 0 = 1");
  });
  it("reduz o dia 29 em duas etapas", () => {
    expect(calculateProfessionalNumerology("1980-01-29")!.dayNumber).toBe(2); // 11 → 2
  });
  it("identifica os números mestres 11, 22 e 33 antes da redução final", () => {
    expect(calculateProfessionalNumerology("1955-01-08")).toMatchObject({ masterNumber: 11, lifePath: 2 }); // 29 → 11 → 2
    expect(calculateProfessionalNumerology("1955-01-01")).toMatchObject({ masterNumber: 22, lifePath: 4 }); // 22 → 4
    expect(calculateProfessionalNumerology("1955-03-19")).toMatchObject({ masterNumber: 33, lifePath: 6 }); // 33 → 6
  });
});

const consultation: NumerologyConsultation = {
  id: null, created_at: "2026-12-15T12:00:00Z", person_name: "MARIA", momento: "Liderança e gestão", area: "Saúde",
  desafios: [DESAFIOS[0]], numbers: calculateProfessionalNumerology("1990-03-15")!,
  report: {
    resumo_perfil: "Resumo.", pontos_fortes: ["a", "b", "c"], tendencias_negativas: ["d", "e", "f"], plano_equilibrio: ["g", "h"],
    tabela_sintese: {
      forca_principal: { numero_dia: "x", caminho_vida: "y", sintese_pratica: "z" },
      ponto_negativo_sob_pressao: { numero_dia: "x", caminho_vida: "y", sintese_pratica: "z" },
      foco_de_ajuste: { numero_dia: "x", caminho_vida: "y", sintese_pratica: "z" },
    },
  },
};

describe("regras do formulário e do relatório", () => {
  it("permite escolher no máximo 2 desafios", () => {
    expect(consultationInputSchema.safeParse({ birth_date: "1990-03-15", desafios: DESAFIOS.slice(0, 2) }).success).toBe(true);
    expect(consultationInputSchema.safeParse({ birth_date: "1990-03-15", desafios: DESAFIOS.slice(0, 3) }).success).toBe(false);
  });
  it("exige somente a data de nascimento", () => {
    expect(consultationInputSchema.parse({ birth_date: "1990-03-15" }).desafios).toEqual([]);
  });
  it("mantém 3 forças, até 4 tendências negativas e 2 ações", () => {
    const parsed = numerologyReportSchema.parse({ ...consultation.report, pontos_fortes: ["a", "b", "c", "d"], tendencias_negativas: ["1", "2", "3", "4", "5"], plano_equilibrio: ["g", "h", "i"] });
    expect([parsed.pontos_fortes.length, parsed.tendencias_negativas.length, parsed.plano_equilibrio.length]).toEqual([3, 4, 2]);
    expect(numerologyReportSchema.safeParse({ ...consultation.report, pontos_fortes: ["a", "b"] }).success).toBe(false);
  });
  it("monta o relatório para copiar com números, contexto e seções", () => {
    const textReport = formatNumerologyReport(consultation);
    for (const part of ["MARIA", "15/03/1990", "*Número do Dia (Energia de Ação):* 6", "*Caminho de Vida (Direção Profissional):* 1", "Liderança e gestão", "*Pontos fortes*", "*Tendências negativas sob pressão*", "*Plano de equilíbrio*", "Foco de ajuste"]) {
      expect(textReport).toContain(part);
    }
  });
});
