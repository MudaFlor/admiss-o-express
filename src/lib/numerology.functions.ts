import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  calculateProfessionalNumerology, consultationInputSchema, numerologyReportSchema, saoPauloToday,
  validateConsultationBirthDate, type NumerologyConsultation,
} from "@/lib/profile/numerology-consultation";
import { generateNumerologyReport } from "@/lib/profile/numerology-report.server";

const KEEP = 5;
const COLUMNS = "id, created_at, person_name, birth_date, momento, area, desafios, report";

/** Gera a leitura aprofundada por ação explícita do RH e guarda as 5 últimas de quem gerou. */
export const createNumerologyConsultation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => consultationInputSchema.parse(input))
  .handler(async ({ data, context }): Promise<NumerologyConsultation> => {
    const { data: isHr } = await context.supabase.rpc("is_hr", { _user_id: context.userId });
    if (!isHr) throw new Error("Acesso restrito ao RH");
    const check = validateConsultationBirthDate(data.birth_date, saoPauloToday());
    if (!check.ok) throw new Error(check.message);
    const numbers = calculateProfessionalNumerology(check.iso);
    if (!numbers) throw new Error("Data de nascimento inválida. Confira dia, mês e ano.");

    const report = await generateNumerologyReport({ numbers, momento: data.momento, area: data.area, desafios: data.desafios });
    const base = {
      person_name: data.person_name || null,
      momento: data.momento ?? null,
      area: data.area || null,
      desafios: data.desafios,
    };
    const { data: saved, error } = await context.supabase
      .from("numerology_consultations")
      .insert({
        ...base, created_by: context.userId, birth_date: numbers.birthDate,
        day_number: numbers.dayNumber, life_path: numbers.lifePath, master_number: numbers.masterNumber, report,
      })
      .select("id, created_at")
      .single();
    // Falha ao guardar não descarta o relatório já gerado.
    if (error) console.error("[app-error]", error);
    if (saved) {
      const { data: old } = await context.supabase
        .from("numerology_consultations").select("id").eq("created_by", context.userId)
        .order("created_at", { ascending: false }).order("id").range(KEEP, KEEP + 50);
      const ids = (old ?? []).map((item) => item.id);
      if (ids.length > 0) await context.supabase.from("numerology_consultations").delete().in("id", ids);
    }
    return { ...base, id: saved?.id ?? null, created_at: saved?.created_at ?? new Date().toISOString(), numbers, report };
  });

export const listNumerologyConsultations = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<NumerologyConsultation[]> => {
    const { data: rows, error } = await context.supabase
      .from("numerology_consultations").select(COLUMNS).eq("created_by", context.userId)
      .order("created_at", { ascending: false }).order("id").limit(KEEP);
    if (error) {
      console.error("[app-error]", error);
      throw new Error("Não foi possível carregar as últimas consultas.");
    }
    return (rows ?? []).flatMap((item) => {
      const numbers = calculateProfessionalNumerology(item.birth_date);
      const report = numerologyReportSchema.safeParse(item.report);
      if (!numbers || !report.success) return [];
      return [{
        id: item.id, created_at: item.created_at, person_name: item.person_name, momento: item.momento,
        area: item.area, desafios: item.desafios, numbers, report: report.data,
      }];
    });
  });
