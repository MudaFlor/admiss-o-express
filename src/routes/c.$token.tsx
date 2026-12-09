import { resolveCertidaoParents } from "@/lib/ocr/certidao-parents";
import { compressImageFile } from "@/lib/image-compress";
import { createFileRoute } from "@tanstack/react-router";
import { maskDocField, maskCpf, cpfAware } from "@/lib/cpf";
import { useServerFn } from "@tanstack/react-start";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Upload, CheckCircle2, ShieldCheck, FileText, Loader2, Sparkles, Trash2, Lock, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent } from "@/components/ui/card";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  acceptLgpdConsent,
  createDocumentUploadUrl,
  deleteDocument,
  finalizeDocumentUpload,
  getCandidateByToken,
  parseResumeForCandidate,
  removeDependent,
  requestDataDeletion,
  submitCandidateApplication,
  upsertDependent,
  getRequiredDocuments,
} from "@/lib/candidate-public.functions";
import { crossCheckCandidate, extractDeclaredFromFormData, blockingIssues } from "@/lib/validation/cross-check";
import { AlertTriangle } from "lucide-react";
import { LGPD_TERMS_TEXT, LGPD_TERMS_VERSION } from "@/lib/lgpd/terms";
import { CORRECTION_FIELD_LABEL } from "@/lib/corrections";
import { validateFile } from "@/lib/upload-rules";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { candidateContactIssues, RACE_OPTIONS, reviewedOcrData } from "@/lib/validation/candidate-submission";
import { DEPENDENT_NAME_PLACEHOLDER, normalizeDependentName } from "@/lib/dependent-record";

type SignatureDeviceInfo = {
  user_agent?: string;
  platform?: string;
  language?: string;
  timezone?: string;
  screen?: { w: number; h: number };
  device_type?: "mobile" | "tablet" | "desktop";
};
function collectDeviceInfo(): SignatureDeviceInfo {
  if (typeof window === "undefined") return {};
  const ua = navigator.userAgent;
  const isMobile = /Mobi|Android|iPhone/i.test(ua);
  const isTablet = /iPad|Tablet/i.test(ua);
  return {
    user_agent: ua.slice(0, 500),
    platform: (navigator as Navigator & { platform?: string }).platform,
    language: navigator.language,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    screen: { w: window.screen.width, h: window.screen.height },
    device_type: isTablet ? "tablet" : isMobile ? "mobile" : "desktop",
  };
}
function requestGeolocation(): Promise<{ lat: number; lng: number; accuracy?: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy }),
      () => resolve(null),
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 },
    );
  });
}

