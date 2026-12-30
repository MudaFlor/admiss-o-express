import { afterEach, describe, expect, it, vi } from "vitest";
import { ASO_DUPLICATE_MESSAGE, fail, failDocumentUpload, isActiveDocumentTypeConflict, isCandidateCpfConflict } from "./errors";

const conflict = {
  code: "23505",
  message: 'duplicate key value violates unique constraint "candidates_cpf_registration_month_unique"',
  details: "Key (cpf)=(12345678901) already exists.",
};

const documentConflict = {
  code: "23505",
  message: 'duplicate key value violates unique constraint "documents_single_holder_type_key"',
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
describe("duplicate ASO upload", () => {
  it("recognizes only the active document type unique violation", () => {
    expect(isActiveDocumentTypeConflict(documentConflict)).toBe(true);
    expect(isActiveDocumentTypeConflict({ ...documentConflict, code: "42501" })).toBe(false);
    expect(isActiveDocumentTypeConflict({ ...documentConflict, message: 'duplicate key value violates unique constraint "other_unique"' })).toBe(false);
    expect(isActiveDocumentTypeConflict(null)).toBe(false);
  });

  it("keeps the duplicate ASO blocked and explains that the file was not attached", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let caught: unknown;
    try { failDocumentUpload(documentConflict, "aso"); } catch (error) { caught = error; }
    expect(caught).toBeInstanceOf(Error);
    if (!(caught instanceof Error)) throw new Error("Expected an upload error");
    expect(caught.message).toBe(ASO_DUPLICATE_MESSAGE);
    expect(caught.message).toContain("arquivo em duplicidade não foi anexado");
    expect(caught.message).not.toContain("documents_single_holder_type_key");
    expect(caught.message).not.toContain("23505");
  });

  it("does not relabel other document errors as duplicate ASO", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => failDocumentUpload(documentConflict, "rg")).toThrow("Não foi possível concluir a operação. Tente novamente.");
    expect(() => failDocumentUpload({ code: "42501", message: "permission denied" }, "aso")).toThrow("Não foi possível concluir a operação. Tente novamente.");
  });
});
