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