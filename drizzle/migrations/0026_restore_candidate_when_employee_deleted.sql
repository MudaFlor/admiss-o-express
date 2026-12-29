CREATE OR REPLACE FUNCTION public.restore_candidate_after_employee_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_stage public.candidate_stage;
BEGIN
  IF OLD.candidate_id IS NULL THEN
    RETURN OLD;
  END IF;
  IF EXISTS (SELECT 1 FROM public.employees e WHERE e.candidate_id = OLD.candidate_id AND e.id <> OLD.id) THEN
    RETURN OLD;
  END IF;

  SELECT c.stage INTO v_stage
  FROM public.candidates c
  WHERE c.id = OLD.candidate_id AND (c.status = 'admitido' OR c.stage = 'admitido')
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN OLD;
  END IF;

  -- Colaborador excluído: o candidato de origem volta para Aprovado e deixa de ficar travado.
  UPDATE public.candidates SET
    status = 'aprovado',
    stage = 'aprovado',
    admitido = CASE WHEN admitido = 'Sim' THEN 'Em processo' ELSE admitido END,
    stage_updated_at = now(),
    stage_updated_by = auth.uid(),
    stage_note = 'Colaborador excluído; candidato voltou para Aprovado'
  WHERE id = OLD.candidate_id;

  IF v_stage IS DISTINCT FROM 'aprovado'::public.candidate_stage THEN
    INSERT INTO public.candidate_stage_history (candidate_id, from_stage, to_stage, actor_user_id, note)
    VALUES (OLD.candidate_id, v_stage, 'aprovado', auth.uid(), 'Colaborador excluído; candidato voltou para Aprovado');
  END IF;

  RETURN OLD;
END;
$$;

REVOKE ALL ON FUNCTION public.restore_candidate_after_employee_delete() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER employees_restore_candidate_on_delete
AFTER DELETE ON public.employees
FOR EACH ROW EXECUTE FUNCTION public.restore_candidate_after_employee_delete();