-- Histórico de etapas: gravado somente pelo servidor.
DROP POLICY IF EXISTS "RH pode inserir histórico de estágios" ON public.candidate_stage_history;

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
  ELSIF TG_TABLE_NAME IN ('absences', 'employees') THEN
    NEW.created_by := OLD.created_by;
    NEW.created_at := OLD.created_at;
  ELSIF TG_TABLE_NAME = 'documents' THEN
    NEW.candidate_id := OLD.candidate_id;
    NEW.storage_path := OLD.storage_path;
    NEW.uploaded_at := OLD.uploaded_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS employee_history_pin_authorship ON public.employee_history;
CREATE TRIGGER employee_history_pin_authorship BEFORE INSERT ON public.employee_history
  FOR EACH ROW EXECUTE FUNCTION public.pin_direct_write_authorship();

DROP TRIGGER IF EXISTS correction_requests_pin_authorship ON public.correction_requests;
CREATE TRIGGER correction_requests_pin_authorship BEFORE INSERT OR UPDATE ON public.correction_requests
  FOR EACH ROW EXECUTE FUNCTION public.pin_direct_write_authorship();

DROP TRIGGER IF EXISTS absences_pin_authorship ON public.absences;
CREATE TRIGGER absences_pin_authorship BEFORE UPDATE ON public.absences
  FOR EACH ROW EXECUTE FUNCTION public.pin_direct_write_authorship();

DROP TRIGGER IF EXISTS employees_pin_authorship ON public.employees;
CREATE TRIGGER employees_pin_authorship BEFORE UPDATE ON public.employees
  FOR EACH ROW EXECUTE FUNCTION public.pin_direct_write_authorship();

DROP TRIGGER IF EXISTS documents_pin_file_location ON public.documents;
CREATE TRIGGER documents_pin_file_location BEFORE UPDATE ON public.documents
  FOR EACH ROW EXECUTE FUNCTION public.pin_direct_write_authorship();

-- Documentos: o arquivo precisa estar na pasta do próprio candidato.
DROP POLICY IF EXISTS documents_hr_modify ON public.documents;
CREATE POLICY documents_hr_insert ON public.documents FOR INSERT TO authenticated
  WITH CHECK (
    public.is_hr((select auth.uid()))
    AND storage_path LIKE candidate_id::text || '/%'
    AND position('..' in storage_path) = 0
  );
CREATE POLICY documents_hr_update ON public.documents FOR UPDATE TO authenticated
  USING (public.is_hr((select auth.uid())))
  WITH CHECK (public.is_hr((select auth.uid())));
CREATE POLICY documents_hr_delete ON public.documents FOR DELETE TO authenticated
  USING (public.is_hr((select auth.uid())));

-- Um candidato só pode gerar um colaborador.
CREATE UNIQUE INDEX IF NOT EXISTS employees_candidate_unique
  ON public.employees (candidate_id) WHERE candidate_id IS NOT NULL;