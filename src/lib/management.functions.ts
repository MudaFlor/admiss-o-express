import { createServerFn } from "@tanstack/react-start";
import { fail } from "@/lib/errors";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { countCandidateStatuses } from "@/lib/candidate-status-counts";
import { buildBuckets, bucketRange, sameDepartment, selectedPeriodRange } from "@/lib/management-filter";
import { checkNewEmployee, DUPLICATE_ID_MESSAGE } from "@/lib/validation/employee-id";
import { resolveCandidateSex } from "@/lib/admission/candidate-sex";

const periodSchema = z
  .object({
    months: z.number().int().min(1).max(24).optional(),
    period: z.enum(["anual", "mensal"]).optional(),
    year: z.number().int().min(2000).max(2100).optional(),
    month: z.number().int().min(1).max(12).optional(),
    department: z.string().trim().max(120).optional(),
  })
  .optional();

function monthKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function daysBetween(a: string, b: string) {
  const ms = new Date(b).getTime() - new Date(a).getTime();
  return Math.max(1, Math.round(ms / 86400000) + 1);
}

/** Visão consolidada para a tela inicial de Gestão. */
export const getManagementOverview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => periodSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const dept = data?.department || undefined;
    const buckets = buildBuckets({ period: data?.period, year: data?.year, month: data?.month, count: data?.months ?? 6 });
    const months = buckets.length;
    const { fromISO, toISO } = bucketRange(buckets);
    const now = new Date();
    const selectedRange = data?.period
      ? selectedPeriodRange({
          period: data.period,
          year: data.year ?? now.getFullYear(),
          month: data.month ?? now.getMonth() + 1,
        })
      : { fromISO, toISO };
    const { fromISO: periodFromISO, toISO: periodToISO } = selectedRange;

    const [employeesRes, absencesRes, candidatesRes] = await Promise.all([
      supabase.from("employees").select("id, admission_date, termination_date, termination_reason, department, full_name"),
      supabase.from("absences").select("id, employee_id, start_date, end_date, reason, hours_lost").gte("start_date", fromISO).lte("start_date", toISO),
      supabase.from("candidates").select("id, status, full_name, position, created_at, departamento"),
    ]);

    const allEmployees = employeesRes.data ?? [];
    const departments = [...new Set(
      [...allEmployees.map((e) => e.department), ...(candidatesRes.data ?? []).map((c) => c.departamento)]
        .map((d) => (d ?? "").trim()).filter(Boolean),
    )].sort((a, b) => a.localeCompare(b, "pt-BR"));
    const employees = allEmployees.filter((e) => sameDepartment(e.department, dept));
    const empIds = new Set(employees.map((e) => e.id));
    const absences = (absencesRes.data ?? []).filter((a) => empIds.has(a.employee_id));
    const candidates = (candidatesRes.data ?? []).filter((c) => sameDepartment(c.departamento, dept));

    const activeNow = employees.filter((e) => !e.termination_date).length;
    const periodEnd = new Date(`${periodToISO}T23:59:59`);
    const inRange = (d: string | null) => !!d && new Date(d) >= new Date(periodFromISO) && new Date(d) <= periodEnd;
    const periodCandidates = candidates.filter((c) => inRange(c.created_at));
    const periodAbsences = absences.filter((a) => inRange(a.start_date));

    // Series
    const series = buckets.map((b) => {
      const startOfMonth = new Date(b.year, b.month - 1, 1);
      const endOfMonth = new Date(b.year, b.month, 0);
      const activeStart = employees.filter(
        (e) =>
          new Date(e.admission_date) <= startOfMonth &&
          (!e.termination_date || new Date(e.termination_date) >= startOfMonth),
      ).length;

      const hires = employees.filter((e) => monthKey(new Date(e.admission_date)) === b.key).length;
      const terms = employees.filter(
        (e) => e.termination_date && monthKey(new Date(e.termination_date)) === b.key,
      ).length;
      const hoursLost = absences
        .filter((a) => monthKey(new Date(a.start_date)) === b.key)
        .reduce((sum, a) => sum + Number(a.hours_lost ?? 0), 0);

      const absenteeism = activeStart > 0 ? (hoursLost / (activeStart * 220)) * 100 : 0;
      const turnover = activeStart > 0 ? ((hires + terms) / 2 / activeStart) * 100 : 0;

      return {
        month: b.label,
        key: b.key,
        admissions: hires,
        terminations: terms,
        hours_lost: Math.round(hoursLost * 10) / 10,
        absenteeism_rate: Math.round(absenteeism * 100) / 100,
        turnover_rate: Math.round(turnover * 100) / 100,
      };
    });

    const periodAdmissions = employees.filter((e) => inRange(e.admission_date)).length;
    const periodTerminations = employees.filter(
      (e) => inRange(e.termination_date),
    ).length;
    const probationTerminations = employees.filter((e) => {
      if (!e.termination_date) return false;
      if (!inRange(e.termination_date)) return false;
      return daysBetween(e.admission_date, e.termination_date) <= 90;
    }).length;

    // No modo anual do ano corrente, os indicadores "do mês" usam o mês atual (não meses futuros).
    const nowD = new Date();
    const curKey = `${nowD.getFullYear()}-${String(nowD.getMonth() + 1).padStart(2, "0")}`;
    const curIdx = series.findIndex((x) => x.key === curKey);
    const lastIdx = curIdx >= 0 ? curIdx : series.length - 1;
    const last = series[lastIdx];
    const prev = series[lastIdx - 1] ?? last;

    // Absence breakdown
    const absencesByReason = ["atestado", "falta_justificada", "falta_injustificada", "licenca"].map((r) => ({
      reason: r,
      hours: Math.round(
        periodAbsences.filter((a) => a.reason === r).reduce((s, a) => s + Number(a.hours_lost ?? 0), 0) * 10,
      ) / 10,
    }));

    // Top absentees
    const byEmp = new Map<string, number>();
    for (const a of periodAbsences) byEmp.set(a.employee_id, (byEmp.get(a.employee_id) ?? 0) + Number(a.hours_lost ?? 0));
    const empMap = new Map(employees.map((e) => [e.id, e]));
    const topAbsentees = [...byEmp.entries()]
      .map(([id, hours]) => ({
        id,
        name: empMap.get(id)?.full_name ?? "—",
        department: empMap.get(id)?.department ?? "—",
        hours: Math.round(hours * 10) / 10,
      }))
      .sort((a, b) => b.hours - a.hours)
      .slice(0, 10);

    // Termination reasons
    const termReasons = ["pedido_demissao", "sem_justa_causa", "justa_causa", "fim_experiencia", "acordo"].map((r) => ({
      reason: r,
      count: employees.filter(
        (e) => e.termination_reason === r && inRange(e.termination_date),
      ).length,
    }));

    // Recent terminations
    const recentTerminations = employees
      .filter((e) => inRange(e.termination_date))
      .sort((a, b) => (a.termination_date! < b.termination_date! ? 1 : -1))
      .slice(0, 10)
      .map((e) => ({
        id: e.id,
        name: e.full_name,
        department: e.department ?? "—",
        admission_date: e.admission_date,
        termination_date: e.termination_date,
        reason: e.termination_reason ?? "—",
        days: daysBetween(e.admission_date, e.termination_date!),
      }));

    // Pipeline e detalhamentos acompanham exatamente o período escolhido.
    const { counts, total } = countCandidateStatuses(periodCandidates);
    const pipeline = {
      curriculos: total,
      em_analise: counts.em_analise,
      aprovados_aguardando: counts.aprovado,
      admitidos: counts.admitido,
      pendentes: counts.pendente,
      rejeitados: counts.rejeitado,
    };

    const pendingOnboarding = periodCandidates
      .filter((c) => c.status === "aprovado")
      .map((c) => ({ id: c.id, name: c.full_name, position: c.position ?? "—", created_at: c.created_at }));

    return {
      months,
      departments,
      kpis: {
        active_employees: activeNow,
        absenteeism_rate: last?.absenteeism_rate ?? 0,
        absenteeism_delta: (last?.absenteeism_rate ?? 0) - (prev?.absenteeism_rate ?? 0),
        turnover_rate: last?.turnover_rate ?? 0,
        turnover_delta: (last?.turnover_rate ?? 0) - (prev?.turnover_rate ?? 0),
        period_admissions: periodAdmissions,
        period_terminations: periodTerminations,
        probation_terminations: probationTerminations,
        curriculos_periodo: periodCandidates.length,
        em_integracao: pipeline.aprovados_aguardando,
      },
      series,
      absences_by_reason: absencesByReason,
      top_absentees: topAbsentees,
      termination_reasons: termReasons,
      recent_terminations: recentTerminations,
      pipeline,
      pending_onboarding: pendingOnboarding,
    };
  });

