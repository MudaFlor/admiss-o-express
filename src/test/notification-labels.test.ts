import { describe, it, expect } from "vitest";
import { notificationLabel, timeAgo } from "@/lib/notification-labels";

describe("notificationLabel", () => {
  it("destaca pedido de exclusão LGPD", () => {
    expect(notificationLabel("candidate.deletion_requested").tone).toBe("warning");
  });
  it("traduz envio de documentos", () => {
    expect(notificationLabel("candidate.submitted").label).toBe("Documentos enviados");
  });
  it("tem rótulo padrão para eventos desconhecidos", () => {
    expect(notificationLabel("x.y").label).toBe("Atualização do candidato");
  });
  it("formata horas", () => {
    expect(timeAgo(new Date(Date.now() - 2 * 3600_000).toISOString())).toBe("há 2 h");
  });
});
