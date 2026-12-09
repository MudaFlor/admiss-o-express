import { normalizeCpf } from "@/lib/cpf";
import { candidateRegistrationDateSchema, currentRegistrationDate } from "./candidate-registration-date";

export function candidateCpfMonthKey(cpf: string, registrationDate: string): string {
  const date = candidateRegistrationDateSchema.parse(registrationDate);
  return `${normalizeCpf(cpf)}:${date.slice(0, 7)}`;
}

export function effectiveCandidateRegistrationDate(candidate: { data_cadastro: string | null; created_at: string }): string {
  return candidate.data_cadastro ?? currentRegistrationDate(new Date(candidate.created_at));
}