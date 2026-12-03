CREATE TABLE public.notification_reads (
  user_id uuid NOT NULL,
  notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, notification_id)
);
GRANT SELECT, INSERT, DELETE ON public.notification_reads TO authenticated;
GRANT ALL ON public.notification_reads TO service_role;
ALTER TABLE public.notification_reads ENABLE ROW LEVEL SECURITY;
CREATE POLICY notification_reads_own_select ON public.notification_reads FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY notification_reads_own_insert ON public.notification_reads FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid() AND public.is_hr(auth.uid()));
CREATE POLICY notification_reads_own_delete ON public.notification_reads FOR DELETE TO authenticated USING (user_id = auth.uid());