// OCR provider — extração real via Lovable AI Gateway (Gemini Vision).
// Regras estritas: nunca inventar dados; retornar null quando não houver evidência.

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { isValidCpf, normalizeCpf } from "@/lib/cpf";
import type { Database } from "@/integrations/supabase/types";
import { DEPENDENT_CERTIFICATE_FIELDS, DEPENDENT_CERTIFICATE_INSTRUCTION, formatCivilRegistration } from "@/lib/dependent-record";
import { ASO_FIELDS, ASO_INSTRUCTION, normalizeAsoExams } from "@/lib/ocr/aso";

export type DocumentType = Database["public"]["Enums"]["document_type"];

export interface OcrResult {
  fields: Record<string, string>;
  confidence: number;
  evidences?: Record<string, string>;
  field_confidences?: Record<string, number>;
  status: "sucesso" | "falha";
  motivo?: string;
}

// Campos esperados por tipo de documento. Tipos com lista vazia não passam por OCR.
const FIELDS_BY_TYPE: Record<DocumentType, string[]> = {
  aso: ASO_FIELDS,
  rg: ["nome", "rg", "cpf", "orgao_emissor", "data_emissao", "sexo", "data_nascimento", "nacionalidade", "naturalidade", "nome_mae", "nome_pai", "validade"],
  cpf: ["nome", "cpf", "data_emissao", "sexo", "data_nascimento", "nacionalidade"],
  cnh: ["nome", "cpf", "numero_registro", "categoria", "data_emissao", "sexo", "data_nascimento", "nacionalidade", "validade"],
  comprovante_residencia: ["titular", "logradouro", "numero", "complemento", "bairro", "cidade", "uf", "cep", "emissor", "data_emissao"],
  titulo_eleitor: ["nome", "inscricao", "zona", "secao", "data_nascimento"],
  certidao: ["nome", "nome_pai", "nome_mae", "data_nascimento", "estado_civil", "conjuge", "conjuge_nome_pai", "conjuge_nome_mae", "registro", "livro", "folha", "termo", "data_emissao", "cidade_emissao"],
  pis_pasep: ["nome", "pis", "nit"],
  cartao_sus: ["nome", "numero_sus"],
  curriculo: [],
  ctps: ["termo_ctps_digital", "nome", "data_emissao", "cpf"],
  foto_3x4: [],
  reservista: [],
  escolaridade: [],
  certificado_curso: [],
  vacinacao_covid: [],
  dependente_certidao: DEPENDENT_CERTIFICATE_FIELDS,
  dependente_rg_cpf: ["nome", "rg", "cpf", "data_nascimento"],
  dependente_vacinacao: [],
  dependente_escolar: [],
};

const SYSTEM_PROMPT = `Você é um sistema especializado em extração de dados de documentos.

OBJETIVO: Extrair informações exclusivamente a partir do conteúdo visível no documento enviado.

REGRAS OBRIGATÓRIAS:
- Utilize apenas informações claramente visíveis na imagem/OCR.
- NUNCA invente, complete, estime, deduza ou corrija informações ausentes.
- NUNCA utilize exemplos fictícios.
- Se um dado não estiver presente, estiver cortado, desfocado ou ilegível, retorne null.
- Se houver qualquer dúvida sobre uma informação, retorne null.
- Não faça inferências baseadas em contexto.
- Não assuma nomes, números, datas ou documentos.
- Para cada campo extraído, informe também o trecho exato encontrado no documento (evidencia).
- Se a qualidade impedir leitura confiável de mais de 20% das informações, retorne status "falha".
- Valide formatos: CPF (11 dígitos), datas (DD/MM/AAAA). Caso inválido, retorne null.
- Retorne APENAS JSON válido, sem comentários ou texto adicional.

FORMATO DE RESPOSTA (sucesso):
{ "status": "sucesso", "dados": { "<campo>": { "valor": "...", "evidencia": "..." } | null } }

FORMATO DE RESPOSTA (falha):
{ "status": "falha", "motivo": "Documento ilegível ou informações insuficientes" }

A precisão é mais importante do que a completude. Nunca preencha campos com suposições.`;

function buildExtractionTool(type: DocumentType) {
  const fields = FIELDS_BY_TYPE[type];
  const fieldSchema = {
    anyOf: [
      {
        type: "object",
        properties: {
          valor: { type: "string" },
          evidencia: { type: "string" },
          confianca: { type: "number" },
        },
        required: ["valor", "evidencia", "confianca"],
        additionalProperties: false,
      },
      { type: "null" },
    ],
  };
  const dados: Record<string, unknown> = {};
  for (const f of fields) dados[f] = fieldSchema;

  return {
    type: "function" as const,
    function: {
      name: "extrair_documento",
      description: `Extrai dados estruturados de um documento ${type}.`,
      parameters: {
        type: "object",
        properties: {
          status: { type: "string", enum: ["sucesso", "falha"] },
          motivo: { type: ["string", "null"] },
          dados: {
            type: ["object", "null"],
            properties: dados,
            required: fields,
            additionalProperties: false,
          },
        },
        required: ["status", "motivo", "dados"],
        additionalProperties: false,
      },
    },
  };
}