/* ------------ CRUD para alimentar dados ------------ */

const createEmployeeSchema = z.object({
  full_name: z.string().trim().min(2).max(120),
  position: z.string().trim().max(120).optional().or(z.literal("")),
  department: z.string().trim().max(120).optional().or(z.literal("")),
  admission_date: z.string().min(8).max(20),
  candidate_id: z.string().uuid().optional(),
  matricula: z.string().trim().max(40).default(""),
  cpf: z.string().trim().max(20).optional(),
  confirmDuplicateCpf: z.boolean().optional(),
});

function str(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v === "string") return v.trim() || null;
  if (typeof v === "number") return String(v);
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    const parts = [o.logradouro ?? o.rua, o.numero, o.complemento, o.bairro, o.cidade, o.uf ?? o.estado, o.cep]
      .filter((x) => typeof x === "string" && x.trim());
    return parts.length ? parts.join(", ") : null;
  }
  return null;
}
function isoDate(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const m = s.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

const ALREADY_ADMITTED_MESSAGE = "Este candidato já foi admitido. Abra o cadastro do colaborador existente.";

export const createEmployee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => createEmployeeSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    // Cópia inicial (snapshot) dos dados do candidato aprovado; depois o cadastro é independente.
    let snap: Record<string, unknown> = {};
    if (data.candidate_id) {
      const { data: admitted, error: admittedError } = await supabase
        .from("employees").select("id").eq("candidate_id", data.candidate_id).limit(1);
      if (admittedError) fail(admittedError);
      if (admitted?.length) throw new Error(ALREADY_ADMITTED_MESSAGE);
      const { data: c, error: ce } = await supabase
        .from("candidates")
        .select("full_name, cpf, email, phone, position, sexo, estado_civil, form_data")
        .eq("id", data.candidate_id)
        .maybeSingle();
      if (ce) fail(ce);
      if (c) {
        const fd = (c.form_data ?? {}) as Record<string, unknown>;
        const pr = (fd.perfil_recrutamento ?? {}) as Record<string, unknown>;
        const { data: documents, error: documentsError } = await supabase
          .from("documents")
          .select("type, dependent_id, ocr_data")
          .eq("candidate_id", data.candidate_id!)
          .is("deleted_at", null);
        if (documentsError) fail(documentsError);
        snap = {
          cpf: c.cpf ?? str(fd.cpf),
          rg: str(fd.rg),
          birth_date: isoDate(fd.data_nascimento) ?? isoDate(pr.data_nascimento),
          email: c.email ?? str(fd.email),
          phone: c.phone ?? str(fd.telefone),
          sexo: resolveCandidateSex(c.sexo, { ...pr, ...fd }, documents ?? []),
          estado_civil: c.estado_civil,
          address: str(fd.endereco) ?? str(pr.endereco),
          pis: str(fd.pis) ?? str(fd.pis_pasep),
          ctps: str(fd.ctps) ?? str(fd.ctps_numero),
          profile_data: {
            nome_mae: str(fd.nome_mae),
            nome_pai: str(fd.nome_pai),
            local_nascimento: str(fd.local_nascimento),
            rg_emissao: str(fd.rg_emissao),
            importado_de_candidato_em: new Date().toISOString(),
          },
        };
      }
    }
    const cpf = str(data.cpf) ?? str(snap.cpf);
    const { data: existing, error: existingError } = await supabase.from("employees").select("matricula_esocial, cpf");
    if (existingError) fail(existingError);
    const check = checkNewEmployee({
      matricula: data.matricula, cpf,
      existing: (existing ?? []).map((e) => ({ matricula: e.matricula_esocial, cpf: e.cpf })),
      confirmDuplicateCpf: data.confirmDuplicateCpf,
    });
    if (!check.ok) throw new Error(check.message);
    const { error, data: row } = await supabase
      .from("employees")
      .insert({
        created_by: userId,
        full_name: data.full_name,
        position: data.position || null,
        department: data.department || null,
        admission_date: data.admission_date,
        candidate_id: data.candidate_id ?? null,
        ...snap,
        matricula_esocial: data.matricula.trim(),
        cpf,
      })
      .select("id")
      .single();
    if (error?.code === "23505") {
      throw new Error(error.message.includes("employees_candidate_unique") ? ALREADY_ADMITTED_MESSAGE : DUPLICATE_ID_MESSAGE);
    }
    if (error) fail(error);
    if (data.candidate_id) {
      await supabase.from("candidates").update({ stage: "admitido", status: "admitido", admitido: "Sim" }).eq("id", data.candidate_id);
      const { data: docs } = await supabase
        .from("documents")
        .select("type, label, storage_path")
        .eq("candidate_id", data.candidate_id)
        .is("deleted_at", null);
      if (docs?.length) {
        await supabase.from("employee_documents").insert(
          docs.map((d) => ({ employee_id: row.id, type: d.type, label: d.label, storage_path: d.storage_path, source: "admissao" })),
        );
      }
    }
    await supabase.from("employee_history").insert({
      employee_id: row.id,
      kind: "admissao",
      description: data.candidate_id
        ? `Admitido a partir do recrutamento (dados e documentos copiados).`
        : "Cadastro manual de colaborador.",
      actor_user_id: userId,
    });
    return row;
  });

