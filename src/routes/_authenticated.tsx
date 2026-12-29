import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { useNavigate } from "@tanstack/react-router";
import { ShieldAlert, Loader2 } from "lucide-react";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { AppTopbar } from "@/components/AppTopbar";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useRoles } from "@/hooks/useRole";

export const Route = createFileRoute("/_authenticated")({
  // A sessão fica no navegador (localStorage); sem isso o servidor nunca a enxerga
  // e qualquer link direto cai no login e depois no dashboard.
  ssr: false,
  beforeLoad: async ({ location }) => {
    const { data } = await supabase.auth.getSession();
    if (!data.session) {
      throw redirect({ to: "/login", search: { redirect: location.href } as never });
    }
    // Contas de candidato (sem papel de RH) vão direto ao portal restrito.
    const uid = data.session.user.id;
    const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", uid);
    if (!roles || roles.length === 0) {
      const isCandidate = data.session.user.user_metadata?.account_type === "candidato";
      const { data: cand } = await supabase.from("candidates").select("id").eq("user_id", uid).maybeSingle();
      if (isCandidate || cand) throw redirect({ to: "/portal" });
    }
  },
  component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
  const navigate = useNavigate();
  const { data, isLoading } = useRoles();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!data || data.roles.length === 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="max-w-md space-y-4 rounded-2xl border bg-card p-8 text-center">
          <ShieldAlert className="mx-auto h-10 w-10 text-primary" />
          <h1 className="text-xl font-semibold">Acesso aguardando aprovação</h1>
          <p className="text-sm text-muted-foreground">
            Sua conta foi criada, mas ainda não possui permissão para acessar o workspace.
            Um administrador precisa liberar seu acesso em Configurações › Equipe.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
            <Button variant="outline" onClick={() => navigate({ to: "/portal" })}>
              Sou candidato
            </Button>
            <Button
              variant="outline"
              onClick={async () => {
                await supabase.auth.signOut();
                navigate({ to: "/login" });
              }}
            >
              Sair
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-background">
        <AppSidebar />
        <div className="flex flex-1 flex-col min-w-0">
          <AppTopbar />
          <main className="flex-1 p-4 md:p-8">
            <Outlet />
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}