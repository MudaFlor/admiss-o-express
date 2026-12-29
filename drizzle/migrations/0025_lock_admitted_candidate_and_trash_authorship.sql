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
    -- Candidato admitido (ou que já gerou colaborador) não volta de situação nem de etapa.
    IF ((NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'admitido')
        OR (NEW.stage IS DISTINCT FROM OLD.stage AND NEW.stage <> 'admitido'))
       AND (OLD.status = 'admitido'
            OR EXISTS (SELECT 1 FROM public.employees e WHERE e.candidate_id = OLD.id)) THEN
      RAISE EXCEPTION 'candidate_already_admitted' USING ERRCODE = 'P0001';
    END IF;
  ELSIF TG_TABLE_NAME = 'documents' THEN
    NEW.candidate_id := OLD.candidate_id;
    NEW.storage_path := OLD.storage_path;
    NEW.uploaded_at := OLD.uploaded_at;
    -- Lixeira: quem excluiu e quando ficam fixos.
    IF NEW.deleted_at IS NULL THEN
      NEW.deleted_by := NULL;
    ELSIF OLD.deleted_at IS NULL THEN
      NEW.deleted_at := now();
      NEW.deleted_by := auth.uid();
    ELSE
      NEW.deleted_at := OLD.deleted_at;
      NEW.deleted_by := OLD.deleted_by;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;