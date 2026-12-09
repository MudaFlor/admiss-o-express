import { afterEach, describe, expect, it, vi } from "vitest";
import { fail, isCandidateCpfConflict } from "./errors";

const conflict = {
  code: "23505",
  message: 'duplicate key value violates unique constraint "candidates_cpf_registration_month_unique"',
  details: "Key (cpf)=(12345678901) already exists.",
};

afterEach(() => vi.restoreAllMocks());

describe("candidate CPF save conflicts", () => {
  it("recognizes only the candidate CPF unique violation", () => {
    expect(isCandidateCpfConflict(conflict)).toBe(true);
    expect(isCandidateCpfConflict({ ...conflict, message: 'duplicate key value violates unique constraint "candidates_cpf_unique"' })).toBe(true);
    expect(isCandidateCpfConflict({ ...conflict, code: "42501" })).toBe(false);
    expect(isCandidateCpfConflict({ ...conflict, message: 'duplicate key value violates unique constraint "employees_cpf_unique"' })).toBe(false);
    expect(isCandidateCpfConflict({ ...conflict, message: 'duplicate key value violates unique constraint "candidates_cpf_unique_other"' })).toBe(false);
    expect(isCandidateCpfConflict(null)).toBe(false);
    expect(isCandidateCpfConflict({ code: "23505" })).toBe(false);
  });

  it("rejects a duplicate save with actionable guidance and no private database details", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let caught: unknown;
    try { fail(conflict); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(Error);
    if (!(caught instanceof Error)) throw new Error("Expected a save error");
    expect(caught.message).toMatch(/CPF já cadastrado/);
    expect(caught.message).not.toContain("12345678901");
    expect(caught.message).not.toContain("candidates_cpf_unique");
    expect(caught.message).not.toContain("candidates_cpf_registration_month_unique");
    expect(caught.message).not.toContain("23505");
  });

  it("preserves the safe fallback for unrelated unique violations", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => fail({ ...conflict, message: 'duplicate key value violates unique constraint "other_unique"' }, "Falha segura"))
      .toThrow("Falha segura");
  });
});