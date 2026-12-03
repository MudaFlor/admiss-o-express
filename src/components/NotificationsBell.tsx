import { Bell } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { notificationLabel, timeAgo } from "@/lib/notification-labels";

type Item = { id: string; event: string; created_at: string; candidate_id: string | null; name: string; read: boolean };

async function load(): Promise<{ items: Item[]; userId: string | null }> {
  const { data: u } = await supabase.auth.getUser();
  const userId = u.user?.id ?? null;
  if (!userId) return { items: [], userId };
  const since = new Date(Date.now() - 30 * 86400_000).toISOString();
  const { data: rows } = await supabase
    .from("notifications")
    .select("id, event, created_at, candidate_id, candidates(full_name)")
    .gte("created_at", since)
    .order("created_at", { ascending: false })
    .limit(30);
  const list = rows ?? [];
  const ids = list.map((r) => r.id);
  const { data: reads } = ids.length
    ? await supabase.from("notification_reads").select("notification_id").eq("user_id", userId).in("notification_id", ids)
    : { data: [] as { notification_id: string }[] };
  const readSet = new Set((reads ?? []).map((r) => r.notification_id));
  return {
    userId,
    items: list.map((r) => ({
      id: r.id, event: r.event, created_at: r.created_at, candidate_id: r.candidate_id,
      name: (r.candidates as { full_name?: string } | null)?.full_name ?? "",
      read: readSet.has(r.id),
    })),
  };
}

const toneClass = { default: "bg-primary", success: "bg-emerald-500", danger: "bg-destructive", warning: "bg-amber-500" } as const;

export function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["notifications-bell"], queryFn: load, refetchInterval: 60_000, staleTime: 30_000 });
  const items = q.data?.items ?? [];
  const unread = items.filter((i) => !i.read);

  const markRead = async (ids: string[]) => {
    const userId = q.data?.userId;
    if (!userId || ids.length === 0) return;
    await supabase.from("notification_reads").upsert(ids.map((notification_id) => ({ user_id: userId, notification_id })), { ignoreDuplicates: true });
    qc.invalidateQueries({ queryKey: ["notifications-bell"] });
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon" aria-label="Alertas" className="relative h-9 w-9 text-muted-foreground hover:text-foreground">
          <Bell className="h-[18px] w-[18px]" />
          {unread.length > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-semibold text-destructive-foreground">
              {unread.length > 9 ? "9+" : unread.length}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <span className="text-sm font-semibold">Alertas</span>
          {unread.length > 0 && (
            <button type="button" className="text-xs text-primary hover:underline" onClick={() => markRead(unread.map((i) => i.id))}>
              Marcar todos como lidos
            </button>
          )}
        </div>
        <div className="max-h-96 overflow-y-auto">
          {q.isLoading ? (
            <p className="px-3 py-4 text-sm text-muted-foreground">Carregando...</p>
          ) : items.length === 0 ? (
            <p className="px-3 py-4 text-sm text-muted-foreground">Nenhum alerta nos últimos 30 dias.</p>
          ) : items.map((i) => {
            const { label, tone } = notificationLabel(i.event);
            return (
              <button key={i.id} type="button"
                onClick={() => { void markRead([i.id]); setOpen(false); if (i.candidate_id) navigate({ to: "/candidatos/$id", params: { id: i.candidate_id } }); }}
                className={`flex w-full gap-2 border-b px-3 py-2 text-left last:border-b-0 hover:bg-secondary ${i.read ? "opacity-60" : ""}`}>
                <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i.read ? "bg-muted-foreground/40" : toneClass[tone]}`} />
                <span className="min-w-0">
                  <span className={`block text-sm ${tone === "warning" ? "font-semibold text-amber-600" : "font-medium"}`}>{label}</span>
                  <span className="block truncate text-xs text-muted-foreground">{[i.name, timeAgo(i.created_at)].filter(Boolean).join(" · ")}</span>
                </span>
              </button>
            );
          })}
        </div>
      </PopoverContent>
    </Popover>
  );
}
