CREATE TABLE public.numerology_consultations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL,
  person_name text,
  birth_date date NOT NULL CHECK (birth_date >= DATE '1955-01-01'),
  momento text,
  area text,
  desafios text[] NOT NULL DEFAULT '{}',
  day_number smallint NOT NULL CHECK (day_number BETWEEN 1 AND 9),
  life_path smallint NOT NULL CHECK (life_path BETWEEN 1 AND 9),
  master_number smallint CHECK (master_number IN (11, 22, 33)),
  report jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX numerology_consultations_owner_idx ON public.numerology_consultations (created_by, created_at DESC);
GRANT SELECT, INSERT, DELETE ON public.numerology_consultations TO authenticated;
GRANT ALL ON public.numerology_consultations TO service_role;
ALTER TABLE public.numerology_consultations ENABLE ROW LEVEL SECURITY;
CREATE POLICY numerology_consultations_own_select ON public.numerology_consultations FOR SELECT TO authenticated USING (created_by = auth.uid() AND public.is_hr(auth.uid()));
CREATE POLICY numerology_consultations_own_insert ON public.numerology_consultations FOR INSERT TO authenticated WITH CHECK (created_by = auth.uid() AND public.is_hr(auth.uid()));
CREATE POLICY numerology_consultations_own_delete ON public.numerology_consultations FOR DELETE TO authenticated USING (created_by = auth.uid() AND public.is_hr(auth.uid()));