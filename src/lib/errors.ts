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

export function fail(detail: unknown, publicMessage = "Não foi possível concluir a operação. Tente novamente."): never {
  console.error("[app-error]", detail);
  if (isCandidateCpfConflict(detail)) {
    throw new Error("CPF já cadastrado neste mês de inclusão. Confira o CPF e a data de inclusão; se estiverem corretos, o RH deve verificar o cadastro existente antes de continuar.");
  }
  throw new Error(publicMessage);
}
