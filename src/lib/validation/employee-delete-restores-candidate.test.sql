-- Database regression test: every row is rolled back by the final RAISE; nothing is kept.
-- Expected message: TEST_RESULT deleted=1 status=aprovado stage=aprovado admitido=Em processo
DO $$
DECLARE
  v_admin uuid := (SELECT user_id FROM public.user_roles WHERE role = 'admin' LIMIT 1);
  v_c uuid; v_e uuid; v_n int; r record;
BEGIN
  INSERT INTO public.candidates (created_by, full_name) VALUES (v_admin, 'ZZ TESTE EXCLUSAO') RETURNING id INTO v_c;
  INSERT INTO public.employees (created_by, full_name, admission_date, candidate_id, matricula_esocial)
    VALUES (v_admin, 'ZZ TESTE EXCLUSAO', current_date, v_c, 'ZZTESTE99991') RETURNING id INTO v_e;
  UPDATE public.candidates SET status = 'admitido', stage = 'admitido', admitido = 'Sim' WHERE id = v_c;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  DELETE FROM public.employees WHERE id = v_e;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  EXECUTE 'RESET ROLE';

  SELECT status, stage, admitido INTO r FROM public.candidates WHERE id = v_c;
  RAISE EXCEPTION 'TEST_RESULT deleted=% status=% stage=% admitido=%', v_n, r.status, r.stage, r.admitido;
END $$;
