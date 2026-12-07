import { describe, expect, it } from "vitest";
import { filterEmployeesByStatus, isEmployeeActive } from "./employee-status";

const rows = [
  { full_name: "Ana Lima", termination_date: null },
  { full_name: "Bruno Reis", termination_date: "2026-12-07" },
  { full_name: "Carla Souza", termination_date: "" },
];

describe("separação entre colaboradores ativos e inativos", () => {
  it("considera ativo somente quem não tem data de desligamento", () => {
    expect(isEmployeeActive(rows[0]!)).toBe(true);
    expect(isEmployeeActive(rows[1]!)).toBe(false);
    expect(isEmployeeActive(rows[2]!)).toBe(true);
  });

  it("move para inativos assim que a data de desligamento existe", () => {
    expect(filterEmployeesByStatus(rows, "ativos").map((row) => row.full_name)).toEqual([
      "Ana Lima",
      "Carla Souza",
    ]);
    expect(filterEmployeesByStatus(rows, "inativos").map((row) => row.full_name)).toEqual([
      "Bruno Reis",
    ]);
  });

  it("ao retirar a data, o colaborador volta para ativos", () => {
    const reverted = { ...rows[1]!, termination_date: null };
    expect(filterEmployeesByStatus([reverted], "ativos")).toHaveLength(1);
    expect(filterEmployeesByStatus([reverted], "inativos")).toHaveLength(0);
  });
});