export const getEmployee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const [e, h, d] = await Promise.all([
      supabase.from("employees").select("*").eq("id", data.id).maybeSingle(),
      supabase.from("employee_history").select("*").eq("employee_id", data.id).order("created_at", { ascending: false }),
      supabase.from("employee_documents").select("*").eq("employee_id", data.id).order("created_at", { ascending: false }),
    ]);
    if (e.error) fail(e.error);
    if (!e.data) throw new Error("Colaborador não encontrado");
    return { employee: e.data, history: h.data ?? [], documents: d.data ?? [] };
  });

// O gatilho employees_restore_candidate_on_delete devolve o candidato de origem para Aprovado.
export const deleteEmployee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ id: z.string().uuid(), confirmed: z.literal(true) }).parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: isAdmin, error: roleError } = await supabase.rpc("has_role", { _user_id: userId, _role: "admin" });
    if (roleError || !isAdmin) throw new Error("Somente administradores podem excluir cadastros de colaboradores.");
    const { data: removed, error } = await supabase.from("employees").delete().eq("id", data.id).select("id").maybeSingle();
    if (error) fail(error);
    if (!removed) throw new Error("Colaborador não encontrado ou exclusão não permitida.");
    const { logAudit } = await import("@/lib/audit.server");
    await logAudit({ actor_user_id: userId, action: "delete_employee", entity: "employees", entity_id: removed.id });
    return { ok: true };
  });

