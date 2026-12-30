import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { fail, failDocumentUpload } from "@/lib/errors";
import { logAudit } from "@/lib/audit.server";
import { isAllowedExtension } from "@/lib/upload-rules";

// Tipos de documento que o RH pode anexar em nome do candidato (titular).
export const HR_UPLOAD_TYPES = [
  "rg", "cpf", "cnh", "ctps", "titulo_eleitor", "foto_3x4", "certidao",
  "reservista", "pis_pasep", "comprovante_residencia", "escolaridade",
  "certificado_curso", "vacinacao_covid", "cartao_sus", "aso",
] as const;
const MULTI = new Set<string>(["certificado_curso", "vacinacao_covid", "aso"]);
const TypeEnum = z.enum(HR_UPLOAD_TYPES);

async function assertHr(supabase: any, userId: string, candidateId: string) {
  const { data: isHr } = await supabase.rpc("is_hr", { _user_id: userId });
  if (!isHr) throw new Error("Apenas RH pode realizar esta ação.");
  const { count } = await supabase.from("candidates").select("id", { count: "exact", head: true }).eq("id", candidateId);
  if (!count) throw new Error("Candidato não encontrado");
}

export const createHrDocumentUploadUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({ candidate_id: z.string().uuid(), type: TypeEnum, ext: z.string().regex(/^[a-z0-9]{1,5}$/i) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertHr(context.supabase, context.userId, data.candidate_id);
    const ext = data.ext.toLowerCase();
    if (!isAllowedExtension(ext)) throw new Error("Formato não aceito. Envie apenas PDF, JPG ou PNG.");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const path = `${data.candidate_id}/${data.type}-${crypto.randomUUID()}.${ext}`;
    const { data: signed, error } = await supabaseAdmin.storage.from("candidate-documents").createSignedUploadUrl(path);
    if (error || !signed) throw new Error("Falha ao preparar o envio");
    return { path, token: signed.token };
  });

export const finalizeHrDocumentUpload = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({ candidate_id: z.string().uuid(), type: TypeEnum, storage_path: z.string().min(3).max(300) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertHr(context.supabase, context.userId, data.candidate_id);
    if (!data.storage_path.startsWith(`${data.candidate_id}/`) || data.storage_path.includes("..")) {
      throw new Error("Caminho inválido");
    }
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertUploadedFileIsSafe } = await import("@/lib/security/storage.server");
    const { runOcr } = await import("@/lib/ocr/provider.server");
    const { isIllegible, ILLEGIBLE_MESSAGE, isCtpsDigital, CTPS_DIGITAL_MESSAGE } = await import("@/lib/ocr/legibility");
    const { advanceStage } = await import("@/lib/workflow/stage.server");
    await assertUploadedFileIsSafe(data.storage_path);

    let ocr: Awaited<ReturnType<typeof runOcr>>;
    let aiUnavailable = false;
    try {
      ocr = await runOcr(data.type, data.storage_path);
    } catch {
      aiUnavailable = true;
      ocr = { status: "falha", confidence: 0, fields: {}, motivo: "IA indisponível — preenchimento manual" };
    }
    if (!aiUnavailable && isIllegible(data.type, ocr)) {
      await supabaseAdmin.storage.from("candidate-documents").remove([data.storage_path]);
      throw new Error(ILLEGIBLE_MESSAGE);
    }
    if (!aiUnavailable && data.type === "ctps" && !isCtpsDigital(ocr.fields)) {
      await supabaseAdmin.storage.from("candidate-documents").remove([data.storage_path]);
      throw new Error(CTPS_DIGITAL_MESSAGE);
    }
    if (!MULTI.has(data.type)) {
      await supabaseAdmin.from("documents").delete()
        .eq("candidate_id", data.candidate_id).eq("type", data.type).is("dependent_id", null);
    }
    const { data: doc, error } = await supabaseAdmin.from("documents").insert({
      candidate_id: data.candidate_id,
      type: data.type,
      storage_path: data.storage_path,
      ocr_data: { values: ocr.fields, confidences: ocr.field_confidences ?? {}, evidences: ocr.evidences ?? {} } as never,
      ocr_confidence: ocr.confidence,
      status: "pendente",
      label: "Enviado pelo RH",
    }).select("id").single();
    if (error) failDocumentUpload(error, data.type);
    if (!doc) throw new Error("Falha ao salvar documento");

    if (data.type !== "aso") {
    await advanceStage(data.candidate_id, "documentos_enviados", { note: `Documento anexado pelo RH: ${data.type}` });
    if (ocr.status === "sucesso" && Object.keys(ocr.fields).length > 0) {
      await advanceStage(data.candidate_id, "ocr_concluido", { note: `OCR concluído: ${data.type}` });
    }
    }
    await logAudit({ actor_user_id: context.userId, action: "hr_upload_doc", entity: "document", entity_id: doc.id, metadata: { type: data.type } });
    return { id: doc.id, fields: Object.keys(ocr.fields).length, ai_unavailable: aiUnavailable };
  });