function userInstruction(type: DocumentType): string {
  const fields = FIELDS_BY_TYPE[type].join(", ");
  const labels: Record<DocumentType, string> = {
    aso: ASO_INSTRUCTION,
    rg: "Documento de Identidade — RG tradicional OU Carteira de Identidade Nacional (CIN). Na CIN o número do RG pode aparecer como 'Nº' ou estar ausente — nesse caso retorne null para 'rg' e preencha 'cpf'.",
    cpf: "Cadastro de Pessoa Física (CPF)",
    cnh: "Carteira Nacional de Habilitação (CNH) — modelo antigo ou novo (CNH Digital/e-CNH).",
    comprovante_residencia: "Comprovante de Residência. Separe logradouro, número, complemento, bairro, cidade, UF e CEP quando possível.",
    titulo_eleitor: "Título de Eleitor — extraia inscrição (apenas dígitos), zona e seção.",
    certidao: "Certidão de Nascimento ou Casamento — extraia filiação, estado civil, eventual cônjuge e dados do registro (registro, livro, folha, termo). REGRA CRÍTICA DE FILIAÇÃO: 'nome_pai' e 'nome_mae' são SEMPRE os pais da pessoa em 'nome' (o titular). Na certidão de CASAMENTO há dois contraentes/nubentes, cada um com sua própria filiação: identifique qual bloco de filiação está junto ao nome do titular e use somente ele; os pais do cônjuge NUNCA vão em 'nome_pai'/'nome_mae' — coloque-os em 'conjuge_nome_pai'/'conjuge_nome_mae'. Se não for possível ter certeza de qual filiação pertence ao titular, retorne null. 'data_emissao' = data em que a certidão foi emitida/expedida pelo cartório (ex.: 'O referido é verdade e dou fé', data junto à assinatura do oficial, 'Data de emissão'); NÃO use a data do nascimento, do casamento nem do registro. 'cidade_emissao' = município do cartório que emitiu a certidão (ex.: no cabeçalho do Registro Civil ou junto à data de emissão, 'Cidade - UF'); retorne só o nome da cidade e UF quando visíveis.",
    pis_pasep: "Cartão PIS/PASEP ou NIT — extraia os números encontrados.",
    cartao_sus: "Cartão Nacional de Saúde (CNS/SUS) — extraia o número do cartão SUS (15 dígitos).",
    curriculo: "Currículo",
    ctps: "Carteira de Trabalho Digital (CTPS Digital) — em 'termo_ctps_digital' copie literalmente o texto 'Carteira de Trabalho Digital' SOMENTE se essa expressão estiver escrita no arquivo; caso contrário (ex.: carteira física/livreto), retorne null. Extraia também nome do titular, CPF e data de emissão somente quando visíveis. Não confunda data de emissão com data de geração do arquivo, admissão ou contratos. Se não houver emissão explícita, retorne null.",
    foto_3x4: "Foto 3x4",
    reservista: "Certificado de Reservista ou Alistamento Militar",
    escolaridade: "Comprovante de Escolaridade",
    certificado_curso: "Certificado de Curso",
    vacinacao_covid: "Comprovante de Vacinação Covid",
    dependente_certidao: DEPENDENT_CERTIFICATE_INSTRUCTION,
    dependente_rg_cpf: "RG, CIN (Carteira de Identidade Nacional) ou CPF de dependente. Na CIN o número principal é o próprio CPF: preencha 'cpf' com ele (formato 000.000.000-00). Extraia nome e data de nascimento do titular (DD/MM/AAAA). No RG antigo, procure o campo impresso 'CPF' (frente ou verso, às vezes ao lado de 'DOC. ORIGEM' ou 'NIS/PIS'); no cartão/comprovante do CPF, use o 'Número de Inscrição'. Se o CPF não estiver impresso, deixe vazio. Não confunda CPF com RG ou número de registro.",
    dependente_vacinacao: "Carteira de Vacinação de dependente",
    dependente_escolar: "Comprovante Escolar de dependente",
  };
  return `Tipo de documento esperado: ${labels[type]}.
Extraia somente os campos: ${fields}.
Observações importantes:
- Documentos brasileiros podem aparecer em formatos diversos. Identifique o formato e extraia o que estiver visível.
- "FILIAÇÃO" contém normalmente nome do pai e nome da mãe (em linhas separadas ou separados por vírgula). Extraia cada um quando claramente identificável; do contrário, retorne null.
- Ignore textos de marca d'água ou rótulos como "MODELO DE TESTE" / "ESPÉCIME" — não são dados do titular.
- "data_emissao" = data de expedição/emissão do documento (rótulos "DATA DE EXPEDIÇÃO", "EMISSÃO", "DATA EMISSÃO"). Não confunda com nascimento ou validade.
- "sexo" = conteúdo do campo SEXO (M/F). "nacionalidade" = campo NACIONALIDADE (ex.: BRASILEIRA). Só preencha se o rótulo estiver visível.
- Para cada campo, retorne também "confianca" entre 0 e 1 indicando o quão certo está da extração. Use valor baixo (<0.9) sempre que houver qualquer ambiguidade, borrão ou caractere duvidoso.
Siga rigorosamente as regras: sem suposições, sem invenções. Para cada campo, retorne null se não houver evidência visível e legível.`;
}

