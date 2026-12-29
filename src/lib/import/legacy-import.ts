/** Importação temporária de cadastros antigos: parser de planilha colada/CSV e validação pura. */
import { formatPhone, formatPis, isValidCpf } from "@/lib/cpf";
import { candidateCpfMonthKey } from "@/lib/validation/candidate-cpf-month";
import { dateEntryToIso } from "@/lib/date-entry";

/** Último dia (inclusive, horário de São Paulo) em que a importação fica disponível. */
export const LEGACY_IMPORT_UNTIL = "2027-01-31";
export const LEGACY_IMPORT_MAX_ROWS = 500;

export function isLegacyImportOpen(today: string): boolean {
  return today <= LEGACY_IMPORT_UNTIL;
}

export type ImportKind = "candidatos" | "colaboradores";

const strip = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

const HEADERS: Record<ImportKind, Record<string, string[]>> = {
  candidatos: {
    data_cadastro: ["datadeinclusao", "datainclusao", "datacadastro", "datadecadastro", "data"],
    full_name: ["nome", "nomecompleto"],
    cpf: ["cpf"],
    email: ["email"],
    phone: ["telefone", "celular", "whatsapp", "fone"],
    position: ["cargo", "vaga"],
    cidade: ["cidade"],
    departamento: ["departamento", "setor"],
    status: ["status", "situacao"],
  },
  colaboradores: {
    matricula: ["matricula", "id", "idmatricula", "matriculaesocial", "codigo"],
    full_name: ["nome", "nomecompleto"],
    cpf: ["cpf"],
    admission_date: ["admissao", "dataadmissao", "datadeadmissao"],
    position: ["cargo", "funcao"],
    department: ["departamento", "setor"],
    termination_date: ["desligamento", "datadesligamento", "datadedesligamento"],
    termination_reason: ["motivo", "motivodesligamento", "motivododesligamento"],
    rg: ["rg", "identidade"],
    birth_date: ["nascimento", "datanascimento", "datadenascimento", "dtnascimento"],
    sexo: ["sexo", "genero"],
    estado_civil: ["estadocivil"],
    email: ["email"],
    phone: ["telefone", "celular", "whatsapp", "fone"],
    address: ["endereco", "enderecocompleto"],
    contract_type: ["tipodecontrato", "tipocontrato", "contrato"],
    work_schedule: ["jornada", "jornadadetrabalho", "horario"],
    salary: ["salario", "salariors", "remuneracao"],
    pis: ["pis", "pispasep", "nit"],
    ctps: ["ctps", "carteiradetrabalho"],
    bank_info: ["dadosbancarios", "banco"],
    notes: ["observacoes", "observacoesdodp", "observacao", "obs"],
    nome_mae: ["nomedamae", "nomemae", "mae"],
    nome_pai: ["nomedopai", "nomepai", "pai"],
    local_nascimento: ["naturalidade", "localdenascimento", "localnascimento"],
    rg_emissao: ["emissaodorg", "rgemissao", "dataemissaorg", "datadeemissaodorg"],
  },
};

/** Campos de texto livre do colaborador aceitos pela planilha, na ordem da ficha. */
export const EMPLOYEE_TEXT_FIELDS = [
  ["rg", "RG"], ["estado_civil", "Estado civil"], ["address", "Endereço"], ["contract_type", "Tipo de contrato"],
  ["work_schedule", "Jornada"], ["ctps", "CTPS"], ["bank_info", "Dados bancários"], ["notes", "Observações do DP"],
] as const;
/** Dados complementares da ficha, guardados à parte do cadastro principal. */
export const EMPLOYEE_PROFILE_FIELDS = [
  ["nome_mae", "Nome da mãe"], ["nome_pai", "Nome do pai"], ["local_nascimento", "Naturalidade"], ["rg_emissao", "Emissão do RG"],
] as const;
export type EmployeeTextKey = (typeof EMPLOYEE_TEXT_FIELDS)[number][0];
export type EmployeeProfileKey = (typeof EMPLOYEE_PROFILE_FIELDS)[number][0];
const MAX_TEXT = 2000;

