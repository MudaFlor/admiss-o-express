import { describe, expect, it } from "vitest";
import { isLegacyImportOpen, parseRows, toIsoDate } from "@/lib/import/legacy-import";
import { readAllRows } from "@/lib/import/read-all-rows";

describe("importação de cadastros antigos", () => {
  it("permite CPF repetido em meses diferentes na planilha de candidatos", () => {
    const { rows } = parseRows("candidatos", "Data de inclusão;Nome;CPF\n30/11/2026;Ana;52998224725\n01/12/2026;Ana;52998224725\n01/12/2025;Ana;52998224725");
    expect(rows.filter((row) => row.value)).toHaveLength(3);
  });
  it("rejeita CPF repetido no mesmo mês e ano na planilha de candidatos", () => {
    const { rows } = parseRows("candidatos", "Data de inclusão;Nome;CPF\n01/12/2026;Ana;52998224725\n31/12/2026;Ana;52998224725");
    expect(rows.filter((row) => row.value)).toHaveLength(1);
    expect(rows[1]?.value).toBeNull();
  });
  it("fica disponível só até o prazo", () => {
    expect(isLegacyImportOpen("2027-01-31")).toBe(true);
    expect(isLegacyImportOpen("2027-02-01")).toBe(false);
  });
  it("converte datas brasileiras e rejeita inválidas", () => {
    expect(toIsoDate("05/01/2026")).toBe("2026-01-05");
    expect(toIsoDate("31/02/2026")).toBeNull();
  });
  it("aceita oito algarismos e datas copiadas de outros aplicativos", () => {
    expect(toIsoDate("01022026")).toBe("2026-02-01");
    expect(toIsoDate("2026-2-1")).toBe("2026-02-01");
    expect(toIsoDate("2026-02-01T00:00:00Z")).toBe("2026-02-01");
    expect(toIsoDate(" 01.02.2026 ")).toBe("2026-02-01");
    expect(toIsoDate("31022026")).toBeNull();
    const { rows } = parseRows("candidatos", "Data de inclusão;Nome;CPF\n01022026;Ana;52998224725");
    expect(rows[0]?.value?.data_cadastro).toBe("2026-02-01");
  });
  it("lê planilha colada de colaboradores e exige matrícula única", () => {
    const text = "Matrícula\tNome\tAdmissão\n10\tANA\t02/01/2026\n10\tBIA\t03/01/2026\n\tCAIO\t03/01/2026";
    const { rows } = parseRows("colaboradores", text);
    expect(rows[0]!.value?.matricula).toBe("10");
    expect(rows[1]!.errors).toContain("Matrícula repetida na planilha");
    expect(rows[2]!.errors).toContain("Matrícula obrigatória");
  });
  it("aponta colunas obrigatórias ausentes", () => {
    expect(parseRows("candidatos", "Nome;CPF\nAna;").missing).toEqual(["data_cadastro"]);
  });
  it("reconhece CPFs e matrículas existentes depois dos primeiros 500 cadastros", async () => {
    const saved = Array.from({ length: 1001 }, (_, index) => ({
      cpf: index === 1000 ? "52998224725" : String(index + 1).padStart(11, "0"),
      matricula_esocial: index === 1000 ? "MAT-1001" : `MAT-${index + 1}`,
    }));
    const ranges: number[][] = [];
    const { data, error } = await readAllRows(async (from, to) => {
      ranges.push([from, to]);
      return { data: saved.slice(from, to + 1), error: null };
    });

    expect(error).toBeNull();
    expect(data).toHaveLength(1001);
    expect(new Set((data ?? []).map((row) => row.cpf)).has("52998224725")).toBe(true);
    expect(new Set((data ?? []).map((row) => row.matricula_esocial)).has("MAT-1001")).toBe(true);
    expect(ranges).toEqual([[0, 499], [500, 999], [1000, 1499]]);
  });
});