const EDITABLE = [
  "matricula_esocial", "full_name", "position", "department", "admission_date", "cpf", "rg", "birth_date", "email", "phone",
  "sexo", "estado_civil", "address", "pis", "ctps", "salary", "contract_type", "work_schedule", "bank_info", "notes",
  "termination_date", "termination_reason",
] as const;
const FIELD_LABELS: Record<string, string> = {
  matricula_esocial: "ID / Matrícula eSocial",
  full_name: "Nome", position: "Cargo", department: "Departamento", admission_date: "Admissão", cpf: "CPF", rg: "RG",
  birth_date: "Nascimento", email: "E-mail", phone: "Telefone", sexo: "Sexo", estado_civil: "Estado civil",
  address: "Endereço", pis: "PIS", ctps: "CTPS", salary: "Salário", contract_type: "Contrato",
  work_schedule: "Jornada", bank_info: "Dados bancários", notes: "Observações",
  termination_date: "Data de desligamento", termination_reason: "Motivo do desligamento",
};

export const updateEmployeeProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({
      id: z.string().uuid(),
      fields: z.record(z.string(), z.union([z.string().max(2000), z.number(), z.null()])),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: cur, error: ce } = await supabase.from("employees").select("*").eq("id", data.id).maybeSingle();
    if (ce) fail(ce);
    if (!cur) throw new Error("Colaborador não encontrado");
    const patch: Record<string, unknown> = {};
    const changes: Record<string, { de: unknown; para: unknown }> = {};
    for (const k of EDITABLE) {
      if (!(k in data.fields)) continue;
      let v = data.fields[k];
      if (typeof v === "string") v = v.trim() || null;
      if (k === "salary" && v != null) {
        const n = Number(String(v).replace(/\./g, "").replace(",", "."));
        v = Number.isFinite(n) ? n : null;
      }
      if (k === "full_name" && !v) throw new Error("Nome é obrigatório");
      if (k === "matricula_esocial" && !v) throw new Error("Nº de matrícula é obrigatório");
      if (k === "admission_date" && !v) throw new Error("Data de admissão é obrigatória");
      const old = (cur as Record<string, unknown>)[k] ?? null;
      if (String(old ?? "") !== String(v ?? "")) {
        patch[k] = v;
        changes[FIELD_LABELS[k] ?? k] = { de: old, para: v };
      }
    }
    if (!Object.keys(patch).length) return { ok: true, changed: 0 };
    if (typeof patch.matricula_esocial === "string") {
      const { data: others, error: othersError } = await supabase.from("employees").select("matricula_esocial, cpf").neq("id", data.id);
      if (othersError) fail(othersError);
      const check = checkNewEmployee({
        matricula: patch.matricula_esocial,
        existing: (others ?? []).map((e) => ({ matricula: e.matricula_esocial, cpf: e.cpf })),
      });
      if (!check.ok) throw new Error(check.message);
    }
    const { error } = await supabase.from("employees").update(patch as never).eq("id", data.id);
    if (error?.code === "23505") throw new Error(DUPLICATE_ID_MESSAGE);
    if (error) fail(error);
    await supabase.from("employee_history").insert({
      employee_id: data.id,
      kind: "atualizacao",
      description: `Atualização: ${Object.keys(changes).join(", ")}`,
      changes: changes as never,
      actor_user_id: userId,
    });
    return { ok: true, changed: Object.keys(patch).length };
  });

