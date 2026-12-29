export const NUMEROLOGY_ETHICS_NOTICE =
  "Leitura simbólica de numerologia, sem comprovação científica. Use apenas para reflexão e autoconhecimento; nunca como critério de recrutamento, avaliação de desempenho, promoção, remuneração ou desligamento.";

export type NumerologyNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type NumerologyMeaning = {
  title: string;
  summary: string;
  tendencies: string[];
  attention: string;
  development: string;
};

export const NUMEROLOGY_MEANINGS: Record<NumerologyNumber, NumerologyMeaning> = {
  1: {
    title: "Iniciativa e liderança",
    summary: "Simbolicamente associado à autonomia, à capacidade de iniciar projetos e à condução de ideias.",
    tendencies: ["Iniciativa", "Liderança", "Autonomia", "Gestão"],
    attention: "Impulsividade, excesso de independência ou dificuldade de considerar outras ideias.",
    development: "Praticar escuta ativa e divisão de responsabilidades antes de conduzir uma decisão.",
  },
  2: {
    title: "Cooperação e mediação",
    summary: "Simbolicamente associado à parceria, à escuta e à construção de consenso entre pessoas.",
    tendencies: ["Cooperação", "Mediação", "Escuta", "Trabalho em equipe"],
    attention: "Evitar conflitos necessários, excesso de acomodação ou dificuldade de impor limites.",
    development: "Expressar opiniões com clareza e combinar gentileza com assertividade.",
  },
  3: {
    title: "Comunicação e criatividade",
    summary: "Simbolicamente associado à expressão de ideias, à criatividade e ao contato com diferentes públicos.",
    tendencies: ["Comunicação", "Criatividade", "Expressão", "Relações públicas"],
    attention: "Dispersão, excesso de exposição ou dificuldade de dar continuidade às ideias.",
    development: "Transformar ideias em entregas com prioridades, prazos e critérios claros.",
  },
  4: {
    title: "Organização e método",
    summary: "Simbolicamente associado à disciplina, aos processos bem estruturados e à construção de estabilidade.",
    tendencies: ["Organização", "Disciplina", "Método", "Processos", "Estabilidade"],
    attention: "Rigidez, resistência a mudanças ou excesso de foco nos detalhes.",
    development: "Testar pequenas melhorias e revisar processos sem perder a consistência.",
  },
  5: {
    title: "Versatilidade e adaptação",
    summary: "Simbolicamente associado ao dinamismo, à flexibilidade e à comunicação em contextos de mudança.",
    tendencies: ["Versatilidade", "Adaptação", "Dinamismo", "Comunicação rápida"],
    attention: "Inquietude, dispersão ou dificuldade de concluir o que foi iniciado.",
    development: "Equilibrar variedade com rotinas mínimas e uma lista curta de prioridades.",
  },
  6: {
    title: "Cuidado e responsabilidade",
    summary: "Simbolicamente associado ao acolhimento, ao senso de dever e à atenção com pessoas e detalhes.",
    tendencies: ["Cuidado", "Responsabilidade", "Atendimento", "Estética"],
    attention: "Assumir demandas demais, excesso de perfeccionismo ou dificuldade de estabelecer limites.",
    development: "Praticar autonomia compartilhada, delegação e cuidado consigo na mesma medida.",
  },
  7: {
    title: "Análise e profundidade",
    summary: "Simbolicamente associado à investigação, à reflexão e ao aprofundamento técnico.",
    tendencies: ["Análise", "Pesquisa", "Profundidade técnica", "Reflexão"],
    attention: "Isolamento, excesso de análise ou dificuldade de comunicar conclusões com simplicidade.",
    development: "Compartilhar descobertas cedo e combinar profundidade com prazos de decisão.",
  },
  8: {
    title: "Estratégia e realização",
    summary: "Simbolicamente associado à visão de resultados, à gestão de recursos e à liderança executiva.",
    tendencies: ["Visão estratégica", "Negócios", "Metas", "Liderança executiva"],
    attention: "Excesso de foco em resultados, controle ou comparação constante de desempenho.",
    development: "Equilibrar metas com escuta, impacto humano e indicadores de qualidade.",
  },
  9: {
    title: "Empatia e propósito",
    summary: "Simbolicamente associado à visão ampla, à contribuição coletiva e ao trabalho com pessoas e cultura.",
    tendencies: ["Visão ampla", "Empatia", "Propósito", "Pessoas e cultura"],
    attention: "Idealização, dificuldade de encerrar ciclos ou colocar as necessidades alheias sempre primeiro.",
    development: "Traduzir propósito em limites, prioridades e ações concretas.",
  },
};

