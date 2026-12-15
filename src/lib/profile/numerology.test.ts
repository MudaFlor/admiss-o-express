import { describe, expect, it } from "vitest";
import { calculateBirthNumerology, NUMEROLOGY_MEANINGS, parseBirthDate } from "./numerology";

describe("tendência numerológica pela data completa", () => {
  it("soma dia, mês e ano até chegar a 8", () => {
    const result = calculateBirthNumerology("23/05/1978");
    expect(result?.number).toBe(8);
    expect(result?.birthDate).toBe("1978-05-23");
    expect(result?.calculation).toContain("2 + 3 + 0 + 5 + 1 + 9 + 7 + 8 = 35");
  });

  it("continua a redução quando ainda há mais de um dígito", () => {
    expect(calculateBirthNumerology("15/12/2026")?.number).toBe(1);
  });

  it("aceita a data ISO usada no cadastro de colaboradores", () => {
    expect(calculateBirthNumerology("1978-05-23")?.number).toBe(8);
    expect(calculateBirthNumerology("1978-05-23T00:00:00.000Z")?.number).toBe(8);
  });

  it("preserva o número mestre 22 na soma inicial", () => {
    expect(calculateBirthNumerology("01/01/1991")?.number).toBe(22);
  });

  it("preserva um número mestre encontrado durante a redução", () => {
    expect(calculateBirthNumerology("29/09/1989")?.number).toBe(11);
  });

  it("rejeita datas de calendário inválidas", () => {
    expect(calculateBirthNumerology("31/02/2000")).toBeNull();
    expect(calculateBirthNumerology("29/02/2023")).toBeNull();
    expect(calculateBirthNumerology("data desconhecida")).toBeNull();
    expect(parseBirthDate(null)).toBeNull();
  });

  it("aceita 29 de fevereiro em ano bissexto", () => {
    expect(calculateBirthNumerology("29/02/2024")?.number).not.toBeNull();
  });

  it.each([
    [1, "Iniciativa e liderança"],
    [2, "Cooperação e mediação"],
    [3, "Comunicação e criatividade"],
    [4, "Organização e método"],
    [5, "Versatilidade e adaptação"],
    [6, "Cuidado e responsabilidade"],
    [7, "Análise e profundidade"],
    [8, "Estratégia e realização"],
    [9, "Empatia e propósito"],
    [11, "Intuição e inspiração"],
    [22, "Construção estratégica"],
    [33, "Cuidado e contribuição"],
  ] as const)("oferece uma leitura para o número %i", (number, title) => {
    expect(NUMEROLOGY_MEANINGS[number].title).toBe(title);
    expect(NUMEROLOGY_MEANINGS[number].tendencies.length).toBeGreaterThan(0);
    expect(NUMEROLOGY_MEANINGS[number].development.length).toBeGreaterThan(20);
  });
});
