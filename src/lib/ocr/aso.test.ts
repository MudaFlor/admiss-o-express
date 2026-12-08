import { describe, expect, it } from "vitest";
import { asoDraft } from "./aso";

describe("Dados do ASO", () => {
  it("preserva separadamente o médico examinador e o médico do PCMSO", () => {
    const data = asoDraft({ medico_aso: "DRA ANA CRM 123", medico_pcmso: "DR JOAO CRM 456" });
    expect(data["medico_aso"]).toBe("DRA ANA CRM 123");
    expect(data["medico_pcmso"]).toBe("DR JOAO CRM 456");
  });
  it("mantém cada exame com a própria data, separada da emissão", () => {
    const exams = "Audiometria — 01/12/2026\nAcuidade visual — 02/12/2026";
    const data = asoDraft({ nome: "MARIA SILVA", data_emissao: "08/12/2026", exames_realizados: exams });
    expect(data["nome"]).toBe("MARIA SILVA");
    expect(data["data_emissao"]).toBe("08/12/2026");
    expect(data["exames_realizados"]).toBe(exams);
  });
  it("mantém campos ausentes vazios para revisão manual sem inventar médico ou exame", () => {
    expect(asoDraft({ medico_aso: "DRA ANA" })).toEqual({ nome: "", data_emissao: "", medico_aso: "DRA ANA", medico_pcmso: "", exames_realizados: "" });
  });
  it("separa em linhas os exames mesmo quando a IA retorna quebras escapadas", () => {
    expect(asoDraft({ exames_realizados: "Audiometria — 01/12/2026\\nAcuidade visual — 02/12/2026" })["exames_realizados"]?.split("\n")).toEqual(["Audiometria — 01/12/2026", "Acuidade visual — 02/12/2026"]);
  });
});