export type BirthNumerology = {
  birthDate: string;
  displayDate: string;
  number: NumerologyNumber;
  meaning: NumerologyMeaning;
  calculation: string;
};

type NumerologyPerson = {
  nome: string;
  numerology: BirthNumerology | null;
};

function normalizedPersonName(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("pt-BR");
}

/** Exibe uma só vez a pessoa com mesmo nome e mesma data de nascimento válida. */
export function uniqueNumerologyPeople<T extends NumerologyPerson>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const birthDate = row.numerology?.birthDate;
    const name = normalizedPersonName(row.nome);
    if (!birthDate || !name) return true;
    const key = `${name}|${birthDate}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export type NumerologyEmployeeStatusFilter = "todos" | "ativos" | "inativos";

type NumerologyStatusPerson = {
  tipo: "candidato" | "colaborador";
  situacao: "ativo" | "inativo" | null;
};

/** Ao filtrar por situação, mostra somente colaboradores; candidatos ficam de fora. */
export function matchesNumerologyEmployeeStatus(row: NumerologyStatusPerson, status: NumerologyEmployeeStatusFilter): boolean {
  if (status === "todos") return true;
  return row.tipo === "colaborador" && row.situacao === (status === "ativos" ? "ativo" : "inativo");
}

function validDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export function parseBirthDate(value: string | null | undefined): { year: number; month: number; day: number; iso: string } | null {
  const input = value?.trim() ?? "";
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ].*)?$/.exec(input);
  const brazilian = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(input);
  const year = Number(iso?.[1] ?? brazilian?.[3]);
  const month = Number(iso?.[2] ?? brazilian?.[2]);
  const day = Number(iso?.[3] ?? brazilian?.[1]);
  if ((!iso && !brazilian) || !validDate(year, month, day)) return null;
  return { year, month, day, iso: `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` };
}

function sumDigits(value: number): number {
  return String(value).split("").reduce((total, digit) => total + Number(digit), 0);
}

/** Soma todos os algarismos da data completa e repete a soma até restar um único algarismo de 1 a 9. */
export function calculateBirthNumerology(value: string | null | undefined): BirthNumerology | null {
  const date = parseBirthDate(value);
  if (!date) return null;
  const digits = `${String(date.day).padStart(2, "0")}${String(date.month).padStart(2, "0")}${date.year}`.split("");
  const firstSum = digits.reduce((total, digit) => total + Number(digit), 0);
  const steps = [firstSum];
  let number = firstSum;
  while (number > 9) {
    number = sumDigits(number);
    steps.push(number);
  }
  if (number < 1 || number > 9) return null;
  const displayDate = `${String(date.day).padStart(2, "0")}/${String(date.month).padStart(2, "0")}/${date.year}`;
  const calculation = `${displayDate} → ${digits.join(" + ")} = ${steps[0]}${steps.slice(1).map((step, index) => ` → ${String(steps[index]).split("").join(" + ")} = ${step}`).join("")}`;
  return { birthDate: date.iso, displayDate, number: number as NumerologyNumber, meaning: NUMEROLOGY_MEANINGS[number as NumerologyNumber], calculation };
}
