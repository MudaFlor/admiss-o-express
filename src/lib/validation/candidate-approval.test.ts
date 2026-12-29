import { describe, expect, it } from "vitest";
import { canReopenCandidate, canReviewCandidate, hasApprovalAso, requireApprovalAso } from "./candidate-approval";

const aso = { type: "aso", storage_path: "candidate/aso.pdf", deleted_at: null, dependent_id: null };

describe("aprovação vinculada ao ASO", () => {
  it("bloqueia a aprovação sem ASO, mesmo com outros documentos", () => {
    expect(() => requireApprovalAso([])).toThrow();
    expect(() => requireApprovalAso([{ ...aso, type: "rg" }])).toThrow();
  });
  it("libera a aprovação com ASO ativo do titular", () => {
    expect(hasApprovalAso([aso])).toBe(true);
    expect(() => requireApprovalAso([aso])).not.toThrow();
  });
  it("não considera ASO na lixeira", () => {
    expect(() => requireApprovalAso([{ ...aso, deleted_at: "2026-12-08T11:45:00Z" }])).toThrow();
  });
  it("não considera documento de dependente", () => {
    expect(() => requireApprovalAso([{ ...aso, dependent_id: "dependent" }])).toThrow();
  });
  it("não libera aprovação sem arquivo anexado", () => {
    expect(() => requireApprovalAso([{ ...aso, storage_path: " " }])).toThrow();
  });
});

describe("decisão única sobre o candidato", () => {
  it("permite aprovar ou rejeitar apenas quem ainda não foi avaliado", () => {
    expect(canReviewCandidate("pendente")).toBe(true);
    expect(canReviewCandidate("em_analise")).toBe(true);
  });
  it("bloqueia nova decisão para aprovado, rejeitado e admitido", () => {
    expect(canReviewCandidate("aprovado")).toBe(false);
    expect(canReviewCandidate("rejeitado")).toBe(false);
    expect(canReviewCandidate("admitido")).toBe(false);
  });
});

describe("reabertura do candidato", () => {
  it("permite reabrir quem foi rejeitado e não virou colaborador", () => {
    expect(canReopenCandidate("rejeitado", false)).toBe(true);
  });
  it("impede reabrir candidato já admitido", () => {
    expect(canReopenCandidate("admitido", false)).toBe(false);
    expect(canReopenCandidate("rejeitado", true)).toBe(false);
  });
});
