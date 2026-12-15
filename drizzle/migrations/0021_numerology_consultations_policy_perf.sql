DROP POLICY numerology_consultations_own_select ON public.numerology_consultations;
DROP POLICY numerology_consultations_own_insert ON public.numerology_consultations;
DROP POLICY numerology_consultations_own_delete ON public.numerology_consultations;
CREATE POLICY numerology_consultations_own_select ON public.numerology_consultations FOR SELECT TO authenticated USING (created_by = (select auth.uid()) AND (select public.is_hr((select auth.uid()))));
CREATE POLICY numerology_consultations_own_insert ON public.numerology_consultations FOR INSERT TO authenticated WITH CHECK (created_by = (select auth.uid()) AND (select public.is_hr((select auth.uid()))));
CREATE POLICY numerology_consultations_own_delete ON public.numerology_consultations FOR DELETE TO authenticated USING (created_by = (select auth.uid()) AND (select public.is_hr((select auth.uid()))));