function isValidDateBR(s: string): boolean {
  return /^\d{2}\/\d{2}\/\d{4}$/.test(s);
}

function validateField(field: string, value: string): string | null {
  const v = value.trim();
  if (!v) return null;
  if (field === "exames_realizados") return normalizeAsoExams(v);
  if (field === "sexo") {
    const s = v.toUpperCase();
    if (s === "M" || s.startsWith("MASC")) return "masculino";
    if (s === "F" || s.startsWith("FEM")) return "feminino";
    return null;
  }
  if (field === "cpf") {
    const n = normalizeCpf(v);
    return isValidCpf(n) ? v : null;
  }
  if (field.startsWith("data_") || field === "validade") {
    return isValidDateBR(v) ? v : null;
  }
  return v;
}

export async function runOcr(type: DocumentType, storagePath: string): Promise<OcrResult> {
  // Tipos sem OCR: apenas armazenam o arquivo, sem extração.
  if (FIELDS_BY_TYPE[type].length === 0) {
    return { status: "sucesso", confidence: 0, fields: {} };
  }

  const apiKey = process.env.LOVABLE_API_KEY;
  if (!apiKey) throw new Error("LOVABLE_API_KEY não configurada");

  const { data: file, error: dlErr } = await supabaseAdmin.storage
    .from("candidate-documents")
    .download(storagePath);
  if (dlErr || !file) throw new Error(dlErr?.message ?? "Falha ao baixar documento");

  const ext = (storagePath.split(".").pop() ?? "").toLowerCase();
  const buffer = await file.arrayBuffer();
  const b64 = Buffer.from(buffer).toString("base64");

  let contentBlock: unknown;
  if (["jpg", "jpeg", "png", "webp"].includes(ext)) {
    const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
    contentBlock = { type: "image_url", image_url: { url: `data:${mime};base64,${b64}` } };
  } else if (ext === "pdf") {
    contentBlock = {
      type: "file",
      file: { filename: `doc.${ext}`, file_data: `data:application/pdf;base64,${b64}` },
    };
  } else {
    throw new Error("Formato não suportado para OCR. Envie JPG, PNG ou PDF.");
  }

  const tool = buildExtractionTool(type);

  const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "google/gemini-2.5-flash",
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: [{ type: "text", text: userInstruction(type) }, contentBlock],
        },
      ],
      tools: [tool],
      tool_choice: { type: "function", function: { name: "extrair_documento" } },
      temperature: 0,
    }),
  });

  if (!res.ok) {
    if (res.status === 429) throw new Error("Muitas requisições à IA. Tente novamente em instantes.");
    if (res.status === 402) throw new Error("Créditos de IA esgotados. Contate o administrador.");
    throw new Error(`Falha na extração do documento (${res.status})`);
  }

  const data = await res.json();
  const call = data.choices?.[0]?.message?.tool_calls?.[0];
  if (!call?.function?.arguments) {
    return { status: "falha", confidence: 0, fields: {}, motivo: "IA não retornou dados estruturados" };
  }

  type Parsed = {
    status: "sucesso" | "falha";
    motivo: string | null;
    dados: Record<string, { valor: string; evidencia: string; confianca?: number } | null> | null;
  };
  let parsed: Parsed;
  try {
    parsed = JSON.parse(call.function.arguments) as Parsed;
  } catch {
    return { status: "falha", confidence: 0, fields: {}, motivo: "Resposta da IA inválida" };
  }

  if (parsed.status === "falha" || !parsed.dados) {
    return {
      status: "falha",
      confidence: 0,
      fields: {},
      motivo: parsed.motivo ?? "Documento ilegível ou informações insuficientes",
    };
  }

  const expected = FIELDS_BY_TYPE[type];
  const fields: Record<string, string> = {};
  const evidences: Record<string, string> = {};
  const fieldConfidences: Record<string, number> = {};
  let filled = 0;
  let confSum = 0;
  for (const f of expected) {
    const item = parsed.dados[f];
    if (item && typeof item.valor === "string") {
      const validated = validateField(f, item.valor);
      if (validated !== null) {
        fields[f] = validated;
        if (typeof item.evidencia === "string") evidences[f] = item.evidencia;
        const c = typeof item.confianca === "number" ? Math.max(0, Math.min(1, item.confianca)) : 0.9;
        fieldConfidences[f] = c;
        confSum += c;
        filled += 1;
      }
    }
  }

  const confidence = filled === 0 ? 0 : Number((confSum / filled).toFixed(2));
  if (fields.matricula) fields.matricula = formatCivilRegistration(fields.matricula) ?? fields.matricula;
  return { status: "sucesso", confidence, fields, evidences, field_confidences: fieldConfidences };
}