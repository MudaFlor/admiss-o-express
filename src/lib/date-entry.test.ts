import { describe, expect, it } from "vitest";
import { acceptedDateEntry, dateEntryError, dateEntryToIso, maskDateEntry } from "./date-entry";

describe("preenchimento fluido das datas", () => {
  it("formata os oito algarismos indicados pela Marta", () => {
    expect(maskDateEntry("01022026")).toBe("01/02/2026");
    expect(dateEntryToIso("01022026")).toBe("2026-02-01");
  });
  it.each(["01/02/2026", "1/2/2026", "01-02-2026", "01.02.2026", " 2026-02-01 ", "2026-02-01T00:00:00Z", "01/02/2026 00:00:00"])("aceita data colada: %s", (text) => {
    expect(maskDateEntry(text)).toBe("01/02/2026");
    expect(dateEntryToIso(text)).toBe("2026-02-01");
  });
  it("permite digitação parcial e apagar o conteúdo", () => {
    expect(maskDateEntry("010")).toBe("01/0");
    expect(maskDateEntry("010220")).toBe("01/02/20");
    expect(maskDateEntry("")).toBe("");
    expect(dateEntryToIso("0102")).toBeNull();
  });
  it.each(["31022026", "29022025", "01132026", "00022026", "01020000"])("não aceita uma data inexistente: %s", (text) => {
    expect(dateEntryToIso(text)).toBeNull();
    expect(dateEntryError(maskDateEntry(text))).toBe("Informe uma data válida no formato DD/MM/AAAA.");
  });
  it("aceita ano bissexto", () => expect(dateEntryToIso("29022024")).toBe("2024-02-29"));
  it.each(["0", "01", "010", "0102", "010220", "01/02/202", "30/02/2026", "31/04/2027"])("não emite datas incompletas ou inválidas para salvar ou filtrar: %s", (text) => {
    expect(acceptedDateEntry(text, true)).toBeNull();
    expect(acceptedDateEntry(text, false)).toBeNull();
    expect(dateEntryError(maskDateEntry(text))).not.toBe("");
  });
  it("emite somente a data completa, preservando o contrato do cadastro", () => {
    expect(acceptedDateEntry("01022026", true)).toBe("2026-02-01");
    expect(acceptedDateEntry("01022026", false)).toBe("01/02/2026");
    expect(acceptedDateEntry("", true)).toBe("");
    expect(acceptedDateEntry("", false)).toBe("");
    expect(acceptedDateEntry("01/02/2026", true, "2026-02-02")).toBeNull();
    expect(acceptedDateEntry("01/02/2026", false, undefined, "2026-01-31")).toBeNull();
  });
  it("mantém os limites dos campos", () => {
    expect(dateEntryError("01/02/2026", "2026-02-02")).toBe("Informe uma data a partir de 02/02/2026.");
    expect(dateEntryError("01/02/2026", undefined, "2026-01-31")).toBe("Informe uma data até 31/01/2026.");
    expect(dateEntryError("01/02/2026", "2026-01-01", "2026-12-31")).toBe("");
  });
});