export const Route = createFileRoute("/c/$token")({
  head: () => ({
    meta: [
      { title: "Documentos de admissão | Mudaflor People" },
      { name: "description", content: "Envie seus documentos de admissão e revise seus dados com segurança." },
      { property: "og:title", content: "Documentos de admissão | Mudaflor People" },
      { property: "og:description", content: "Envie seus documentos de admissão e revise seus dados com segurança." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CandidatePage,
});

type DocType =
  | "rg"
  | "cpf"
  | "cnh"
  | "ctps"
  | "titulo_eleitor"
  | "foto_3x4"
  | "certidao"
  | "reservista"
  | "pis_pasep"
  | "comprovante_residencia"
  | "escolaridade"
  | "certificado_curso"
  | "vacinacao_covid"
  | "cartao_sus"
  | "curriculo"
  | "dependente_certidao"
  | "dependente_rg_cpf"
  | "dependente_vacinacao"
  | "dependente_escolar";

type DocDef = { type: DocType; label: string; hint?: string; optional?: boolean; multi?: boolean };

const HOLDER_DOCS: ReadonlyArray<DocDef> = [
  { type: "rg", label: "RG ou CIN", hint: "Frente e verso, ou envie a CNH no lugar" },
  { type: "cpf", label: "CPF", hint: "Pode ser foto do cartão CPF ou comprovante" },
  { type: "cnh", label: "CNH (se tiver)", optional: true, hint: "Substitui o RG se preferir" },
  { type: "ctps", label: "Carteira de Trabalho Digital", hint: "Print/arquivo da CTPS Digital" },
  { type: "titulo_eleitor", label: "Título de Eleitor" },
  { type: "foto_3x4", label: "Foto 3x4", hint: "Pode tirar agora com a câmera" },
  { type: "certidao", label: "Certidão de Nascimento ou Casamento" },
  { type: "reservista", label: "Reservista", hint: "Obrigatório se sexo masculino" },
  { type: "pis_pasep", label: "PIS/PASEP ou NIT" },
  { type: "comprovante_residencia", label: "Comprovante de residência" },
  { type: "escolaridade", label: "Comprovante de Escolaridade" },
  { type: "cartao_sus", label: "Cartão SUS", optional: true },
  { type: "vacinacao_covid", label: "Vacinação Covid", optional: true, multi: true },
  { type: "certificado_curso", label: "Certificados de Cursos", optional: true, multi: true },
];

interface FormState {
  full_name: string;
  cpf: string;
  rg: string;
  rg_emissao: string;
  data_nascimento: string;
  local_nascimento: string;
  nome_pai: string;
  nome_mae: string;
  email: string;
  telefone: string;
  endereco: string;
  linkedin: string;
  formacao: string;
  experiencias: string;
  competencias: string;
  sexo: string;
  cor_raca: string;
  estado_civil: string;
  ctps_emissao: string;
}
const emptyForm = (): FormState => ({
  full_name: "",
  cpf: "",
  rg: "",
  rg_emissao: "",
  data_nascimento: "",
  local_nascimento: "",
  nome_pai: "",
  nome_mae: "",
  email: "",
  telefone: "",
  endereco: "",
  linkedin: "",
  formacao: "",
  experiencias: "",
  competencias: "",
  sexo: "",
  cor_raca: "",
  estado_civil: "",
  ctps_emissao: "",
});

// Mapeamento OCR (campo do documento) -> campo do FormState.
// Só campos aplicáveis ao formulário do candidato.
const OCR_TO_FORM: Partial<Record<DocType, Partial<Record<string, keyof FormState>>>> = {
  rg: {
    nome: "full_name",
    rg: "rg",
    cpf: "cpf",
    sexo: "sexo",
    data_emissao: "rg_emissao",
    data_nascimento: "data_nascimento",
    naturalidade: "local_nascimento",
    nome_pai: "nome_pai",
    nome_mae: "nome_mae",
  },
  cpf: { nome: "full_name", cpf: "cpf", sexo: "sexo", data_nascimento: "data_nascimento" },
  ctps: { nome: "full_name", cpf: "cpf", data_emissao: "ctps_emissao" },
  cnh: {
    nome: "full_name",
    cpf: "cpf",
    sexo: "sexo",
    data_emissao: "rg_emissao",
    data_nascimento: "data_nascimento",
  },
  certidao: {
    nome: "full_name",
    nome_pai: "nome_pai",
    nome_mae: "nome_mae",
    data_nascimento: "data_nascimento",
  },
  comprovante_residencia: {},
};
const DOC_LABEL: Partial<Record<DocType, string>> = {
  rg: "RG/CIN",
  cpf: "CPF",
  cnh: "CNH",
  ctps: "CTPS",
  certidao: "certidão",
  comprovante_residencia: "comprovante de residência",
};
function buildEndereco(fields: Record<string, string>): string | null {
  const { logradouro, numero, complemento, bairro, cidade, uf, cep } = fields;
  const linha1 = [logradouro, numero].filter(Boolean).join(", ");
  const parts = [linha1, complemento, bairro, [cidade, uf].filter(Boolean).join("/"), cep].filter(Boolean);
  return parts.length ? parts.join(" — ") : null;
}
const REVIEW_FIELDS: ReadonlyArray<[keyof FormState, string]> = [
  ["full_name", "Nome completo"],
  ["cpf", "CPF"],
  ["rg", "RG"],
  ["rg_emissao", "Data de emissão do RG"],
  ["data_nascimento", "Data de nascimento"],
  ["local_nascimento", "Naturalidade"],
  ["nome_mae", "Nome da mãe"],
  ["nome_pai", "Nome do pai"],
  ["endereco", "Endereço"],
  ["telefone", "Telefone"],
  ["email", "E-mail"],
  ["ctps_emissao", "Data de emissão da CTPS"],
];

function CandidatePage() {
  const { token } = Route.useParams();
  const get = useServerFn(getCandidateByToken);
  const accept = useServerFn(acceptLgpdConsent);
  const createUpload = useServerFn(createDocumentUploadUrl);
  const finalize = useServerFn(finalizeDocumentUpload);
  const parseResume = useServerFn(parseResumeForCandidate);
  const submit = useServerFn(submitCandidateApplication);
  const requestDeletion = useServerFn(requestDataDeletion);
  const saveDependent = useServerFn(upsertDependent);
  const dropDependent = useServerFn(removeDependent);
  const dropDoc = useServerFn(deleteDocument);
  const qc = useQueryClient();

  const q = useQuery({
    queryKey: ["c", token],
    queryFn: () => get({ data: { token } }),
    retry: false,
  });

  const getRequired = useServerFn(getRequiredDocuments);
  const requiredQ = useQuery({
    queryKey: ["c-required", token],
    queryFn: () => getRequired({ data: { token } }),
    retry: false,
  });

  const [consent, setConsent] = useState(false);
  const [accepting, setAccepting] = useState(false);
  const [sigName, setSigName] = useState("");
  const [sigCpf, setSigCpf] = useState("");
  const [geoConsent, setGeoConsent] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [autoFilled, setAutoFilled] = useState<Set<keyof FormState>>(new Set());
  const [step, setStep] = useState(0);
  const [reviewedDocs, setReviewedDocs] = useState<Record<string, Record<string, string>>>({});
  const [editingDoc, setEditingDoc] = useState<string | null>(null);
  const [docStep, setDocStep] = useState(0);

  const lgpdAt = q.data?.candidate.lgpd_accepted_at;
  const cand = q.data?.candidate;
  // O portal do candidato sempre abre em tema claro (fundo branco),
  // independente do tema configurado pelo RH no sistema.
  useEffect(() => {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    root.classList.remove("dark");
    root.style.colorScheme = "light";
    return () => {
      const raw = localStorage.getItem("mudaflor-theme");
      const resolved =
        raw === "system"
          ? window.matchMedia("(prefers-color-scheme: light)").matches
            ? "light"
            : "dark"
          : raw === "light"
            ? "light"
            : "dark";
      root.classList.toggle("dark", resolved === "dark");
      root.style.colorScheme = resolved;
    };
  }, []);
  useEffect(() => {
    if (lgpdAt && step === 0) setStep(3);
  }, [lgpdAt, step]);
  // Fluxo expresso: ficha base vem do cadastro do RH; OCR completa o resto.
  useEffect(() => {
    if (!cand) return;
    const saved =
      cand.form_data && typeof cand.form_data === "object" && !Array.isArray(cand.form_data)
        ? (cand.form_data as Record<string, unknown>)
        : {};
    const savedForm: Partial<FormState> = {};
    for (const key of Object.keys(emptyForm()) as Array<keyof FormState>) {
      if (typeof saved[key] === "string") savedForm[key] = saved[key];
    }
    if (saved.documentos_revisados && typeof saved.documentos_revisados === "object") {
      setReviewedDocs((current) => ({
        ...(saved.documentos_revisados as Record<string, Record<string, string>>),
        ...current,
      }));
    }
    setForm((f) =>
      f.full_name
        ? f
        : {
            ...f,
            full_name: cand.full_name ?? "",
            cpf: cand.cpf ?? "",
            email: cand.email ?? "",
            telefone: cand.phone ?? "",
            cor_raca: cand.cor_raca ?? "",
            estado_civil: cand.estado_civil ?? "",
            ...savedForm,
            sexo: cand.sexo ?? savedForm.sexo ?? "",
          },
    );
  }, [cand]);
  // Ao reabrir o portal, recupera os dados já lidos dos documentos enviados
  // (só preenche campos vazios; nunca sobrescreve o que o candidato corrigiu).
  const docsForOcr = q.data?.documents;
  useEffect(() => {
    if (!docsForOcr?.length) return;
    const writes: Array<[keyof FormState, string]> = [];
    for (const d of docsForOcr) {
      if (d.dependent_id) continue;
      const raw = (d as { ocr_data?: { values?: Record<string, string> } }).ocr_data;
      const saved = cand?.form_data as Record<string, unknown> | null;
      const reviewed = saved?.documentos_revisados as Record<string, Record<string, string>> | undefined;
      let vals = reviewedOcrData(raw, reviewed?.[d.id]).values;
      if (!vals) continue;
      if (d.type === "certidao")
        vals = resolveCertidaoParents(
          vals,
          docsForOcr
            .filter((x) => !x.dependent_id && (x.type === "rg" || x.type === "cnh"))
            .map((x) => (x as { ocr_data?: { values?: Record<string, string> } }).ocr_data?.values),
        );
      const map = OCR_TO_FORM[d.type as DocType];
      if (map)
        for (const [ok, fk] of Object.entries(map))
          if (fk && typeof vals[ok] === "string") writes.push([fk, vals[ok] as string]);
      if (d.type === "comprovante_residencia") {
        const e = buildEndereco(vals as Record<string, string>);
        if (e) writes.push(["endereco", e]);
      }
    }
    if (!writes.length) return;
    setForm((f) => {
      const n = { ...f };
      const added: Array<keyof FormState> = [];
      for (const [k, v] of writes)
        if (!n[k]) {
          n[k] = v;
          added.push(k);
        }
      if (added.length) setAutoFilled((s) => new Set([...s, ...added]));
      return n;
    });
  }, [docsForOcr]);
  const [reviewing, setReviewing] = useState(false);

  if (q.isLoading)
    return (
      <Center>
        <Loader2 className="h-5 w-5 animate-spin" />
      </Center>
    );
  if (q.isError)
    return (
      <Center>
        <p className="text-sm text-rose-600">{(q.error as Error).message}</p>
      </Center>
    );

  if (!q.data) return null;
  const { candidate, documents, dependents, correction } = q.data;

  if (candidate.deletion_requested_at) {
    return (
      <Done title="Solicitacao registrada" desc="Recebemos sua solicitacao de exclusao. O RH entrara em contato." />
    );
  }
  if (candidate.status === "aprovado" || candidate.status === "admitido")
    return <Done title="Admissao aprovada!" desc="Voce recebera os proximos passos por email." />;
  if (candidate.status === "rejeitado")
    return <Done title="Cadastro encerrado" desc="Entre em contato com o RH para mais informacoes." />;

  const sexo = form.sexo;
  const requireReservista = sexo === "masculino";
  // Todo documento exigido pelo RH precisa ter um cartão de envio aqui,
  // mesmo que não esteja na lista padrão (ex.: currículo).
  const extraRules = (requiredQ.data ?? []).filter(
    (r) => !HOLDER_DOCS.some((d) => d.type === (r.document_type as DocType)),
  );
  const DOCS: ReadonlyArray<DocDef> = [
    ...HOLDER_DOCS,
    ...extraRules.map((r) => ({ type: r.document_type as DocType, label: r.label })),
  ];
  const uploadedTypes = new Set(documents.filter((d) => !d.dependent_id).map((d) => d.type));
  const hasIdentidade = uploadedTypes.has("rg") || uploadedTypes.has("cnh");
  // Checklist dinâmico configurado pelo RH (cargo, sexo, estado civil). Se não houver
  // regras cadastradas, mantém a lista padrão.
  const dynamicRules = requiredQ.data ?? [];
  const dynamicRequired = new Set(dynamicRules.map((r) => r.document_type as DocType));
  const hasDynamic = dynamicRequired.size > 0;
  const isRequired = (t: DocType) => {
    if (t === "ctps") return true;
    if (t === "rg" && uploadedTypes.has("cnh")) return false;
    if (hasDynamic) return dynamicRequired.has(t);
    const def = DOCS.find((d) => d.type === t);
    if (!def || def.optional) return false;
    if (t === "reservista" && !requireReservista) return false;
    return true;
  };
  const requiredTypes: DocType[] = hasDynamic
    ? [...new Set<DocType>([...dynamicRequired, "ctps"])].filter((t) => isRequired(t))
    : DOCS.filter((d) => isRequired(d.type)).map((d) => d.type);
  const pendingRequired = requiredTypes.filter((t) => !uploadedTypes.has(t));
  const allUploaded = hasIdentidade && requiredTypes.every((t) => uploadedTypes.has(t));
  const totalSteps = 2;
  // Páginas liberadas: avança até o primeiro documento obrigatório ainda não enviado.
  let maxUnlocked = DOCS.length; // última página = dependentes e envio
  for (let i = 0; i < DOCS.length; i++) {
    const t = DOCS[i].type;
    const sent = uploadedTypes.has(t);
    const skippable = !isRequired(t) || (t === "rg" && uploadedTypes.has("cnh")) || (t === "cnh" && uploadedTypes.has("rg"));
    if (!sent && !skippable) { maxUnlocked = i; break; }
  }

  // ---- Validação cruzada (UI) ----
  const declaredData = extractDeclaredFromFormData(form as unknown as Record<string, unknown>, {
    full_name: candidate.full_name,
    cpf: candidate.cpf,
  });
  const crossCheck = crossCheckCandidate({
    declared: declaredData,
    documents: documents.map((d) => ({
      type: d.type,
      dependent_id: d.dependent_id,
      ocr_data: reviewedOcrData(d.ocr_data, reviewedDocs[d.id]),
    })),
  });
  const hasDivergence = crossCheck.summary.divergente > 0;
  const issues = { ...blockingIssues(crossCheck, declaredData), ...candidateContactIssues(form) };
  const issueCount = Object.keys(issues).length;

  function setField<K extends keyof FormState>(k: K, v: string) {
    setForm((f) => ({ ...f, [k]: maskDocField(String(k), v) }));
    setAutoFilled((s) => {
      if (!s.has(k)) return s;
      const n = new Set(s);
      n.delete(k);
      return n;
    });
  }

  async function handleAcceptLgpd() {
    const cpfToSign = candidate.cpf || sigCpf;
    if (cpfToSign.replace(/\D/g, "").length !== 11) return toast.error("Informe seu CPF");
    setAccepting(true);
    try {
      const device_info = collectDeviceInfo();
      await accept({
        data: {
          token,
          signature_name: candidate.full_name,
          signature_cpf: cpfToSign,
          device_info,
          geo_consent: false,
        },
      });
      toast.success("Termo aceito");
      await qc.invalidateQueries({ queryKey: ["c", token] });
      setStep(3);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro");
    } finally {
      setAccepting(false);
    }
  }

  async function handleResumeUpload(file: File) {
    setParsing(true);
    try {
      const invalid = validateFile(file);
      if (invalid) throw new Error(invalid);
      const ext = file.name.split(".").pop()?.toLowerCase() || "pdf";

      const sig = await createUpload({ data: { token, type: "curriculo", ext } });
      const up = await fetch(sig.signedUrl, { method: "PUT", body: file, headers: { "content-type": file.type } });
      if (!up.ok) throw new Error("Upload falhou");

      const parsed = await parseResume({ data: { token, storage_path: sig.path } });

      const mapped: FormState = {
        full_name: parsed.full_name ?? candidate.full_name ?? "",
        cpf: parsed.cpf ?? candidate.cpf ?? "",
        rg: parsed.rg ?? "",
        rg_emissao: parsed.rg_emissao ?? "",
        data_nascimento: parsed.data_nascimento ?? "",
        local_nascimento: parsed.local_nascimento ?? "",
        nome_pai: parsed.nome_pai ?? "",
        nome_mae: parsed.nome_mae ?? "",
        email: parsed.email ?? candidate.email ?? "",
        telefone: parsed.telefone ?? candidate.phone ?? "",
        endereco: parsed.endereco ?? "",
        linkedin: parsed.linkedin ?? "",
        formacao: (parsed.formacao ?? []).map((f) => `${f.curso} - ${f.instituicao} (${f.periodo})`).join("\n"),
        experiencias: (parsed.experiencias ?? [])
          .map((e) => `${e.cargo} @ ${e.empresa} (${e.periodo})\n${e.descricao}`)
          .join("\n\n"),
        competencias: (parsed.competencias ?? []).join(", "),
        sexo: candidate.sexo ?? "",
        cor_raca: candidate.cor_raca ?? "",
        estado_civil: candidate.estado_civil ?? "",
        ctps_emissao: form.ctps_emissao,
      };
      setForm(mapped);
      setAutoFilled(
        new Set(
          Object.entries(mapped)
            .filter(([, v]) => v && String(v).trim())
            .map(([k]) => k as keyof FormState),
        ),
      );
      const found = Object.values(mapped).filter((v) => v && String(v).trim()).length;
      toast.success(`${found} campos preenchidos automaticamente`);
      setStep(2);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao analisar curriculo");
    } finally {
      setParsing(false);
    }
  }

  function skipResume() {
    const f = emptyForm();
    f.full_name = candidate.full_name ?? "";
    f.cpf = candidate.cpf ?? "";
    f.email = candidate.email ?? "";
    f.telefone = candidate.phone ?? "";
    f.sexo = candidate.sexo ?? "";
    f.cor_raca = candidate.cor_raca ?? "";
    f.estado_civil = candidate.estado_civil ?? "";
    setForm(f);
    setStep(2);
  }

  async function uploadDoc(
    type: DocType,
    original: File,
    opts?: { dependent_id?: string; create_dependent?: boolean; label?: string },
  ): Promise<DependentRow | null> {
    const key = `${type}:${opts?.dependent_id ?? (opts?.create_dependent ? "novo" : "")}`;
    setUploading(key);
    try {
      const file = await compressImageFile(original);
      const invalid = validateFile(file);
      if (invalid) throw new Error(invalid);
      const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
      const sig = await createUpload({ data: { token, type, ext } });
      const up = await fetch(sig.signedUrl, { method: "PUT", body: file, headers: { "content-type": file.type } });
      if (!up.ok) throw new Error("Upload falhou");
      const result = await finalize({
        data: {
          token,
          type,
          storage_path: sig.path,
          dependent_id: opts?.dependent_id,
          create_dependent: opts?.create_dependent,
          label: opts?.label,
        },
      });
      const isDependentDocument = Boolean(opts?.dependent_id || opts?.create_dependent);
      if (result.ai_unavailable) {
        toast.info("Documento recebido! A leitura automática está indisponível agora — preencha os dados manualmente nos campos.", { duration: 10000 });
      } else if (opts?.create_dependent) {
        toast.success("Documento lido! Revise e corrija os dados do dependente antes de continuar.", { duration: 8000 });
      } else if (!opts?.dependent_id) {
        // Pré-preenchimento do formulário somente com documentos do titular.
        const filled = mergeOcrIntoForm(type, result.ocr_fields ?? {});
        if (filled > 0) {
          toast.success(`Documento enviado. ${filled} campo(s) preenchido(s) pelo ${DOC_LABEL[type] ?? "documento"}.`);
        } else {
          toast.success("Documento enviado!");
        }
      } else {
        toast.success("Documento lido! Os campos vazios do dependente foram preenchidos.");
      }
      if (!isDependentDocument && Object.keys(result.ocr_fields).length) setEditingDoc(result.id);
      await qc.invalidateQueries({ queryKey: ["c", token] });
      return result.dependent;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro no upload", { duration: 10000 });
      return null;
    } finally {
      setUploading(null);
    }
  }

  // Merge OCR -> form respeitando o trabalho do candidato:
  // preenche apenas campos vazios ou que ainda estão marcados como autoFilled.
  function mergeOcrIntoForm(type: DocType, rawFields: Record<string, string>): number {
    const ocrFields =
      type === "certidao"
        ? resolveCertidaoParents(rawFields, [
            ...(q.data?.documents ?? [])
              .filter((x) => !x.dependent_id && (x.type === "rg" || x.type === "cnh"))
              .map((x) => (x as { ocr_data?: { values?: Record<string, string> } }).ocr_data?.values),
            autoFilled.has("nome_mae") ? null : { nome_mae: form.nome_mae, nome_pai: form.nome_pai },
          ])
        : rawFields;
    const map = OCR_TO_FORM[type];
    if (!map && type !== "comprovante_residencia") return 0;
    // Monta a lista de writes a partir do mapeamento + endereço agregado
    const writes: Array<{ k: keyof FormState; v: string }> = [];
    if (map) {
      for (const [ocrKey, formKey] of Object.entries(map)) {
        if (!formKey) continue;
        const v = ocrFields[ocrKey];
        if (v) writes.push({ k: formKey, v });
      }
    }
    if (type === "comprovante_residencia") {
      const endereco = buildEndereco(ocrFields);
      if (endereco) writes.push({ k: "endereco", v: endereco });
    }
    if (writes.length === 0) return 0;

    // Usa o snapshot atual (closure) para decidir e contar; setState em seguida.
    const nextForm = { ...form };
    const nextAuto = new Set(autoFilled);
    let count = 0;
    for (const { k, v } of writes) {
      const current = nextForm[k];
      const canWrite = !current || autoFilled.has(k);
      if (canWrite && v !== current) {
        nextForm[k] = v;
        nextAuto.add(k);
        count += 1;
      }
    }
    if (count > 0) {
      setForm(nextForm);
      setAutoFilled(nextAuto);
    }
    return count;
  }

  async function handleSubmit() {
    if (dependents.some((dependent) => normalizeDependentName(dependent.full_name) === DEPENDENT_NAME_PLACEHOLDER)) {
      setDocStep(DOCS.length);
      toast.error("Revise o nome do dependente antes de enviar.", { duration: 10000 });
      return;
    }
    if (form.sexo !== "feminino" && form.sexo !== "masculino") {
      toast.error("Selecione o sexo (Feminino ou Masculino) antes de enviar.", { duration: 10000 });
      return;
    }
    if (Object.keys(issues).length > 0) {
      setReviewing(true);
      toast.error("Dados incorretos. Corrija os campos destacados em vermelho antes de enviar.", { duration: 10000 });
      return;
    }
    try {
      await submit({
        data: {
          token,
          form_data: { ...form, documentos_revisados: reviewedDocs } as unknown as Record<string, unknown>,
          sexo: form.sexo || undefined,
          cor_raca: form.cor_raca || undefined,
          estado_civil: form.estado_civil || undefined,
        },
      });
      toast.success("Cadastro enviado!");
      qc.invalidateQueries({ queryKey: ["c", token] });
      setStep(4);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro");
    }
  }

  async function handleDeletion() {
    try {
      await requestDeletion({ data: { token } });
      toast.success("Solicitacao enviada");
      qc.invalidateQueries({ queryKey: ["c", token] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro");
    }
  }

  return (
    <div className="min-h-screen bg-white pb-20">
      <header className="border-b bg-background">
        <div className="mx-auto flex max-w-md items-center gap-2 px-4 py-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div className="flex-1">
            <div className="text-sm font-semibold">Admissao Digital</div>
            <div className="text-[11px] text-muted-foreground">
              {step < 4 ? `Etapa ${step === 0 ? 1 : 2} de ${totalSteps}` : "Concluido"}
            </div>
          </div>
        </div>
        <div className="h-1 bg-muted">
          <div
            className="h-full bg-primary transition-all"
            style={{ width: `${((step === 0 ? 1 : 2) / totalSteps) * 100}%` }}
          />
        </div>
      </header>

      <main className="mx-auto max-w-md space-y-4 p-4">
        {correction && (
          <Card className="border-amber-400 bg-amber-50">
            <CardContent className="space-y-2 p-4 text-sm text-amber-900">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="h-4 w-4" /> O RH pediu ajustes no seu cadastro
              </div>
              <ul className="list-inside list-disc text-xs">
                {correction.fields.map((f) => (
                  <li key={f}>{CORRECTION_FIELD_LABEL[f] ?? f}</li>
                ))}
                {correction.documents.map((d) => (
                  <li key={d.type}>{d.label} — reenviar arquivo</li>
                ))}
              </ul>
              {correction.note && <p className="text-xs">{correction.note}</p>}
              <p className="text-[11px] text-amber-800">
                Corrija os itens acima e envie o cadastro novamente ao final.
              </p>
            </CardContent>
          </Card>
        )}

        {step === 0 && (
          <Card>
            <CardContent className="space-y-4 p-5">
              <div className="flex items-center gap-2">
                <Lock className="h-5 w-5 text-primary" />
                <h1 className="text-lg font-semibold">Termo de consentimento — LGPD</h1>
              </div>
              <p className="text-sm">
                Olá, <strong>{candidate.full_name}</strong>! Para enviar seus documentos de admissão, precisamos do seu
                consentimento para tratar seus dados pessoais.
              </p>
              <details className="rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground">
                <summary className="cursor-pointer font-medium text-foreground">
                  Ler o termo completo (versão {LGPD_TERMS_VERSION})
                </summary>
                <div className="mt-2 max-h-60 overflow-y-auto whitespace-pre-wrap leading-relaxed">
                  {LGPD_TERMS_TEXT}
                </div>
              </details>

              {!candidate.cpf && (
                <div className="space-y-1">
                  <Label htmlFor="sig-cpf" className="text-xs">
                    Seu CPF
                  </Label>
                  <Input
                    id="sig-cpf"
                    inputMode="numeric"
                    value={sigCpf}
                    onChange={(e) => setSigCpf(maskCpf(e.target.value))}
                    placeholder="000.000.000-00"
                    autoComplete="off"
                  />
                </div>
              )}

              <div className="rounded-md bg-muted/40 p-2 text-[11px] leading-relaxed text-muted-foreground">
                Ao clicar em concordar, sua assinatura eletrônica é registrada com data, hora, IP e dispositivo.
              </div>

              <Button className="w-full" disabled={accepting} onClick={handleAcceptLgpd}>
                {accepting ? <Loader2 className="h-4 w-4 animate-spin" /> : "Concordar e enviar documentos"}
              </Button>
            </CardContent>
          </Card>
        )}

        {step === 1 && (
          <Card>
            <CardContent className="space-y-4 p-5">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-primary" />
                <h1 className="text-lg font-semibold">Envie seu curriculo</h1>
              </div>
              <p className="text-sm text-muted-foreground">
                Vamos ler seu curriculo automaticamente e preencher o formulario pra voce. Aceitamos PDF, JPG e PNG.
              </p>
              <label
                className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 text-center transition-colors ${parsing ? "opacity-60" : "hover:border-primary hover:bg-primary/5"}`}
              >
                <input
                  type="file"
                  accept="application/pdf,image/jpeg,image/png"
                  className="hidden"
                  disabled={parsing}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleResumeUpload(f);
                  }}
                />
                {parsing ? (
                  <>
                    <Loader2 className="h-8 w-8 animate-spin text-primary" />
                    <div className="text-sm font-medium">Analisando curriculo...</div>
                    <div className="text-xs text-muted-foreground">A IA esta extraindo seus dados</div>
                  </>
                ) : (
                  <>
                    <Upload className="h-8 w-8 text-muted-foreground" />
                    <div className="text-sm font-medium">Toque para enviar</div>
                    <div className="text-xs text-muted-foreground">PDF, JPG ou PNG (max 10MB)</div>
                  </>
                )}
              </label>
              <Button variant="ghost" className="w-full" onClick={skipResume} disabled={parsing}>
                Nao tenho curriculo, preencher manualmente
              </Button>
            </CardContent>
          </Card>
        )}

        {step === 2 && (
          <Card>
            <CardContent className="space-y-4 p-5">
              <div>
                <h1 className="text-lg font-semibold">Revise suas informacoes</h1>
                <p className="mt-1 text-xs text-muted-foreground">
                  <Sparkles className="mr-1 inline h-3 w-3 text-primary" />
                  Campos com brilho foram preenchidos pela IA. Voce pode editar tudo.
                </p>
              </div>

              <Section title="Dados pessoais">
                <SmartField
                  label="Nome completo"
                  k="full_name"
                  form={form}
                  setField={setField}
                  autoFilled={autoFilled}
                  error={issues["full_name"]}
                />
                <SmartField
                  label="CPF"
                  k="cpf"
                  form={form}
                  setField={setField}
                  autoFilled={autoFilled}
                  error={issues["cpf"]}
                />
                <Grid2>
                  <SmartField label="RG" k="rg" form={form} setField={setField} autoFilled={autoFilled} />
                  <SmartField
                    label="Data de emissao"
                    k="rg_emissao"
                    form={form}
                    setField={setField}
                    autoFilled={autoFilled}
                    placeholder="DD/MM/AAAA"
                  />
                </Grid2>
                <Grid2>
                  <SmartField
                    label="Data de nascimento"
                    k="data_nascimento"
                    form={form}
                    setField={setField}
                    autoFilled={autoFilled}
                    error={issues["data_nascimento"]}
                    placeholder="DD/MM/AAAA"
                  />
                  <SmartField
                    label="Local de nascimento"
                    k="local_nascimento"
                    form={form}
                    setField={setField}
                    autoFilled={autoFilled}
                  />
                </Grid2>
                <SmartField
                  label="Nome do pai"
                  k="nome_pai"
                  form={form}
                  setField={setField}
                  autoFilled={autoFilled}
                  error={issues["nome_pai"]}
                />
                <SmartField
                  label="Nome da mae"
                  k="nome_mae"
                  form={form}
                  setField={setField}
                  autoFilled={autoFilled}
                  error={issues["nome_mae"]}
                />
              </Section>

              <Section title="Contato">
                <SmartField
                  label="E-mail (obrigatório)"
                  k="email"
                  form={form}
                  setField={setField}
                  autoFilled={autoFilled}
                  type="email"
                  error={issues.email}
                />
                <SmartField label="Telefone" k="telefone" form={form} setField={setField} autoFilled={autoFilled} />
                <SmartField label="Endereco" k="endereco" form={form} setField={setField} autoFilled={autoFilled} />
                <SmartField
                  label="LinkedIn"
                  k="linkedin"
                  form={form}
                  setField={setField}
                  autoFilled={autoFilled}
                  placeholder="linkedin.com/in/seu-perfil"
                />
              </Section>

              <Section title="Trajetoria">
                <SmartArea
                  label="Formacao academica"
                  k="formacao"
                  form={form}
                  setField={setField}
                  autoFilled={autoFilled}
                  rows={3}
                />
                <SmartArea
                  label="Experiencias profissionais"
                  k="experiencias"
                  form={form}
                  setField={setField}
                  autoFilled={autoFilled}
                  rows={5}
                />
                <SmartArea
                  label="Competencias"
                  k="competencias"
                  form={form}
                  setField={setField}
                  autoFilled={autoFilled}
                  rows={2}
                  placeholder="Separe por virgula"
                />
              </Section>

              <Section title="Informações complementares">
                <Grid2>
                  <SexField value={form.sexo} onChange={(value) => setField("sexo", value)} />
                  <div className="space-y-1.5">
                    <Label className="text-xs">Estado civil</Label>
                    <select
                      className="h-9 w-full rounded-md border bg-background px-2 text-sm"
                      value={form.estado_civil}
                      onChange={(e) => setField("estado_civil", e.target.value)}
                    >
                      <option value="">Selecione</option>
                      <option value="solteiro">Solteiro(a)</option>
                      <option value="casado">Casado(a)</option>
                      <option value="uniao_estavel">União estável</option>
                      <option value="divorciado">Divorciado(a)</option>
                      <option value="viuvo">Viúvo(a)</option>
                    </select>
                  </div>
                </Grid2>
                <div className="space-y-1.5">
                  <RaceField
                    value={form.cor_raca}
                    onChange={(value) => setField("cor_raca", value)}
                    error={issues.cor_raca}
                  />
                </div>
              </Section>

              <Button className="w-full" onClick={() => setStep(3)} disabled={!form.full_name || !form.cpf}>
                Continuar para documentos
              </Button>
            </CardContent>
          </Card>
        )}

        {step === 3 && (
          <>
            <div>
              <h1 className="text-lg font-semibold">Envie seus documentos</h1>
              <p className="mt-1 text-sm text-muted-foreground">Tire fotos nitidas. Aceitamos JPG, PNG e PDF.</p>
            </div>
            <SexField value={form.sexo} onChange={(value) => setField("sexo", value)} />
            <Card>
              <CardContent className="space-y-2 p-4">
                <div className="flex items-center justify-between text-sm font-medium">
                  <span>Checklist do seu perfil</span>
                  <span className="text-xs text-muted-foreground">
                    {requiredTypes.length - pendingRequired.length}/{requiredTypes.length} enviados
                  </span>
                </div>
                {pendingRequired.length === 0 ? (
                  <p className="text-xs text-emerald-700">Todos os documentos obrigatórios foram enviados.</p>
                ) : (
                  <ul className="flex flex-wrap gap-1.5">
                    {pendingRequired.map((t) => (
                      <li
                        key={t}
                        className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] text-amber-800"
                      >
                        {dynamicRules.find((r) => r.document_type === t)?.label ??
                          DOCS.find((d) => d.type === t)?.label ??
                          t}
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
            <div className="space-y-2">
              {(() => {
                const idx = Math.min(docStep, DOCS.length);
                const isFinal = idx === DOCS.length;
                const cur = DOCS[idx];
                const curDone = isFinal || documents.some((x) => x.type === cur.type && !x.dependent_id);
                const curOptional = isFinal || !isRequired(cur.type);
                const curSkippable = curOptional || (cur.type === "rg" && uploadedTypes.has("cnh")) || (cur.type === "cnh" && uploadedTypes.has("rg"));
                return (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-xs text-muted-foreground">
                      <span>{isFinal ? `Página final de ${DOCS.length + 1}: dependentes e envio` : `Documento ${idx + 1} de ${DOCS.length + 1}`}</span>
                      <span>{documents.filter((x) => !x.dependent_id && DOCS.some((d) => d.type === x.type)).length} enviados</span>
                    </div>
                    <div className="flex gap-1">
                      {DOCS.map((d, i) => {
                        const ok = documents.some((x) => x.type === d.type && !x.dependent_id);
                        return (
                          <button
                            key={d.type}
                            type="button"
                            aria-label={d.label}
                            disabled={i > maxUnlocked}
                            onClick={() => setDocStep(i)}
                            className={`h-1.5 flex-1 rounded-full ${i === idx ? "bg-primary" : ok ? "bg-emerald-500" : i <= maxUnlocked ? "bg-muted-foreground/40" : "bg-muted"}`}
                          />
                        );
                      })}
                      <button
                        type="button"
                        aria-label="Dependentes e envio"
                        disabled={DOCS.length > maxUnlocked}
                        onClick={() => setDocStep(DOCS.length)}
                        className={`h-1.5 flex-1 rounded-full ${isFinal ? "bg-primary" : DOCS.length <= maxUnlocked ? "bg-muted-foreground/40" : "bg-muted"}`}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <Button type="button" variant="outline" size="sm" disabled={idx === 0} onClick={() => setDocStep(idx - 1)}>
                        <ChevronLeft className="h-4 w-4" /> Anterior
                      </Button>
                      {!isFinal ? (
                        <Button
                          type="button"
                          size="sm"
                          variant={curDone ? "default" : "ghost"}
                          disabled={(!curDone && !curSkippable) || idx + 1 > maxUnlocked}
                          onClick={() => setDocStep(idx + 1)}
                        >
                          {curDone ? "Próximo" : curSkippable ? "Pular" : "Envie para continuar"} <ChevronRight className="h-4 w-4" />
                        </Button>
                      ) : (
                        <span className="text-xs text-muted-foreground">Última página</span>
                      )}
                    </div>
                  </div>
                );
              })()}
              {DOCS.map((d, i) => {
                if (i !== Math.min(docStep, DOCS.length)) return null;
                const isOptional = !isRequired(d.type);
                const uploaded = documents.find((x) => x.type === d.type && !x.dependent_id);
                const done = !!uploaded;
                const isPdf = uploaded?.storage_path ? /\.pdf$/i.test(uploaded.storage_path) : false;
                const uploadKey = `${d.type}:`;
                return (
                  <Card key={d.type} className="animate-in fade-in slide-in-from-right-4 duration-300">
                    <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        {done && uploaded?.signed_url && !isPdf ? (
                          <a href={uploaded.signed_url} target="_blank" rel="noreferrer" className="block">
                            <img
                              src={uploaded.signed_url}
                              alt={d.label}
                              loading="lazy"
                              decoding="async"
                              className="h-14 w-14 rounded-md border object-cover"
                            />
                          </a>
                        ) : (
                          <div
                            className={`flex h-14 w-14 items-center justify-center rounded-md ${done ? "bg-emerald-100 text-emerald-700" : "bg-muted text-muted-foreground"}`}
                          >
                            {done ? <CheckCircle2 className="h-5 w-5" /> : <FileText className="h-4 w-4" />}
                          </div>
                        )}
                        <div>
                          <div className="text-sm font-medium">
                            {d.label}
                            {isOptional && (
                              <span className="ml-1 text-[10px] uppercase text-muted-foreground">(opcional)</span>
                            )}
                          </div>
                          {d.hint && <div className="text-[11px] text-muted-foreground">{d.hint}</div>}
                          <div className="text-xs text-muted-foreground">
                            {done ? (
                              uploaded?.signed_url ? (
                                <a
                                  href={uploaded.signed_url}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="text-primary underline"
                                >
                                  {isPdf ? "Visualizar PDF" : "Ver em tamanho real"}
                                </a>
                              ) : (
                                "Enviado"
                              )
                            ) : (
                              "Pendente"
                            )}
                          </div>
                        </div>
                      </div>
                      <label className="cursor-pointer">
                        <input
                          type="file"
                          accept="application/pdf,image/jpeg,image/png"
                          className="hidden"
                          disabled={uploading === uploadKey}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) uploadDoc(d.type, f);
                          }}
                        />
                        <span className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-md border bg-background px-3 text-sm hover:bg-accent">
                          {uploading === uploadKey ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Upload className="h-4 w-4" />
                          )}
                          {done ? "Trocar" : "Enviar"}
                        </span>
                      </label>
                      {uploaded && (
                        <DocumentExtraction
                          documentId={uploaded.id}
                          type={d.type}
                          raw={uploaded.ocr_data}
                          reviewed={reviewedDocs[uploaded.id]}
                          editing={editingDoc === uploaded.id}
                          onToggle={() => setEditingDoc(editingDoc === uploaded.id ? null : uploaded.id)}
                          onChange={(key, value) => {
                            setReviewedDocs((current) => ({
                              ...current,
                              [uploaded.id]: { ...current[uploaded.id], [key]: value },
                            }));
                            const formKey = OCR_TO_FORM[d.type]?.[key];
                            if (formKey) setField(formKey, value);
                          }}
                        />
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>

            {docStep >= DOCS.length && (
            <>
            <DependentsBlock
              token={token}
              dependents={q.data.dependents}
              documents={documents}
              uploadDoc={uploadDoc}
              uploading={uploading}
              saveDependent={saveDependent}
              dropDependent={dropDependent}
              dropDoc={dropDoc}
              onChange={() => qc.invalidateQueries({ queryKey: ["c", token] })}
            />

            <Card>
              <CardContent className="space-y-3 p-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-sm font-semibold">
                      <Sparkles className="h-4 w-4 text-primary" /> Seus dados lidos dos documentos
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Confira se está tudo certo. Você pode corrigir antes de enviar.
                    </p>
                  </div>
                  <Button size="sm" variant={reviewing ? "default" : "outline"} onClick={() => setReviewing((v) => !v)}>
                    {reviewing ? "Concluir revisão" : "Revisar e corrigir"}
                  </Button>
                </div>
                <div className="space-y-2">
                  {REVIEW_FIELDS.map(([k, label]) => {
                    const fromOcr = autoFilled.has(k);
                    const err = issues[k as string];
                    return (
                      <div key={k} className="space-y-0.5">
                        <Label
                          htmlFor={`review-${k}`}
                          className="flex items-center gap-1.5 text-[11px] text-muted-foreground"
                        >
                          {k === "email" ? "E-mail (obrigatório)" : label}
                          {fromOcr && (
                            <span className="rounded bg-primary/10 px-1 text-[10px] text-primary">
                              lido do documento
                            </span>
                          )}
                        </Label>
                        {reviewing || k === "email" ? (
                          <Input
                            id={`review-${k}`}
                            type={k === "email" ? "email" : "text"}
                            required={k === "email"}
                            maxLength={k === "email" ? 255 : 500}
                            value={cpfAware(String(k), form[k])}
                            onChange={(e) => setField(k, e.target.value)}
                            aria-invalid={!!err}
                            className={err ? "h-9 border-destructive bg-destructive/5" : "h-9"}
                          />
                        ) : (
                          <div
                            className={
                              err ? "rounded border border-destructive bg-destructive/5 px-2 py-1 text-sm" : "text-sm"
                            }
                          >
                            {form[k] || <span className="text-muted-foreground">—</span>}
                          </div>
                        )}
                        {err && <p className="text-[11px] font-medium text-destructive">{err}</p>}
                      </div>
                    );
                  })}
                </div>
                <RaceField
                  value={form.cor_raca}
                  onChange={(value) => setField("cor_raca", value)}
                  error={issues.cor_raca}
                />
              </CardContent>
            </Card>

            {issueCount > 0 && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-destructive bg-destructive/10 p-3 text-xs text-destructive"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <div className="font-semibold">Dados incorretos</div>
                  Há {issueCount} campo(s) em vermelho não preenchido(s) ou divergente(s) dos documentos. Corrija antes
                  de enviar.
                </div>
              </div>
            )}
            {!allUploaded && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-md border border-destructive bg-destructive/10 p-3 text-xs text-destructive"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <div className="font-semibold">Faltam documentos obrigatórios</div>
                  Anexe todos antes de enviar:{" "}
                  {[
                    ...(hasIdentidade ? [] : ["RG ou CNH"]),
                    ...pendingRequired
                      .filter((t) => !(t === "rg" && !hasIdentidade))
                      .map(
                        (t) =>
                          dynamicRules.find((r) => r.document_type === t)?.label ??
                          DOCS.find((d) => d.type === t)?.label ??
                          t,
                      ),
                  ].join(", ")}
                </div>
              </div>
            )}
            <Button
              className="w-full"
              disabled={!allUploaded || issueCount > 0 || uploading !== null}
              onClick={handleSubmit}
            >
              Enviar documentos
            </Button>
            </>
            )}
          </>
        )}

        {step === 4 && (
          <Done title="Tudo certo!" desc="Seu cadastro foi enviado para analise. Voce recebera retorno em breve." />
        )}

        {step < 4 && (
          <div className="rounded-md border bg-background/60 p-3 text-[11px] text-muted-foreground">
            <div className="flex items-start gap-2">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <div className="flex-1">
                Seus dados sao protegidos pela LGPD e usados apenas para recrutamento.{" "}
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <button className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground">
                      <Trash2 className="h-3 w-3" /> Solicitar exclusao dos meus dados
                    </button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Solicitar exclusao de dados?</AlertDialogTitle>
                      <AlertDialogDescription>
                        Esta acao envia uma solicitacao ao RH para que seus dados e documentos sejam excluidos. Voce nao
                        podera continuar com este cadastro depois.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancelar</AlertDialogCancel>
                      <AlertDialogAction onClick={handleDeletion}>Confirmar</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function SexField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend id="candidate-sex-label" className="text-xs font-medium">Sexo (obrigatório)</legend>
      <RadioGroup value={value} onValueChange={onChange} aria-labelledby="candidate-sex-label" required className="flex flex-wrap gap-x-6 gap-y-2">
        <div className="flex items-center gap-2">
          <RadioGroupItem id="candidate-sex-feminino" value="feminino" />
          <Label htmlFor="candidate-sex-feminino">Feminino</Label>
        </div>
        <div className="flex items-center gap-2">
          <RadioGroupItem id="candidate-sex-masculino" value="masculino" />
          <Label htmlFor="candidate-sex-masculino">Masculino</Label>
        </div>
      </RadioGroup>
    </fieldset>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</div>
      {children}
    </div>
  );
}

function Grid2({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-3">{children}</div>;
}

function SmartField<K extends keyof FormState>(props: {
  label: string;
  k: K;
  form: FormState;
  setField: (k: K, v: string) => void;
  autoFilled: Set<keyof FormState>;
  type?: string;
  placeholder?: string;
  error?: string;
}) {
  const { label, k, form, setField, autoFilled, type, placeholder, error } = props;
  const filled = autoFilled.has(k);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={k} className="flex items-center gap-1.5 text-xs">
        {label}
        {filled && <Sparkles className="h-3 w-3 text-primary" />}
      </Label>
      <Input
        id={k}
        name={k}
        type={type}
        placeholder={placeholder}
        value={cpfAware(String(k), form[k])}
        onChange={(e) => setField(k, e.target.value)}
        aria-invalid={!!error}
        className={error ? "border-destructive bg-destructive/5" : filled ? "border-primary/40 bg-primary/5" : ""}
      />
      {error && <p className="text-[11px] font-medium text-destructive">{error}</p>}
    </div>
  );
}

function SmartArea<K extends keyof FormState>(props: {
  label: string;
  k: K;
  form: FormState;
  setField: (k: K, v: string) => void;
  autoFilled: Set<keyof FormState>;
  rows?: number;
  placeholder?: string;
}) {
  const { label, k, form, setField, autoFilled, rows, placeholder } = props;
  const filled = autoFilled.has(k);
  return (
    <div className="space-y-1.5">
      <Label htmlFor={k} className="flex items-center gap-1.5 text-xs">
        {label}
        {filled && <Sparkles className="h-3 w-3 text-primary" />}
      </Label>
      <Textarea
        id={k}
        name={k}
        rows={rows}
        placeholder={placeholder}
        value={cpfAware(String(k), form[k])}
        onChange={(e) => setField(k, e.target.value)}
        className={filled ? "border-primary/40 bg-primary/5" : ""}
      />
    </div>
  );
}

function RaceField({ value, onChange, error }: { value: string; onChange: (value: string) => void; error?: string }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-xs font-medium">Raça/cor (autodeclaração)</legend>
      <RadioGroup
        aria-label="Raça/cor (autodeclaração)"
        value={value}
        onValueChange={onChange}
        aria-invalid={!!error}
        className="grid grid-cols-2 gap-3 sm:grid-cols-3"
      >
        {RACE_OPTIONS.map((option) => (
          <div key={option.value} className="flex items-center gap-2">
            <RadioGroupItem id={`race-${option.value}`} value={option.value} />
            <Label htmlFor={`race-${option.value}`} className="text-xs">
              {option.label}
            </Label>
          </div>
        ))}
      </RadioGroup>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </fieldset>
  );
}

function DocumentExtraction({
  documentId,
  type,
  raw,
  reviewed,
  editing,
  onToggle,
  onChange,
}: {
  documentId: string;
  type: string;
  raw: unknown;
  reviewed?: Record<string, string>;
  editing: boolean;
  onToggle: () => void;
  onChange: (key: string, value: string) => void;
}) {
  const values = reviewedOcrData(raw, reviewed).values;
  const entries = Object.entries(values).filter((entry): entry is [string, string] => typeof entry[1] === "string");
  if (!entries.length) return null;
  const labels: Record<string, string> = {
    nome: "Nome",
    cpf: "CPF",
    data_emissao: "Data de emissão",
    data_nascimento: "Data de nascimento",
    nome_mae: "Nome da mãe",
    nome_pai: "Nome do pai",
    sexo: "Sexo",
    nacionalidade: "Nacionalidade",
    cidade_emissao: "Cidade de emissão",
    conjuge: "Cônjuge",
    estado_civil: "Estado civil",
  };
  return (
    <section aria-label={`Dados extraídos de ${type}`} className="w-full space-y-3 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1 text-xs font-medium">
          <Sparkles className="h-3 w-3 text-primary" /> Dados extraídos
        </h3>
        <Button size="sm" variant="outline" onClick={onToggle}>
          {editing ? "Concluir revisão" : "Revisar e corrigir"}
        </Button>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2">
        {entries.map(([key, value]) => (
          <div key={key} className="min-w-0 space-y-1">
            <dt>
              <Label htmlFor={`ocr-${documentId}-${key}`} className="text-xs text-muted-foreground">
                {labels[key] ?? key.replace(/_/g, " ")}
              </Label>
            </dt>
            <dd>
              {editing ? (
                <Input
                  id={`ocr-${documentId}-${key}`}
                  maxLength={1000}
                  value={cpfAware(key, value)}
                  onChange={(event) => onChange(key, event.target.value)}
                />
              ) : (
                <span className="break-words text-sm">{cpfAware(key, value) || "—"}</span>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Center({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-screen items-center justify-center">{children}</div>;
}

function CrossCheckPanel({ result, onEdit }: { result: ReturnType<typeof crossCheckCandidate>; onEdit: () => void }) {
  const { fields, summary } = result;
  const hasAny = fields.some((f) => f.valores.length > 0);
  if (!hasAny) return null;
  const divergentes = fields.filter((f) => f.status === "divergente");
  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-sm font-semibold">Conferência cruzada</div>
            <div className="text-[11px] text-muted-foreground">
              Comparamos os dados dos seus documentos para evitar erros de cadastro.
            </div>
          </div>
          {summary.divergente > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-900">
              <AlertTriangle className="h-3 w-3" /> {summary.divergente} divergente(s)
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-900">
              <CheckCircle2 className="h-3 w-3" /> Tudo confere
            </span>
          )}
        </div>

        {divergentes.length > 0 && (
          <div className="space-y-2">
            {divergentes.map((f) => (
              <div key={f.campo} className="rounded-md border border-amber-300 bg-amber-50 p-3">
                <div className="text-xs font-semibold text-amber-900">{f.label}</div>
                <ul className="mt-1 space-y-0.5 text-[11px] text-amber-900">
                  {f.valores.map((v) => (
                    <li key={`${f.campo}-${v.origem}`} className="flex justify-between gap-2">
                      <span className="text-amber-900/70">{v.origem_label}</span>
                      <span className="font-mono">{v.valor}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <Button variant="outline" size="sm" className="w-full" onClick={onEdit}>
              Revisar ficha cadastral
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

type DependentRow = {
  id: string;
  full_name: string;
  relationship: string | null;
  birth_date: string | null;
  cpf: string | null;
  rg: string | null;
};
type DocRow = {
  id: string;
  type: string;
  storage_path: string;
  signed_url: string | null;
  dependent_id: string | null;
};

type DependentDraft = {
  full_name: string;
  relationship: string;
  birth_date: string;
  cpf: string;
  rg: string;
};

type DependentActions = {
  token: string;
  uploadDoc: (
    type: DocType,
    file: File,
    opts?: { dependent_id?: string; create_dependent?: boolean; label?: string },
  ) => Promise<DependentRow | null>;
  uploading: string | null;
  saveDependent: (args: {
    data: {
      token: string;
      id?: string;
      full_name: string;
      relationship?: string;
      birth_date?: string;
      cpf?: string;
      rg?: string;
    };
  }) => Promise<DependentRow>;
  dropDependent: (args: { data: { token: string; id: string } }) => Promise<{ ok: boolean }>;
  dropDoc: (args: { data: { token: string; id: string } }) => Promise<{ ok: boolean }>;
  onChange: () => void;
};

const emptyDependentDraft = (): DependentDraft => ({
  full_name: "",
  relationship: "filho",
  birth_date: "",
  cpf: "",
  rg: "",
});

function DependentFields({ draft, onChange, prefix }: {
  draft: DependentDraft;
  onChange: (patch: Partial<DependentDraft>) => void;
  prefix: string;
}) {
  return (
    <div className="space-y-2">
      <div>
        <Label htmlFor={`${prefix}-name`} className="text-[11px]">Nome completo</Label>
        <Input
          id={`${prefix}-name`}
          placeholder="NOME COMPLETO"
          value={draft.full_name}
          onChange={(e) => onChange({ full_name: e.target.value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase() })}
        />
      </div>
      <Grid2>
        <div>
          <Label htmlFor={`${prefix}-relationship`} className="text-[11px]">Parentesco</Label>
          <select
            id={`${prefix}-relationship`}
            className="h-9 w-full rounded-md border bg-background px-2 text-sm"
            value={draft.relationship}
            onChange={(e) => onChange({ relationship: e.target.value })}
          >
            <option value="filho">Filho(a)</option>
            <option value="conjuge">Cônjuge</option>
            <option value="outro">Outro</option>
          </select>
        </div>
        <div>
          <Label htmlFor={`${prefix}-birth`} className="text-[11px]">Data de nascimento</Label>
          <Input
            id={`${prefix}-birth`}
            type="date"
            value={draft.birth_date}
            onChange={(e) => onChange({ birth_date: e.target.value })}
          />
        </div>
      </Grid2>
      <Grid2>
        <div>
          <Label htmlFor={`${prefix}-cpf`} className="text-[11px]">CPF <span className="text-destructive">*</span></Label>
          <Input
            id={`${prefix}-cpf`}
            placeholder="000.000.000-00"
            value={draft.cpf}
            aria-invalid={draft.cpf.replace(/\D/g, "").length !== 11}
            className={draft.cpf.replace(/\D/g, "").length !== 11 ? "border-destructive focus-visible:ring-destructive" : undefined}
            onChange={(e) => onChange({ cpf: maskCpf(e.target.value) })}
          />
          {draft.cpf.replace(/\D/g, "").length !== 11 && (
            <p className="mt-1 text-[11px] text-destructive">CPF não lido no documento. Digite o CPF do dependente.</p>
          )}
        </div>
        <div>
          <Label htmlFor={`${prefix}-rg`} className="text-[11px]">RG</Label>
          <Input
            id={`${prefix}-rg`}
            placeholder="RG"
            value={draft.rg}
            onChange={(e) => onChange({ rg: e.target.value })}
          />
        </div>
      </Grid2>
    </div>
  );
}

function DependentUploadButton({ type, label, uploadKey, uploading, onFile }: {
  type: DocType;
  label: string;
  uploadKey: string;
  uploading: string | null;
  onFile: (type: DocType, file: File) => void;
}) {
  const busy = uploading === uploadKey;
  return (
    <label className={`cursor-pointer rounded-md border border-dashed p-3 text-center text-xs font-medium ${busy ? "opacity-60" : "hover:bg-accent"}`}>
      <input
        type="file"
        accept="application/pdf,image/jpeg,image/png"
        className="hidden"
        disabled={busy}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(type, file);
          e.target.value = "";
        }}
      />
      <span className="flex items-center justify-center gap-2">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
        {busy ? "Lendo documento..." : label}
      </span>
    </label>
  );
}

function DependentCard({ dep, documents, ...actions }: DependentActions & { dep: DependentRow; documents: DocRow[] }) {
  const { token, uploadDoc, uploading, saveDependent, dropDependent, dropDoc, onChange } = actions;
  const [draft, setDraft] = useState<DependentDraft>(() => ({
    full_name: normalizeDependentName(dep.full_name),
    relationship: dep.relationship ?? "filho",
    birth_date: dep.birth_date ?? "",
    cpf: dep.cpf ?? "",
    rg: dep.rg ?? "",
  }));
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft({
      full_name: normalizeDependentName(dep.full_name),
      relationship: dep.relationship ?? "filho",
      birth_date: dep.birth_date ?? "",
      cpf: dep.cpf ?? "",
      rg: dep.rg ?? "",
    });
  }, [dep.id, dep.full_name, dep.relationship, dep.birth_date, dep.cpf, dep.rg]);

  const age = dep.birth_date
    ? Math.floor((Date.now() - new Date(`${dep.birth_date}T12:00:00`).getTime()) / (365.25 * 24 * 3600 * 1000))
    : null;
  const needsRgCpf = age !== null && age >= 21;
  const needsVacina = age !== null && age < 7;
  const depDocList: Array<{ type: DocType; label: string; required: boolean }> = [
    { type: "dependente_certidao", label: "Certidão de nascimento", required: true },
    { type: "dependente_rg_cpf", label: "RG e CPF", required: needsRgCpf },
    { type: "dependente_vacinacao", label: "Carteira de vacinação", required: needsVacina },
    { type: "dependente_escolar", label: "Comprovante escolar", required: false },
  ];

  async function save() {
    if (!draft.full_name.trim() || normalizeDependentName(draft.full_name) === DEPENDENT_NAME_PLACEHOLDER) {
      return toast.error("Informe o nome do dependente");
    }
    if (draft.cpf.replace(/\D/g, "").length !== 11) {
      return toast.error("Informe o CPF do dependente (11 dígitos)");
    }
    setSaving(true);
    try {
      await saveDependent({ data: { token, id: dep.id, ...draft } });
      toast.success("Dados do dependente salvos");
      onChange();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao salvar dependente");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-md border p-3">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <div className="text-sm font-medium">Dados do dependente</div>
          <div className="text-[11px] text-muted-foreground">
            Revise os dados lidos pelo OCR e corrija se necessário. {age !== null ? `${age} anos.` : ""}
          </div>
        </div>
        <Button
          size="sm"
          variant="ghost"
          aria-label={`Remover ${dep.full_name}`}
          onClick={async () => {
            if (!confirm("Remover este dependente?")) return;
            await dropDependent({ data: { token, id: dep.id } });
            onChange();
          }}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      <DependentFields draft={draft} prefix={`dependent-${dep.id}`} onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))} />
      <Button size="sm" variant="outline" className="mt-2 w-full" disabled={saving} onClick={save}>
        {saving ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
        Salvar dados do dependente
      </Button>

      <div className="mt-4 space-y-2 border-t pt-3">
        <div className="text-xs font-semibold">Documentos e leitura OCR</div>
        {depDocList.map((document) => {
          const files = documents.filter((item) => item.type === document.type);
          const key = `${document.type}:${dep.id}`;
          return (
            <div key={document.type} className="space-y-1 rounded bg-muted/30 p-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <div className="font-medium">
                  {document.label}
                  {document.required && <span className="ml-1 text-destructive">*</span>}
                </div>
                <label className="cursor-pointer">
                  <input
                    type="file"
                    accept="application/pdf,image/jpeg,image/png"
                    className="hidden"
                    disabled={uploading === key}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) uploadDoc(document.type, file, { dependent_id: dep.id });
                      e.target.value = "";
                    }}
                  />
                  <span className="inline-flex h-7 items-center gap-1 rounded-md border bg-background px-2 text-xs hover:bg-accent">
                    {uploading === key ? <Loader2 className="h-3 w-3 animate-spin" /> : <Upload className="h-3 w-3" />}
                    {uploading === key ? "Lendo..." : "Enviar"}
                  </span>
                </label>
              </div>
              <div className="text-[11px] text-muted-foreground">
                {files.length === 0 ? "Nenhum arquivo" : `${files.length} arquivo(s)`}
                {files.map((file) => (
                  <span key={file.id} className="ml-1">
                    · <a href={file.signed_url ?? "#"} target="_blank" rel="noreferrer" className="text-primary underline">ver</a>
                    <button
                      className="ml-1 text-destructive"
                      aria-label="Excluir documento"
                      onClick={async () => {
                        await dropDoc({ data: { token, id: file.id } });
                        onChange();
                      }}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DependentsBlock(props: DependentActions & { dependents: DependentRow[]; documents: DocRow[] }) {
  const { token, dependents, documents, uploadDoc, uploading, saveDependent, onChange } = props;
  const [hasDeps, setHasDeps] = useState<"sim" | "nao" | null>(dependents.length > 0 ? "sim" : null);
  const [adding, setAdding] = useState(false);
  const [manual, setManual] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<DependentDraft>(emptyDependentDraft());

  async function addDep() {
    if (!draft.full_name.trim()) return toast.error("Informe o nome");
    setSaving(true);
    try {
      await saveDependent({ data: { token, ...draft } });
      toast.success("Dependente adicionado");
      setDraft(emptyDependentDraft());
      setAdding(false);
      setManual(false);
      onChange();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao adicionar dependente");
    } finally {
      setSaving(false);
    }
  }

  async function startWithDocument(type: DocType, file: File) {
    const created = await uploadDoc(type, file, { create_dependent: true });
    if (created) {
      setAdding(false);
      setManual(false);
      setDraft(emptyDependentDraft());
    }
  }

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-sm font-semibold">Dependentes ou filhos</div>
            <div className="text-xs text-muted-foreground">Possui filhos ou dependentes?</div>
          </div>
          <div className="flex gap-1">
            <Button size="sm" variant={hasDeps === "sim" ? "default" : "outline"} onClick={() => setHasDeps("sim")}>Sim</Button>
            <Button size="sm" variant={hasDeps === "nao" ? "default" : "outline"} onClick={() => setHasDeps("nao")}>Não</Button>
          </div>
        </div>

        {hasDeps === "sim" && (
          <div className="space-y-3">
            {dependents.map((dep) => (
              <DependentCard
                key={dep.id}
                {...props}
                dep={dep}
                documents={documents.filter((document) => document.dependent_id === dep.id)}
              />
            ))}

            {adding ? (
              <div className="space-y-3 rounded-md border bg-muted/30 p-3">
                <div>
                  <div className="text-sm font-medium">1. Anexe um documento do dependente</div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    A leitura OCR preencherá os dados automaticamente. Depois você poderá revisar e corrigir todos os campos.
                  </p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <DependentUploadButton
                    type="dependente_certidao"
                    label="Anexar certidão de nascimento"
                    uploadKey="dependente_certidao:novo"
                    uploading={uploading}
                    onFile={startWithDocument}
                  />
                  <DependentUploadButton
                    type="dependente_rg_cpf"
                    label="Anexar RG ou CPF"
                    uploadKey="dependente_rg_cpf:novo"
                    uploading={uploading}
                    onFile={startWithDocument}
                  />
                </div>

                <Button size="sm" variant="link" className="h-auto px-0" onClick={() => setManual((value) => !value)}>
                  {manual ? "Ocultar cadastro manual" : "Prefiro digitar os dados manualmente"}
                </Button>
                {manual && (
                  <div className="space-y-2 border-t pt-3">
                    <DependentFields draft={draft} prefix="new-dependent" onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))} />
                    <Button size="sm" className="w-full" disabled={saving} onClick={addDep}>
                      {saving ? <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> : null}
                      Adicionar dependente
                    </Button>
                  </div>
                )}
                <Button size="sm" variant="ghost" className="w-full" onClick={() => { setAdding(false); setManual(false); }}>
                  Cancelar
                </Button>
              </div>
            ) : (
              <Button variant="outline" size="sm" className="w-full" onClick={() => setAdding(true)}>
                + Adicionar dependente pelos documentos
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Done({ title, desc }: { title: string; desc: string }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-white px-4">
      <Card className="w-full max-w-sm">
        <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h1 className="text-xl font-semibold">{title}</h1>
          <p className="text-sm text-muted-foreground">{desc}</p>
        </CardContent>
      </Card>
    </div>
  );
}
