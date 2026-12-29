import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { logAudit } from "@/lib/audit.server";
import { currentRegistrationDate } from "@/lib/validation/candidate-registration-date";
import {
  candidateCompletion, EMPLOYEE_TEXT_FIELDS, employeeCompletion, isLegacyImportOpen, LEGACY_IMPORT_MAX_ROWS, matchLegacyEmployee, parseRows,
  type SavedEmployee,
} from "@/lib/import/legacy-import";
import { readAllRows } from "@/lib/import/read-all-rows";
import { candidateCpfMonthKey, effectiveCandidateRegistrationDate } from "@/lib/validation/candidate-cpf-month";
import { fail } from "@/lib/errors";

const schema = z.object({
  kind: z.enum(["candidatos", "colaboradores"]),
  text: z.string().max(1_000_000),
});

/** Importação temporária e restrita ao RH de cadastros antigos. Inclui novos e completa só campos em branco dos existentes; nunca sobrescreve. */
export const importLegacyRecords = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => schema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    if (!isLegacyImportOpen(currentRegistrationDate())) throw new Error("O prazo da importação de dados antigos terminou.");
    const { data: isHr } = await supabase.rpc("is_hr", { _user_id: userId });
    if (!isHr) throw new Error("Acesso restrito ao RH.");

    const skipped: { line: number; reason: string }[] = [];
    const completed: { line: number; fields: string[]; by: "matricula" | "nome" | "cpf"; ignored?: string[] }[] = [];
    let created = 0;

    if (data.kind === "candidatos") {
      const { rows, missing } = parseRows("candidatos", data.text);
      if (missing.length) throw new Error("Colunas obrigatórias ausentes.");
      if (rows.length > LEGACY_IMPORT_MAX_ROWS) throw new Error(`Máximo de ${LEGACY_IMPORT_MAX_ROWS} linhas por vez.`);
      const { data: existing, error } = await readAllRows((from, to) =>
        supabase.from("candidates")
          .select("id, cpf, data_cadastro, created_at, email, phone, position, cidade, departamento")
          .not("cpf", "is", null).order("id").range(from, to)
      );
      if (error) throw new Error("Não foi possível conferir os cadastros existentes.");
      const saved = new Map((existing ?? []).filter((c) => c.cpf).map((c) => [candidateCpfMonthKey(c.cpf ?? "", effectiveCandidateRegistrationDate(c)), c]));
      const toInsert = [];
      for (const r of rows) {
        if (!r.value) { skipped.push({ line: r.line, reason: r.errors.join("; ") }); continue; }
        const v = r.value;
        const found = v.cpf ? saved.get(candidateCpfMonthKey(v.cpf, v.data_cadastro)) : undefined;
        if (found) {
          // Já cadastrado neste mês: completa só o que está em branco.
          const { patch, labels } = candidateCompletion(v, found);
          if (!labels.length) { skipped.push({ line: r.line, reason: "CPF já cadastrado neste mês de inclusão; nenhum campo em branco para completar" }); continue; }
          const { error: updErr } = await supabase.from("candidates").update(patch).eq("id", found.id);
          if (updErr) { skipped.push({ line: r.line, reason: "Falha ao completar o cadastro" }); continue; }
          Object.assign(found, patch);
          completed.push({ line: r.line, fields: labels, by: "cpf" });
          continue;
        }
        toInsert.push({
          created_by: userId, full_name: v.full_name, data_cadastro: v.data_cadastro, cpf: v.cpf, email: v.email,
          phone: v.phone, position: v.position, cidade: v.cidade, departamento: v.departamento, status: v.status,
          ...(v.status === "admitido" ? { stage: "admitido" as const, admitido: "Sim" } : {}),
          origem: "importacao",
        });
      }
      if (toInsert.length) {
        const { error: insErr } = await supabase.from("candidates").insert(toInsert);
        if (insErr) fail(insErr, "Falha ao gravar candidatos novos. Os cadastros completados foram mantidos.");
        created = toInsert.length;
      }
    } else {
      const { rows, missing } = parseRows("colaboradores", data.text);
      if (missing.length) throw new Error("Colunas obrigatórias ausentes.");
      if (rows.length > LEGACY_IMPORT_MAX_ROWS) throw new Error(`Máximo de ${LEGACY_IMPORT_MAX_ROWS} linhas por vez.`);
      const { data: existing, error } = await readAllRows((from, to) =>
        supabase.from("employees")
          .select("id, matricula_esocial, full_name, cpf, admission_date, position, department, termination_date, termination_reason, rg, birth_date, sexo, estado_civil, email, phone, address, contract_type, work_schedule, salary, pis, ctps, bank_info, notes, profile_data")
          .order("id").range(from, to)
      );
      if (error) throw new Error("Não foi possível conferir os cadastros existentes.");
      const saved: SavedEmployee[] = existing ?? [];
      const cpfOwner = (cpf: string, exceptId?: string) => saved.some((e) => e.id !== exceptId && (e.cpf ?? "").replace(/\D/g, "") === cpf);
      for (const r of rows) {
        // Linha com erro só em campos: vale apenas para completar uma matrícula já cadastrada, ignorando os campos inválidos.
        const v = r.value ?? r.lenient;
        if (!v) { skipped.push({ line: r.line, reason: r.errors.join("; ") }); continue; }
        const match = matchLegacyEmployee(v, saved);
        if (match.kind === "ignorar") { skipped.push({ line: r.line, reason: match.reason }); continue; }
        if (!r.value && !(match.kind === "completar" && match.by === "matricula")) {
          skipped.push({ line: r.line, reason: `${r.errors.join("; ")} (matrícula ainda não cadastrada)` }); continue;
        }
        if (match.kind === "completar") {
          const { patch, labels } = employeeCompletion(v, match.employee);
          const ignored = r.value ? [] : [...r.errors];
          if (patch.cpf && cpfOwner(patch.cpf, match.employee.id)) {
            if (match.by !== "matricula") { skipped.push({ line: r.line, reason: "CPF da planilha já pertence a outro colaborador" }); continue; }
            delete patch.cpf;
            labels.splice(labels.indexOf("CPF"), 1);
            ignored.push("CPF da planilha já pertence a outro colaborador");
          }
          if (!labels.length) {
            skipped.push({ line: r.line, reason: ["CADASTRO JÁ EXISTE; nenhum campo em branco para completar", ...ignored].join("; ") }); continue;
          }
          const { termination_reason, profile_data, ...rest } = patch;
          const { error: updErr } = await supabase.from("employees").update({
            ...rest,
            ...(profile_data ? { profile_data: profile_data as never } : {}),
            ...(termination_reason ? { termination_reason: termination_reason as "pedido_demissao" } : {}),
          }).eq("id", match.employee.id);
          if (updErr) { skipped.push({ line: r.line, reason: "Falha ao completar o cadastro" }); continue; }
          Object.assign(match.employee, patch);
          completed.push({ line: r.line, fields: labels, by: match.by, ...(ignored.length ? { ignored } : {}) });
          await supabase.from("employee_history").insert({
            employee_id: match.employee.id, kind: "atualizacao", actor_user_id: userId,
            description: `Cadastro completado pela importação de dados antigos: ${labels.join(", ")}.`,
          });
          continue;
        }
        if (v.cpf && cpfOwner(v.cpf)) { skipped.push({ line: r.line, reason: "CPF já cadastrado" }); continue; }
        const text = Object.fromEntries(EMPLOYEE_TEXT_FIELDS.map(([key]) => [key, v[key] ?? null]));
        const { data: row, error: insErr } = await supabase.from("employees").insert({
          created_by: userId, matricula_esocial: v.matricula, full_name: v.full_name, cpf: v.cpf,
          admission_date: v.admission_date, position: v.position, department: v.department,
          termination_date: v.termination_date,
          termination_reason: v.termination_reason as "pedido_demissao" | null,
          ...text, birth_date: v.birth_date ?? null, sexo: v.sexo ?? null, email: v.email ?? null, phone: v.phone ?? null,
          pis: v.pis ?? null, salary: v.salary ?? null, profile_data: (v.profile ?? {}) as never,
        }).select("id").single();
        if (insErr || !row) { skipped.push({ line: r.line, reason: insErr?.code === "23505" ? "CADASTRO JÁ EXISTE" : "Falha ao gravar" }); continue; }
        saved.push({
          id: row.id, matricula_esocial: v.matricula, full_name: v.full_name, cpf: v.cpf, admission_date: v.admission_date,
          position: v.position, department: v.department, termination_date: v.termination_date, termination_reason: v.termination_reason,
          ...text, birth_date: v.birth_date ?? null, sexo: v.sexo ?? null, email: v.email ?? null, phone: v.phone ?? null,
          pis: v.pis ?? null, salary: v.salary ?? null, profile_data: v.profile ?? {},
        });
        created++;
        await supabase.from("employee_history").insert({
          employee_id: row.id, kind: "admissao", description: "Importado de cadastro antigo.", actor_user_id: userId,
        });
      }
    }
    await logAudit({ actor_user_id: userId, action: "legacy_import", entity: data.kind, metadata: { created, completed: completed.length, skipped: skipped.length } });
    return { created, completed, skipped };
  });