export const TEMPLATE_COLUMNS: Record<ImportKind, string[]> = {
  candidatos: ["Data de inclusão", "Nome", "CPF", "E-mail", "Telefone", "Cargo", "Cidade", "Departamento", "Status"],
  colaboradores: [
    "Matrícula", "Nome", "CPF", "Admissão", "Cargo", "Departamento", "Data desligamento", "Motivo desligamento",
    "RG", "Data de nascimento", "Sexo", "Estado civil", "E-mail", "Telefone", "Endereço", "Tipo de contrato", "Jornada",
    "Salário", "PIS", "CTPS", "Dados bancários", "Observações", "Nome da mãe", "Nome do pai", "Naturalidade", "Emissão do RG",
  ],
};

/** Divide texto colado do Excel (tab) ou CSV (; ou ,), respeitando aspas. */
export function parseTable(text: string): string[][] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n").filter((l) => l.trim() !== "");
  const first = lines[0] ?? "";
  const sep = first.includes("\t") ? "\t" : first.includes(";") ? ";" : ",";
  return lines.map((line) => {
    const out: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i]!;
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') { cur += '"'; i++; } else quoted = !quoted;
      } else if (ch === sep && !quoted) { out.push(cur.trim()); cur = ""; }
      else cur += ch;
    }
    out.push(cur.trim());
    return out;
  });
}

/** Aceita datas coladas e oito algarismos; devolve aaaa-mm-dd válido ou null. */
export function toIsoDate(v: string): string | null {
  const s = v.trim();
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  return dateEntryToIso(iso ? `${iso[1]}-${iso[2]!.padStart(2, "0")}-${iso[3]!.padStart(2, "0")}` : s);
}

const STATUS: Record<string, "pendente" | "em_analise" | "aprovado" | "rejeitado" | "admitido"> = {
  pendente: "pendente", emanalise: "em_analise", analise: "em_analise", aprovado: "aprovado",
  rejeitado: "rejeitado", reprovado: "rejeitado", admitido: "admitido", contratado: "admitido",
};
const REASONS: Record<string, string> = {
  pedidodedemissao: "pedido_demissao", pedidodemissao: "pedido_demissao", semjustacausa: "sem_justa_causa",
  justacausa: "justa_causa", fimdeexperiencia: "fim_experiencia", fimexperiencia: "fim_experiencia", acordo: "acordo",
  terminodeexperiencia: "fim_experiencia", demissaosemjustacausa: "sem_justa_causa", demissaocomjustacausa: "justa_causa",
  acordoentreaspartes: "acordo",
  rescisaoantecipadaempregado: "rescisao_antecipada_empregado", rescisaoantecipadaempregador: "rescisao_antecipada_empregador",
};
const SEX: Record<string, "Masculino" | "Feminino"> = {
  m: "Masculino", masc: "Masculino", masculino: "Masculino", homem: "Masculino",
  f: "Feminino", fem: "Feminino", feminino: "Feminino", mulher: "Feminino",
};

/** Salário em reais: aceita "R$ 1.234,56", "1234,56", "1234.56" e "1.500"; null quando não é um valor válido. */
export function parseSalary(v: string): number | null {
  let s = v.replace(/r\$/i, "").replace(/\s/g, "");
  if (s.includes(",")) s = s.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && n < 10_000_000 ? Math.round(n * 100) / 100 : null;
}

export type CandidateRow = {
  data_cadastro: string; full_name: string; cpf: string | null; email: string | null; phone: string | null;
  position: string | null; cidade: string | null; departamento: string | null;
  status: "pendente" | "em_analise" | "aprovado" | "rejeitado" | "admitido";
};
export type EmployeeRow = {
  matricula: string; full_name: string; cpf: string | null; admission_date: string; position: string | null;
  department: string | null; termination_date: string | null; termination_reason: string | null;
} & EmployeeExtra;
/** Demais campos da ficha; todos opcionais na planilha. */
export type EmployeeExtra = Partial<Record<EmployeeTextKey, string | null>> & {
  birth_date?: string | null; sexo?: string | null; email?: string | null; phone?: string | null; pis?: string | null;
  salary?: number | null; profile?: Partial<Record<EmployeeProfileKey, string>>;
};
/** `lenient`: linha de colaborador com erro só em campos; os inválidos vêm vazios e ela serve apenas para completar uma matrícula já cadastrada. */
export type ParsedRow<T> = { line: number; value: T | null; errors: string[]; lenient?: T | null };

