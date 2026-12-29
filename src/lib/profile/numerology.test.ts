import { describe, expect, it } from "vitest";
import { calculateBirthNumerology, matchesNumerologyEmployeeStatus, NUMEROLOGY_MEANINGS, parseBirthDate, uniqueNumerologyPeople } from "./numerology";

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

  it("reduz o número mestre 22 até um único algarismo", () => {
    const result = calculateBirthNumerology("01/01/1991");
    expect(result?.number).toBe(4);
    expect(result?.calculation).toContain("= 22 → 2 + 2 = 4");
  });

  it("reduz o número mestre 11 encontrado durante a redução", () => {
    const result = calculateBirthNumerology("29/09/1989");
    expect(result?.number).toBe(2);
    expect(result?.calculation).toContain("= 47 → 4 + 7 = 11 → 1 + 1 = 2");
  });

  it("reduz o número mestre 33 até um único algarismo", () => {
    expect(calculateBirthNumerology("06/06/1992")?.number).toBe(6);
  });

  it("sempre devolve um único algarismo de 1 a 9", () => {
    const dates = ["01/01/1991", "29/09/1989", "06/06/1992", "31/12/1999", "04/04/2004", "23/05/1978", "15/12/2026", "29/02/2024"];
    for (const date of dates) {
      const number = calculateBirthNumerology(date)?.number;
      expect(number).toBeGreaterThanOrEqual(1);
      expect(number).toBeLessThanOrEqual(9);
      expect(Number.isInteger(number)).toBe(true);
    }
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
  ] as const)("oferece uma leitura para o número %i", (number, title) => {
    expect(NUMEROLOGY_MEANINGS[number].title).toBe(title);
    expect(NUMEROLOGY_MEANINGS[number].tendencies.length).toBeGreaterThan(0);
    expect(NUMEROLOGY_MEANINGS[number].development.length).toBeGreaterThan(20);
  });

  it("não mantém leituras para números mestres", () => {
    expect(Object.keys(NUMEROLOGY_MEANINGS).map(Number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});

describe("pessoas únicas na tendência numerológica", () => {
  const employee = {
    id: "employee-1",
    tipo: "colaborador" as const,
    nome: "  Maria   da Silva ",
    numerology: calculateBirthNumerology("1990-04-10"),
  };
  const sameCandidate = {
    id: "candidate-1",
    tipo: "candidato" as const,
    nome: "maria da silva",
    numerology: calculateBirthNumerology("10/04/1990"),
  };

  it("mostra uma só vez o mesmo nome e a mesma data, preferindo o colaborador", () => {
    const result = uniqueNumerologyPeople([employee, sameCandidate]);
    expect(result).toHaveLength(1);
    expect(result[0]?.id).toBe("employee-1");
  });

  it("ignora diferenças de acentos, maiúsculas e espaços no mesmo nome", () => {
    const accented = { ...sameCandidate, nome: "MARÍA DA SÍLVA" };
    expect(uniqueNumerologyPeople([employee, accented])).toHaveLength(1);
  });

  it("mantém cadastros com o mesmo nome e datas de nascimento diferentes", () => {
    const otherBirth = { ...sameCandidate, numerology: calculateBirthNumerology("11/04/1990") };
    expect(uniqueNumerologyPeople([employee, otherBirth])).toHaveLength(2);
  });

  it("mantém pessoas diferentes que nasceram na mesma data", () => {
    const otherPerson = { ...sameCandidate, nome: "João Santos" };
    expect(uniqueNumerologyPeople([employee, otherPerson])).toHaveLength(2);
  });

  it("não une cadastros sem data de nascimento válida", () => {
    const withoutBirth = { ...employee, numerology: null };
    const alsoWithoutBirth = { ...sameCandidate, numerology: null };
    expect(uniqueNumerologyPeople([withoutBirth, alsoWithoutBirth])).toHaveLength(2);
  });
});

describe("filtro por situação do colaborador", () => {
  const candidate = { tipo: "candidato" as const, situacao: null };
  const active = { tipo: "colaborador" as const, situacao: "ativo" as const };
  const inactive = { tipo: "colaborador" as const, situacao: "inativo" as const };

  it("mantém candidatos e colaboradores quando todas as situações estão selecionadas", () => {
    expect(matchesNumerologyEmployeeStatus(candidate, "todos")).toBe(true);
    expect(matchesNumerologyEmployeeStatus(active, "todos")).toBe(true);
    expect(matchesNumerologyEmployeeStatus(inactive, "todos")).toBe(true);
  });

  it("mostra somente colaboradores ativos", () => {
    expect(matchesNumerologyEmployeeStatus(candidate, "ativos")).toBe(false);
    expect(matchesNumerologyEmployeeStatus(active, "ativos")).toBe(true);
    expect(matchesNumerologyEmployeeStatus(inactive, "ativos")).toBe(false);
  });

  it("mostra somente colaboradores inativos", () => {
    expect(matchesNumerologyEmployeeStatus(candidate, "inativos")).toBe(false);
    expect(matchesNumerologyEmployeeStatus(active, "inativos")).toBe(false);
    expect(matchesNumerologyEmployeeStatus(inactive, "inativos")).toBe(true);
  });
});
