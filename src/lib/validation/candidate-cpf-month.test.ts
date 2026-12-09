import { describe, expect, it } from "vitest";
import { candidateCpfMonthKey, effectiveCandidateRegistrationDate } from "./candidate-cpf-month";

describe("candidate CPF uniqueness by registration month", () => {
  it("blocks the same CPF on different days of the same month and year", () => {
    expect(candidateCpfMonthKey("529.982.247-25", "2026-12-01"))
      .toBe(candidateCpfMonthKey("52998224725", "2026-12-31"));
  });
  it("allows the same CPF registered in previous months", () => {
    expect(candidateCpfMonthKey("52998224725", "2026-11-30"))
      .not.toBe(candidateCpfMonthKey("52998224725", "2026-12-01"));
  });
  it("allows the same calendar month in different years", () => {
    expect(candidateCpfMonthKey("52998224725", "2025-12-01"))
      .not.toBe(candidateCpfMonthKey("52998224725", "2026-12-01"));
  });
  it("uses the inclusion date rather than creation time and falls back to the São Paulo day", () => {
    expect(effectiveCandidateRegistrationDate({ data_cadastro: "2026-11-10", created_at: "2026-12-01T01:00:00Z" })).toBe("2026-11-10");
    expect(effectiveCandidateRegistrationDate({ data_cadastro: null, created_at: "2026-12-01T01:00:00Z" })).toBe("2026-11-30");
  });
});