-- Registro de mensagens: gravado somente pelo servidor.
DROP POLICY IF EXISTS "RH insere logs de mensagens" ON public.messages_log;

-- Autoria e datas fixas em gravações diretas feitas por contas logadas.
CREATE OR REPLACE FUNCTION public.pin_direct_write_authorship()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'employee_history' THEN
    NEW.actor_user_id := auth.uid();
    NEW.created_at := now();
  ELSIF TG_TABLE_NAME = 'correction_requests' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.requested_by := auth.uid();
      NEW.created_at := now();
      NEW.resolved_at := NULL;
    ELSE
      NEW.candidate_id := OLD.candidate_id;
      NEW.requested_by := OLD.requested_by;
      NEW.created_at := OLD.created_at;
      NEW.resolved_at := CASE WHEN NEW.status = 'resolvida' THEN coalesce(OLD.resolved_at, now()) ELSE NULL END;
    END IF;
  ELSIF TG_TABLE_NAME IN ('absences', 'employees', 'disc_assessments') THEN
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
  ELSIF TG_TABLE_NAME = 'candidates' THEN
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
    IF NEW.reviewed_by IS NOT NULL AND NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by THEN
      NEW.reviewed_by := auth.uid();
    END IF;
    IF NEW.stage_updated_by IS NOT NULL AND NEW.stage_updated_by IS DISTINCT FROM OLD.stage_updated_by THEN
      NEW.stage_updated_by := auth.uid();
    END IF;
  ELSIF TG_TABLE_NAME = 'documents' THEN
    NEW.candidate_id := OLD.candidate_id;
    NEW.storage_path := OLD.storage_path;
    NEW.uploaded_at := OLD.uploaded_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS disc_assessments_pin_authorship ON public.disc_assessments;
CREATE TRIGGER disc_assessments_pin_authorship BEFORE UPDATE ON public.disc_assessments
  FOR EACH ROW EXECUTE FUNCTION public.pin_direct_write_authorship();

DROP TRIGGER IF EXISTS candidates_pin_authorship ON public.candidates;
CREATE TRIGGER candidates_pin_authorship BEFORE UPDATE ON public.candidates
  FOR EACH ROW EXECUTE FUNCTION public.pin_direct_write_authorship();

-- Documentos do colaborador: arquivo na pasta do próprio colaborador
-- ou vindo dos documentos do candidato que originou a admissão.
DROP POLICY IF EXISTS employee_documents_hr_insert ON public.employee_documents;
CREATE POLICY employee_documents_hr_insert ON public.employee_documents FOR INSERT TO authenticated
  WITH CHECK (
    public.is_hr((select auth.uid()))
    AND position('..' in storage_path) = 0
    AND (
      storage_path LIKE 'employees/' || employee_id::text || '/%'
      OR EXISTS (
        SELECT 1
        FROM public.employees e
        JOIN public.documents d ON d.candidate_id = e.candidate_id
        WHERE e.id = employee_documents.employee_id
          AND d.storage_path = employee_documents.storage_path
      )
    )
  );