function mapHeader(kind: ImportKind, header: string[]) {
  const idx: Record<string, number> = {};
  header.forEach((h, i) => {
    const k = strip(h);
    for (const [field, names] of Object.entries(HEADERS[kind])) if (idx[field] === undefined && names.includes(k)) idx[field] = i;
  });
  return idx;
}

export function parseRows(kind: "candidatos", text: string): { rows: ParsedRow<CandidateRow>[]; missing: string[] };
export function parseRows(kind: "colaboradores", text: string): { rows: ParsedRow<EmployeeRow>[]; missing: string[] };
export function parseRows(kind: ImportKind, text: string) {
  const table = parseTable(text);
  const [header, ...body] = table;
  const idx = mapHeader(kind, header ?? []);
  const required = kind === "candidatos" ? ["full_name", "data_cadastro"] : ["matricula", "full_name", "admission_date"];
  const missing = required.filter((r) => idx[r] === undefined);
  if (missing.length) return { rows: [], missing };
  const get = (cells: string[], f: string) => { const i = idx[f]; return i === undefined ? "" : (cells[i] ?? "").trim(); };
  const seenKey = new Set<string>();
  const rows = body.map((cells, n): ParsedRow<CandidateRow> | ParsedRow<EmployeeRow> => {
    const errors: string[] = [];
    const line = n + 2;
    const name = get(cells, "full_name");
    if (name.length < 2) errors.push("Nome obrigatório");
    const cpfRaw = get(cells, "cpf").replace(/\D/g, "");
    const cpf = cpfRaw ? cpfRaw.padStart(11, "0") : null;
    if (cpf && !isValidCpf(cpf)) errors.push("CPF inválido");
    if (kind === "candidatos") {
      const date = toIsoDate(get(cells, "data_cadastro"));
      if (!date) errors.push("Data de inclusão inválida");
      const email = get(cells, "email") || null;
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push("E-mail inválido");
      const st = get(cells, "status");
      const status = st ? STATUS[strip(st)] : "pendente";
      if (!status) errors.push("Status desconhecido");
      if (cpf && date) {
        const key = candidateCpfMonthKey(cpf, date);
        if (seenKey.has(key)) errors.push("CPF repetido no mesmo mês de inclusão na planilha");
        seenKey.add(key);
      }
      const value: CandidateRow | null = errors.length ? null : {
        data_cadastro: date!, full_name: name, cpf, email, phone: get(cells, "phone") || null,
        position: get(cells, "position") || null, cidade: get(cells, "cidade") || null,
        departamento: get(cells, "departamento") || null, status: status!,
      };
      return { line, value, errors };
    }
    const matricula = get(cells, "matricula");
    let fatal = false; // sem matrícula utilizável a linha não identifica ninguém
    if (!matricula) { errors.push("Matrícula obrigatória"); fatal = true; }
    else { const k = matricula.toLowerCase(); if (seenKey.has(k)) { errors.push("Matrícula repetida na planilha"); fatal = true; } seenKey.add(k); }
    const adm = toIsoDate(get(cells, "admission_date"));
    if (!adm) errors.push("Data de admissão inválida");
    const termRaw = get(cells, "termination_date");
    const term = termRaw ? toIsoDate(termRaw) : null;
    if (termRaw && !term) errors.push("Data de desligamento inválida");
    if (term && adm && term < adm) errors.push("Desligamento antes da admissão");
    const reasonRaw = get(cells, "termination_reason");
    const reason = reasonRaw ? REASONS[strip(reasonRaw)] ?? null : null;
    if (reasonRaw && !reason) errors.push("Motivo de desligamento desconhecido");
    const birthRaw = get(cells, "birth_date");
    const birth = birthRaw ? toIsoDate(birthRaw) : null;
    if (birthRaw && !birth) errors.push("Data de nascimento inválida");
    if (birth && adm && birth >= adm) errors.push("Nascimento deve ser anterior à admissão");
    const sexRaw = get(cells, "sexo");
    const sexo = sexRaw ? SEX[strip(sexRaw)] ?? null : null;
    if (sexRaw && !sexo) errors.push("Sexo deve ser Masculino ou Feminino");
    let email = get(cells, "email") || null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { errors.push("E-mail inválido"); email = null; }
    const pisRaw = get(cells, "pis").replace(/\D/g, "");
    if (pisRaw.length > 11) errors.push("PIS deve ter 11 algarismos");
    const pis = pisRaw && pisRaw.length <= 11 ? formatPis(pisRaw.padStart(11, "0")) : null;
    const salaryRaw = get(cells, "salary");
    const salary = salaryRaw ? parseSalary(salaryRaw) : null;
    if (salaryRaw && salary === null) errors.push("Salário inválido");
    const phoneRaw = get(cells, "phone");
    const text: Partial<Record<EmployeeTextKey, string | null>> = {};
    for (const [key, label] of EMPLOYEE_TEXT_FIELDS) {
      const v = get(cells, key);
      if (v.length > MAX_TEXT) errors.push(`${label} muito longo`);
      text[key] = v && v.length <= MAX_TEXT ? v : null;
    }
    const profile: Partial<Record<EmployeeProfileKey, string>> = {};
    for (const [key, label] of EMPLOYEE_PROFILE_FIELDS) {
      const v = get(cells, key);
      if (v.length > MAX_TEXT) errors.push(`${label} muito longo`);
      else if (v) profile[key] = v;
    }
    // Só valores válidos; cada campo com erro fica vazio (sem erros, é a linha inteira).
    const fields: EmployeeRow = {
      matricula, full_name: name.length < 2 ? "" : name, cpf: cpf && isValidCpf(cpf) ? cpf : null, admission_date: adm ?? "",
      position: get(cells, "position") || null, department: get(cells, "department") || null,
      termination_date: term && adm && term < adm ? null : term, termination_reason: reason,
      ...text, birth_date: birth && adm && birth >= adm ? null : birth, sexo, email,
      phone: phoneRaw ? formatPhone(phoneRaw) : null, pis, salary, profile,
    };
    return { line, value: errors.length ? null : fields, errors, lenient: errors.length && !fatal ? fields : null };
  });
  return { rows, missing };
}

