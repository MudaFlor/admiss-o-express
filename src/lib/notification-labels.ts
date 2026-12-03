export type NotificationTone = "default" | "success" | "danger" | "warning";

const LABELS: Record<string, { label: string; tone: NotificationTone }> = {
  "candidate.created": { label: "Novo candidato cadastrado", tone: "default" },
  "candidate.submitted": { label: "Documentos enviados", tone: "success" },
  "candidate.approved": { label: "Candidato aprovado", tone: "success" },
  "candidate.rejected": { label: "Candidato rejeitado", tone: "danger" },
  "candidate.reopened": { label: "Candidato reaberto", tone: "default" },
  "candidate.reminder_sent": { label: "Lembrete de link enviado", tone: "default" },
  "candidate.deletion_requested": { label: "Pedido de exclusão de dados (LGPD)", tone: "warning" },
};

export function notificationLabel(event: string): { label: string; tone: NotificationTone } {
  return LABELS[event] ?? { label: "Atualização do candidato", tone: "default" };
}

export function timeAgo(iso: string, now = Date.now()): string {
  const m = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60000));
  if (m < 1) return "agora";
  if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  return `há ${d} d`;
}