// RH assume a admissão: mantém documentos já enviados e encerra o link do candidato.
export const takeOverAdmission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ candidate_id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertHr(context.supabase, context.userId, data.candidate_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { advanceStage } = await import("@/lib/workflow/stage.server");
    const { data: cand, error } = await supabaseAdmin
      .from("candidates").select("form_data, token_revoked_at").eq("id", data.candidate_id).single();
    if (error) fail(error);
    const fd = (cand!.form_data ?? {}) as Record<string, unknown>;
    if (fd.conduzido_por_rh && cand!.token_revoked_at) return { ok: true, already: true };
    const { data: prof } = await supabaseAdmin.from("profiles").select("full_name").eq("id", context.userId).maybeSingle();
    const now = new Date().toISOString();
    const { error: upErr } = await supabaseAdmin.from("candidates").update({
      token_revoked_at: now,
      form_data: { ...fd, conduzido_por_rh: { user_id: context.userId, nome: (prof as { full_name?: string } | null)?.full_name ?? null, em: now } } as never,
    }).eq("id", data.candidate_id);
    if (upErr) fail(upErr);
    await advanceStage(data.candidate_id, "documentos_enviados", { note: "Admissão assumida pelo RH; link do candidato encerrado" });
    await logAudit({ actor_user_id: context.userId, action: "hr_takeover", entity: "candidate", entity_id: data.candidate_id });
    return { ok: true, already: false };
  });

// RH conclui os dados com as mesmas regras do portal e segue a admissão.
export const submitApplicationByHr = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => z.object({ candidate_id: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    await assertHr(context.supabase, context.userId, data.candidate_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { finalizeApplication } = await import("@/lib/admission/finalize.server");
    const { resolveCandidateSex } = await import("@/lib/admission/candidate-sex");
    const { data: cand, error } = await supabaseAdmin.from("candidates").select("*").eq("id", data.candidate_id).single();
    if (error) fail(error);
    const fd = (cand!.form_data ?? {}) as Record<string, unknown>;
    const { data: documents, error: documentsError } = await supabaseAdmin
      .from("documents")
      .select("type, dependent_id, ocr_data")
      .eq("candidate_id", data.candidate_id)
      .is("deleted_at", null);
    if (documentsError) fail(documentsError);
    const profile = (fd.perfil_recrutamento ?? {}) as Record<string, unknown>;
    const sexo = resolveCandidateSex(cand!.sexo, { ...profile, ...fd }, documents ?? []);
    if (!sexo) throw new Error("Preencha o sexo (Feminino ou Masculino) na ficha.");
    await finalizeApplication(cand!, {
      form_data: { ...fd, email: fd.email ?? cand!.email ?? undefined },
      sexo,
      cor_raca: (fd.cor_raca as string | undefined) ?? cand!.cor_raca ?? undefined,
      estado_civil: (fd.estado_civil as string | undefined) ?? cand!.estado_civil ?? undefined,
    }, "Dados concluídos pelo RH");
    await logAudit({ actor_user_id: context.userId, action: "hr_submit", entity: "candidate", entity_id: data.candidate_id });
    return { ok: true };
  });

// RH completa o CPF do dependente quando o OCR não leu e o link do candidato já foi encerrado.
export const updateDependentCpfByHr = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) =>
    z.object({
      candidate_id: z.string().uuid(),
      dependent_id: z.string().uuid(),
      cpf: z.string().transform((v) => v.replace(/\D/g, "")).refine((v) => v.length === 11, "CPF deve ter 11 dígitos"),
    }).parse(input),
  )
  .handler(async ({ data, context }) => {
    await assertHr(context.supabase, context.userId, data.candidate_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: rows, error } = await supabaseAdmin
      .from("dependents")
      .update({ cpf: data.cpf })
      .eq("id", data.dependent_id)
      .eq("candidate_id", data.candidate_id)
      .select("id");
    if (error) fail(error);
    if (!rows?.length) throw new Error("Dependente não encontrado");
    await logAudit({ actor_user_id: context.userId, action: "hr_update_dependent_cpf", entity: "dependent", entity_id: data.dependent_id });
    return { ok: true };
  });