/* ---------- Completar cadastros existentes: só campos em branco, nunca sobrescreve ---------- */

export const isBlankField = (v: unknown) => v == null || (typeof v === "string" && v.trim() === "");

/** Nome comparável: sem acentos, maiúsculo e com espaços simples. */
export const normalizePersonName = (v: string | null | undefined) =>
  (v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

const digits = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");
const sameMatricula = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();

export type SavedEmployee = {
  id: string; matricula_esocial: string | null; full_name: string; cpf: string | null; admission_date: string | null;
  position: string | null; department: string | null; termination_date: string | null; termination_reason: string | null;
} & Partial<Record<EmployeeTextKey, string | null>> & {
  birth_date?: string | null; sexo?: string | null; email?: string | null; phone?: string | null; pis?: string | null;
  salary?: number | null; profile_data?: unknown;
};
export type EmployeeMatch =
  | { kind: "novo" }
  | { kind: "completar"; employee: SavedEmployee; by: "matricula" | "nome" }
  | { kind: "ignorar"; reason: string };

/** Identifica o colaborador da planilha no cadastro: primeiro pela matrícula (ID), depois pelo nome. */
export function matchLegacyEmployee(row: EmployeeRow, saved: SavedEmployee[]): EmployeeMatch {
  const cpfConflict = (e: SavedEmployee) => !!row.cpf && !!digits(e.cpf) && digits(e.cpf) !== row.cpf;
  const name = normalizePersonName(row.full_name);

  const byId = saved.find((e) => !isBlankField(e.matricula_esocial) && sameMatricula(e.matricula_esocial, row.matricula));
  if (byId) {
    if (cpfConflict(byId)) return { kind: "ignorar", reason: "Matrícula já cadastrada com outro CPF; confira antes de completar" };
    // Matrícula igual basta para mesclar (decisão da Marta): o nome do sistema é mantido mesmo se o da planilha for outro.
    return { kind: "completar", employee: byId, by: "matricula" };
  }

  const byName = saved.filter((e) => normalizePersonName(e.full_name) === name && !cpfConflict(e));
  if (byName.length === 0) return { kind: "novo" };
  if (byName.length > 1) return { kind: "ignorar", reason: "Mais de um colaborador com este nome; confira a matrícula" };
  const found = byName[0]!;
  if (isBlankField(found.matricula_esocial) || found.admission_date === row.admission_date)
    return { kind: "completar", employee: found, by: "nome" };
  return { kind: "ignorar", reason: "Nome já cadastrado com outra matrícula e outra data de admissão; confira manualmente" };
}

export type EmployeePatch = {
  matricula_esocial?: string; cpf?: string; position?: string; department?: string;
  termination_date?: string; termination_reason?: string;
  birth_date?: string; sexo?: string; email?: string; phone?: string; pis?: string;
  salary?: number; profile_data?: Record<string, unknown>;
} & Partial<Record<EmployeeTextKey, string>>;
type EmployeePatchTextKey = Exclude<keyof EmployeePatch, "salary" | "profile_data">;

/** Campos da planilha que preenchem lacunas do colaborador; o que já tem dado no sistema fica como está. */
export function employeeCompletion(row: EmployeeRow, saved: SavedEmployee): { patch: EmployeePatch; labels: string[] } {
  const patch: EmployeePatch = {};
  const labels: string[] = [];
  const fill = (key: EmployeePatchTextKey, label: string, current: unknown, incoming: string | null) => {
    if (!isBlankField(current) || isBlankField(incoming)) return;
    patch[key] = incoming!;
    labels.push(label);
  };
  fill("matricula_esocial", "Matrícula", saved.matricula_esocial, row.matricula);
  fill("cpf", "CPF", saved.cpf, row.cpf);
  fill("position", "Cargo", saved.position, row.position);
  fill("department", "Departamento", saved.department, row.department);
  const admission = saved.admission_date || row.admission_date;
  if (!row.termination_date || row.termination_date >= admission)
    fill("termination_date", "Data de desligamento", saved.termination_date, row.termination_date);
  // Motivo só entra quando o colaborador está (ou ficará) desligado.
  if (!isBlankField(saved.termination_date) || patch.termination_date)
    fill("termination_reason", "Motivo do desligamento", saved.termination_reason, row.termination_reason);
  // Nascimento só entra se for anterior à admissão que já está no sistema.
  if (!row.birth_date || row.birth_date < admission) fill("birth_date", "Data de nascimento", saved.birth_date, row.birth_date ?? null);
  fill("sexo", "Sexo", saved.sexo, row.sexo ?? null);
  fill("email", "E-mail", saved.email, row.email ?? null);
  fill("phone", "Telefone", saved.phone, row.phone ?? null);
  fill("pis", "PIS", saved.pis, row.pis ?? null);
  for (const [key, label] of EMPLOYEE_TEXT_FIELDS) fill(key, label, saved[key], row[key] ?? null);
  if (saved.salary == null && row.salary != null) { patch.salary = row.salary; labels.push("Salário"); }
  const current = saved.profile_data && typeof saved.profile_data === "object" && !Array.isArray(saved.profile_data)
    ? (saved.profile_data as Record<string, unknown>) : {};
  const added: Record<string, string> = {};
  for (const [key, label] of EMPLOYEE_PROFILE_FIELDS) {
    const incoming = row.profile?.[key];
    if (!isBlankField(current[key]) || isBlankField(incoming)) continue;
    added[key] = incoming!;
    labels.push(label);
  }
  if (Object.keys(added).length) patch.profile_data = { ...current, ...added };
  return { patch, labels };
}

export type SavedCandidate = {
  id: string; email: string | null; phone: string | null; position: string | null;
  cidade: string | null; departamento: string | null;
};
export type CandidatePatch = { email?: string; phone?: string; position?: string; cidade?: string; departamento?: string };

/** Campos da planilha que preenchem lacunas do candidato já cadastrado (mesmo CPF e mês de inclusão). */
export function candidateCompletion(row: CandidateRow, saved: SavedCandidate): { patch: CandidatePatch; labels: string[] } {
  const patch: CandidatePatch = {};
  const labels: string[] = [];
  const fields: [keyof CandidatePatch, string][] = [
    ["email", "E-mail"], ["phone", "Telefone"], ["position", "Cargo"], ["cidade", "Cidade"], ["departamento", "Departamento"],
  ];
  for (const [key, label] of fields) {
    const incoming = row[key];
    if (!isBlankField(saved[key]) || isBlankField(incoming)) continue;
    patch[key] = incoming!;
    labels.push(label);
  }
  return { patch, labels };
}
