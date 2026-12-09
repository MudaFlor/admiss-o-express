// Validações auxiliares chamadas do servidor.
// - lookupCep: consulta ViaCEP e retorna endereço estruturado.
// - checkDuplicateCpf: procura outro candidato com o mesmo CPF no mês de inclusão.

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { normalizeCpf } from "@/lib/cpf";
import { candidateCpfMonthKey, effectiveCandidateRegistrationDate } from "./candidate-cpf-month";
import { readAllRows } from "@/lib/import/read-all-rows";
import { fail } from "@/lib/errors";

export interface CepInfo {
  cep: string;
  logradouro: string;
  bairro: string;
  cidade: string;
  uf: string;
  complemento?: string;
}

export async function lookupCep(rawCep: string): Promise<CepInfo | null> {
  const cep = rawCep.replace(/\D/g, "");
  if (cep.length !== 8) return null;
  try {
    const res = await fetch(`https://viacep.com.br/ws/${cep}/json/`);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      cep?: string; logradouro?: string; bairro?: string; localidade?: string;
      uf?: string; complemento?: string; erro?: boolean;
    };
    if (data.erro) return null;
    return {
      cep: data.cep ?? cep,
      logradouro: data.logradouro ?? "",
      bairro: data.bairro ?? "",
      cidade: data.localidade ?? "",
      uf: data.uf ?? "",
      complemento: data.complemento || undefined,
    };
  } catch {
    return null;
  }
}

export async function checkDuplicateCpf(cpf: string, registrationDate: string, excludeCandidateId?: string): Promise<{ duplicate: boolean; candidate_id?: string }>{
  const norm = normalizeCpf(cpf);
  if (norm.length !== 11) return { duplicate: false };
  const key = candidateCpfMonthKey(norm, registrationDate);
  const { data, error } = await readAllRows((from, to) => {
    let q = supabaseAdmin.from("candidates").select("id, data_cadastro, created_at").eq("cpf", norm);
    if (excludeCandidateId) q = q.neq("id", excludeCandidateId);
    return q.order("id").range(from, to);
  });
  if (error) fail(error);
  const first = data?.find((row) => candidateCpfMonthKey(norm, effectiveCandidateRegistrationDate(row)) === key);
  return first ? { duplicate: true, candidate_id: first.id } : { duplicate: false };
}