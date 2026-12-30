// Nunca devolver mensagens cruas do banco/serviços ao navegador:
// elas expõem nomes de colunas, constraints e detalhes de políticas.
// Logamos o detalhe no servidor e lançamos apenas mensagens seguras ao cliente.

export function isCandidateCpfConflict(detail: unknown): boolean {
  if (!detail || typeof detail !== "object") return false;
  return "code" in detail && detail.code === "23505"
    && "message" in detail && typeof detail.message === "string"
    && (detail.message.includes('"candidates_cpf_unique"')
      || detail.message.includes('"candidates_cpf_registration_month_unique"'));
}

export const ASO_DUPLICATE_MESSAGE = "Não foi possível concluir a operação: este candidato já possui um ASO ativo. O arquivo em duplicidade não foi anexado.";

export function isActiveDocumentTypeConflict(detail: unknown): boolean {
  if (!detail || typeof detail !== "object") return false;
  return "code" in detail && detail.code === "23505"
    && "message" in detail && typeof detail.message === "string"
    && detail.message.includes('"documents_single_holder_type_key"');
}

export function fail(detail: unknown, publicMessage = "Não foi possível concluir a operação. Tente novamente."): never {
  console.error("[app-error]", detail);
  if (isCandidateCpfConflict(detail)) {
    throw new Error("CPF já cadastrado neste mês de inclusão. Confira o CPF e a data de inclusão; se estiverem corretos, o RH deve verificar o cadastro existente antes de continuar.");
  }
  throw new Error(publicMessage);
}

export function failDocumentUpload(detail: unknown, type: string): never {
  if (type === "aso" && isActiveDocumentTypeConflict(detail)) {
    console.error("[app-error]", detail);
    throw new Error(ASO_DUPLICATE_MESSAGE);
  }
  fail(detail);
}
