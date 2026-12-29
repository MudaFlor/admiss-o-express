import { describe, expect, it } from "vitest";
import {
  candidateCompletion, employeeCompletion, isLegacyImportOpen, matchLegacyEmployee, parseRows, parseSalary, toIsoDate,
  type EmployeeRow, type SavedEmployee,
} from "@/lib/import/legacy-import";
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

describe("completar cadastros existentes pela importação", () => {
  const saved = (over: Partial<SavedEmployee> = {}): SavedEmployee => ({
    id: "e1", matricula_esocial: "10", full_name: "José da Silva", cpf: null, admission_date: "2026-01-02",
    position: "Auxiliar", department: null, termination_date: null, termination_reason: null, ...over,
  });
  const row = (over: Partial<EmployeeRow> = {}): EmployeeRow => ({
    matricula: "10", full_name: "JOSE DA SILVA", cpf: "52998224725", admission_date: "2026-01-02",
    position: "Gerente", department: "Loja", termination_date: null, termination_reason: null, ...over,
  });

  it("mantém o dado do sistema e importa só os campos em branco", () => {
    const { patch, labels } = employeeCompletion(row(), saved());
    expect(patch).toEqual({ cpf: "52998224725", department: "Loja" });
    expect(labels).toEqual(["CPF", "Departamento"]);
  });
  it("não altera nada quando o cadastro já está completo", () => {
    const full = saved({ cpf: "52998224725", department: "RH" });
    expect(employeeCompletion(row(), full).labels).toEqual([]);
  });
  it("identifica o colaborador primeiro pela matrícula", () => {
    const other = saved({ id: "e2", matricula_esocial: "99", full_name: "JOSE DA SILVA" });
    const match = matchLegacyEmployee(row(), [other, saved()]);
    expect(match).toMatchObject({ kind: "completar", by: "matricula", employee: { id: "e1" } });
  });
  it("identifica pelo nome quando a matrícula não é encontrada", () => {
    const match = matchLegacyEmployee(row({ matricula: "77" }), [saved()]);
    expect(match).toMatchObject({ kind: "completar", by: "nome", employee: { id: "e1" } });
  });
  it("inclui como novo quando nem matrícula nem nome existem", () => {
    expect(matchLegacyEmployee(row({ matricula: "77", full_name: "Bia" }), [saved()])).toEqual({ kind: "novo" });
  });
  it("mescla pela matrícula mesmo com outro nome, mas não com outro CPF", () => {
    expect(matchLegacyEmployee(row({ full_name: "Bia" }), [saved()])).toMatchObject({ kind: "completar", by: "matricula" });
    expect(matchLegacyEmployee(row(), [saved({ cpf: "11144477735" })]).kind).toBe("ignorar");
  });
  it("não completa pelo nome quando há homônimos ou outra admissão", () => {
    const twin = saved({ id: "e2", matricula_esocial: "11" });
    expect(matchLegacyEmployee(row({ matricula: "77" }), [saved(), twin]).kind).toBe("ignorar");
    expect(matchLegacyEmployee(row({ matricula: "77", admission_date: "2025-05-05" }), [saved()]).kind).toBe("ignorar");
  });
  it("trata mesmo nome com CPF diferente como outra pessoa", () => {
    expect(matchLegacyEmployee(row({ matricula: "77" }), [saved({ cpf: "11144477735" })])).toEqual({ kind: "novo" });
  });
  it("completa o desligamento em branco sem aceitar data anterior à admissão", () => {
    const ok = employeeCompletion(row({ termination_date: "2026-03-01", termination_reason: "acordo" }), saved());
    expect(ok.patch).toMatchObject({ termination_date: "2026-03-01", termination_reason: "acordo" });
    const bad = employeeCompletion(row({ termination_date: "2025-12-01", termination_reason: "acordo" }), saved());
    expect(bad.patch.termination_date).toBeUndefined();
    expect(bad.patch.termination_reason).toBeUndefined();
  });
  it("lê todos os campos da ficha do colaborador na planilha", () => {
    const header = "Matrícula;Nome;Admissão;Data de nascimento;Sexo;Estado civil;E-mail;Telefone;Endereço;Tipo de contrato;Jornada;Salário;PIS;CTPS;RG;Dados bancários;Observações;Nome da mãe;Naturalidade";
    const line = "10;Ana;02/01/2026;15031990;F;Casada;ana@x.com;11999990000;Rua A, 1;CLT;44h;R$ 2.345,60;12345678901;123/0001;1234567;Banco X;Obs;Maria;Recife";
    const v = parseRows("colaboradores", `${header}\n${line}`).rows[0]!.value!;
    expect(v).toMatchObject({
      birth_date: "1990-03-15", sexo: "Feminino", estado_civil: "Casada", email: "ana@x.com", phone: "(11) 99999-0000",
      address: "Rua A, 1", contract_type: "CLT", work_schedule: "44h", salary: 2345.6, pis: "123.45678.90-1", ctps: "123/0001",
      rg: "1234567", bank_info: "Banco X", notes: "Obs", profile: { nome_mae: "Maria", local_nascimento: "Recife" },
    });
  });
  it("rejeita sexo, nascimento, salário e e-mail inválidos na planilha de colaboradores", () => {
    const check = (col: string, val: string) =>
      parseRows("colaboradores", `Matrícula;Nome;Admissão;${col}\n10;Ana;02/01/2026;${val}`).rows[0]!;
    expect(check("Sexo", "X").errors).toEqual(["Sexo deve ser Masculino ou Feminino"]);
    expect(check("Data de nascimento", "30/02/1990").errors).toEqual(["Data de nascimento inválida"]);
    expect(check("Data de nascimento", "02/01/2026").errors).toEqual(["Nascimento deve ser anterior à admissão"]);
    expect(check("Salário", "abc").errors).toEqual(["Salário inválido"]);
    expect(check("E-mail", "ana").errors).toEqual(["E-mail inválido"]);
    expect(check("Sexo", "masculino").value?.sexo).toBe("Masculino");
  });
  it("interpreta salários nos formatos brasileiros e simples", () => {
    expect(parseSalary("1.500")).toBe(1500);
    expect(parseSalary("1500,5")).toBe(1500.5);
    expect(parseSalary("1500.75")).toBe(1500.75);
    expect(parseSalary("-10")).toBeNull();
  });
  it("completa os demais campos em branco sem trocar o que o sistema já tem", () => {
    const current = saved({ sexo: "Masculino", birth_date: null, salary: 3000, phone: " ", profile_data: { nome_mae: "Rita" } });
    const { patch, labels } = employeeCompletion(row({
      cpf: null, department: null, sexo: "Feminino", birth_date: "1990-03-15", salary: 1000, phone: "(11) 99999-0000",
      address: "Rua A", profile: { nome_mae: "Maria", nome_pai: "João" },
    }), current);
    expect(patch).toEqual({
      birth_date: "1990-03-15", phone: "(11) 99999-0000", address: "Rua A", profile_data: { nome_mae: "Rita", nome_pai: "João" },
    });
    expect(labels).toEqual(["Data de nascimento", "Telefone", "Endereço", "Nome do pai"]);
  });
  it("reconhece os motivos de rescisão antecipada da ficha", () => {
    const v = parseRows("colaboradores", "Matrícula;Nome;Admissão;Data desligamento;Motivo desligamento\n10;Ana;02/01/2026;01/03/2026;Rescisão Antecipada - EMPREGADO").rows[0]!.value!;
    expect(v.termination_reason).toBe("rescisao_antecipada_empregado");
  });
  it("mantém os dados válidos da linha quando só alguns campos são inválidos", () => {
    const r = parseRows("colaboradores", "Matrícula;Nome;Admissão;CPF;Sexo;Telefone;E-mail\n10;José da Silva;99/99/2026;123;X;11999990000;ruim").rows[0]!;
    expect(r.value).toBeNull();
    expect(r.errors).toEqual(["CPF inválido", "Data de admissão inválida", "Sexo deve ser Masculino ou Feminino", "E-mail inválido"]);
    expect(r.lenient).toMatchObject({ matricula: "10", cpf: null, admission_date: "", sexo: null, email: null, phone: "(11) 99999-0000" });
    expect(matchLegacyEmployee(r.lenient!, [saved()])).toMatchObject({ kind: "completar", by: "matricula" });
    expect(employeeCompletion(r.lenient!, saved()).patch).toEqual({ phone: "(11) 99999-0000" });
  });
  it("aceita nome em branco quando a matrícula já existe e recusa linha sem matrícula", () => {
    const blank = parseRows("colaboradores", "Matrícula;Nome;Admissão;Telefone\n10;;02/01/2026;11999990000").rows[0]!;
    expect(matchLegacyEmployee(blank.lenient!, [saved()])).toMatchObject({ kind: "completar", by: "matricula" });
    const noId = parseRows("colaboradores", "Matrícula;Nome;Admissão;Sexo\n;Ana;02/01/2026;X").rows[0]!;
    expect(noId.lenient).toBeNull();
  });
  it("completa só os campos em branco do candidato", () => {
    const { rows } = parseRows("candidatos", "Data de inclusão;Nome;CPF;E-mail;Telefone;Cargo\n01/12/2026;Ana;52998224725;ana@x.com;11999990000;Caixa");
    const { patch, labels } = candidateCompletion(rows[0]!.value!, { id: "c1", email: "antigo@x.com", phone: null, position: " ", cidade: null, departamento: null });
    expect(patch).toEqual({ phone: "11999990000", position: "Caixa" });
    expect(labels).toEqual(["Telefone", "Cargo"]);
  });
});