export const revertEmployeeTermination = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({ employee_id: z.string().uuid(), confirmed: z.literal(true) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: current, error: readError } = await supabase
      .from("employees")
      .select("id, termination_date, termination_reason")
      .eq("id", data.employee_id)
      .maybeSingle();
    if (readError) fail(readError);
    if (!current) throw new Error("Colaborador não encontrado.");
    if (!current.termination_date) throw new Error("Este colaborador já está ativo.");

    const { data: reverted, error: updateError } = await supabase
      .from("employees")
      .update({ termination_date: null, termination_reason: null })
      .eq("id", data.employee_id)
      .not("termination_date", "is", null)
      .select("id")
      .maybeSingle();
    if (updateError) fail(updateError);
    if (!reverted) throw new Error("Não foi possível desfazer o desligamento. Atualize a página e tente novamente.");

    const changes = {
      "Data de desligamento": { de: current.termination_date, para: null },
      "Motivo do desligamento": { de: current.termination_reason, para: null },
    };
    const { error: historyError } = await supabase.from("employee_history").insert({
      employee_id: data.employee_id,
      kind: "atualizacao",
      description: "Desligamento desfeito; colaborador retornou aos ativos.",
      changes: changes as never,
      actor_user_id: userId,
    });
    if (historyError) fail(historyError);

    const { logAudit } = await import("@/lib/audit.server");
    await logAudit({
      actor_user_id: userId,
      action: "revert_employee_termination",
      entity: "employees",
      entity_id: data.employee_id,
      metadata: { previous_termination_date: current.termination_date },
    });
    return { ok: true };
  });

