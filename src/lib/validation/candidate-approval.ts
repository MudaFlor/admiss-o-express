type ApprovalDocument = {
  type: string;
  storage_path: string;
  deleted_at: string | null;
  dependent_id: string | null;
};

export function hasApprovalAso(documents: readonly ApprovalDocument[]): boolean {
  return documents.some((document) =>
    document.type === "aso" &&
    document.deleted_at === null &&
    document.dependent_id === null &&
    document.storage_path.trim().length > 0,
  );
}

export function requireApprovalAso(documents: readonly ApprovalDocument[]): void {
  if (!hasApprovalAso(documents)) {
    throw new Error("Anexe o ASO pelo RH antes de aprovar o candidato.");
  }
}

export const REVIEW_ALREADY_DONE_MESSAGE = "Este candidato já foi avaliado. Reabra o cadastro antes de registrar outra decisão.";

/** Situações em que o RH ainda pode aprovar ou rejeitar; depois disso, só reabrindo. */
export const REVIEWABLE_STATUSES = ["pendente", "em_analise"] as const;

export function canReviewCandidate(status: string): boolean {
  return (REVIEWABLE_STATUSES as readonly string[]).includes(status);
}

export const REOPEN_ADMITTED_MESSAGE = "Este candidato já foi admitido e não pode ser reaberto. Abra o cadastro do colaborador.";

/** Candidato admitido (pela situação ou por já ter gerado um colaborador) não volta para análise. */
export function canReopenCandidate(status: string, hasEmployee: boolean): boolean {
  return status !== "admitido" && !hasEmployee;
}

export const ADMITTED_LOCKED_MESSAGE = "Este candidato já foi admitido; a situação e a etapa não podem mais ser alteradas. Abra o cadastro do colaborador.";

/** Enquanto o colaborador existir, etapa e situação ficam travadas; excluir o colaborador devolve o candidato para Aprovado. */
export function isAdmittedCandidate(status: string, hasEmployee: boolean): boolean {
  return !canReopenCandidate(status, hasEmployee);
}