export const addEmployeeNote = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({
      id: z.string().uuid(),
      kind: z.enum(["anotacao", "promocao", "alteracao_salarial", "ferias", "advertencia", "outro"]),
      description: z.string().trim().min(2).max(1000),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("employee_history").insert({
      employee_id: data.id, kind: data.kind, description: data.description, actor_user_id: context.userId,
    });
    if (error) fail(error);
    return { ok: true };
  });

export const getEmployeeDocumentLink = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ id: z.string().uuid(), download: z.boolean().default(false) }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: doc, error } = await context.supabase
      .from("employee_documents").select("id, type, storage_path").eq("id", data.id).maybeSingle();
    if (error) fail(error);
    if (!doc) throw new Error("Documento não encontrado");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const ext = doc.storage_path.split(".").pop() ?? "pdf";
    const { data: s } = await supabaseAdmin.storage
      .from("candidate-documents")
      .createSignedUrl(doc.storage_path, 5 * 60, data.download ? { download: `${doc.type}.${ext}` } : undefined);
    if (!s?.signedUrl) throw new Error("Não foi possível gerar o link do documento");
    return { url: s.signedUrl };
  });

const admissionSchema = z.object({
  employee_id: z.string().uuid(),
  admission_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const updateEmployeeAdmission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => admissionSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("employees")
      .update({ admission_date: data.admission_date })
      .eq("id", data.employee_id);
    if (error) fail(error);
    return { ok: true };
  });

const terminateSchema = z.object({
  employee_id: z.string().uuid(),
  termination_date: z.string().min(8).max(20),
  reason: z.enum(["pedido_demissao", "sem_justa_causa", "justa_causa", "fim_experiencia", "acordo"]),
});

export const terminateEmployee = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => terminateSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase } = context;
    const { error } = await supabase
      .from("employees")
      .update({ termination_date: data.termination_date, termination_reason: data.reason })
      .eq("id", data.employee_id);
    if (error) fail(error);
    return { ok: true };
  });

const createAbsenceSchema = z.object({
  employee_id: z.string().uuid(),
  start_date: z.string().min(8).max(20),
  end_date: z.string().min(8).max(20),
  reason: z.enum(["atestado", "falta_justificada", "falta_injustificada", "licenca"]),
  hours_lost: z.number().min(0).max(999).default(8),
  notes: z.string().max(500).optional(),
});

export const createAbsence = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => createAbsenceSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { error } = await supabase.from("absences").insert({
      created_by: userId,
      employee_id: data.employee_id,
      start_date: data.start_date,
      end_date: data.end_date,
      reason: data.reason,
      hours_lost: data.hours_lost,
      notes: data.notes ?? null,
    });
    if (error) fail(error);
    return { ok: true };
  });

export const listEmployees = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase } = context;
    const { data, error } = await supabase
      .from("employees")
      .select("id, matricula_esocial, cpf, full_name, position, department, admission_date, candidate_id, termination_date, termination_reason")
      .order("admission_date", { ascending: false })
      .limit(500);
    if (error) fail(error);
    return data ?? [];
  });