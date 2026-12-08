import { createFileRoute, Link, useBlocker } from "@tanstack/react-router";
import { maskCpf, cpfAware, formatCpf } from "@/lib/cpf";
import { useServerFn } from "@tanstack/react-start";
import { getConsentReceiptUrl } from "@/lib/lgpd.functions";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { ArrowLeft, CheckCircle2, XCircle, FileText, Pencil, Save, X, RotateCcw, AlertTriangle, Trash2, Undo2, Download, ExternalLink, Printer } from "lucide-react";
import { consolidateFicha, FICHA_FIELDS, ORIGEM_LABEL } from "@/lib/ficha-consolidation";
import { downloadFichaPdf } from "@/lib/ficha-pdf";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CandidateStageCard } from "@/components/CandidateStageCard";
import { CorrectionRequestCard } from "@/components/CorrectionRequestCard";
import { CandidateLinkCard } from "@/components/CandidateLinkCard";
import { DuplicateCandidatesCard } from "@/components/DuplicateCandidatesCard";
import { DiscCard } from "@/components/DiscCard";
import { HrIndicatorsCard } from "@/components/HrIndicatorsCard";
import { CandidateDependents } from "@/components/CandidateDependents";
import { CandidateDocumentPreview } from "@/components/CandidateDocumentPreview";
import { HrDocumentUpload, HrAdmissionBar } from "@/components/HrDocumentUpload";
import { asoDraft, ASO_LABELS } from "@/lib/ocr/aso";
import { hasApprovalAso } from "@/lib/validation/candidate-approval";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import { CandidateStatusBadge } from "@/components/CandidateStatusBadge";
import { crossCheckCandidate, extractDeclaredFromFormData, type CrossCheckResult } from "@/lib/validation/cross-check";
import { RACE_OPTIONS } from "@/lib/validation/candidate-submission";
import { candidateRegistrationDateSchema, hasCandidateRegistrationDateChanged } from "@/lib/validation/candidate-registration-date";
import {
  approveCandidate,
  getCandidateById,
  getCandidateNotifications,
  rejectCandidate,
  reopenCandidate,
  updateCandidateBasicsRH,
  updateDocumentOcr,
  updateCandidateForm,
  softDeleteDocumentRH,
  getDocumentLinkRH,
  restoreDocumentRH,
  purgeDocumentRH,
  listLgpdConsentsForCandidate,
} from "@/lib/candidates.functions";

export const Route = createFileRoute("/_authenticated/candidatos/$id")({
  head: () => ({ meta: [
    { title: "Ficha do candidato | Mudaflor People" },
    { name: "description", content: "Ficha consolidada, documentos e histórico de admissão do candidato." },
    { property: "og:title", content: "Ficha do candidato | Mudaflor People" },
    { property: "og:description", content: "Ficha consolidada, documentos e histórico de admissão do candidato." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: CandidatoDetailPage,
});

const DOC_LABELS: Record<string, string> = {
  aso: "ASO — Atestado de Saúde Ocupacional",
  rg: "RG", cpf: "CPF", cnh: "CNH",
  ctps: "Carteira de Trabalho",
  titulo_eleitor: "Título de Eleitor",
  foto_3x4: "Foto 3x4",
  certidao: "Certidão Nascimento/Casamento",
  reservista: "Reservista",
  pis_pasep: "PIS/PASEP/NIT",
  comprovante_residencia: "Comprovante de residência",
  escolaridade: "Escolaridade",
  certificado_curso: "Certificado de curso",
  vacinacao_covid: "Vacinação Covid",
  cartao_sus: "Cartão SUS",
  curriculo: "Currículo",
  dependente_certidao: "Dep — Certidão",
  dependente_rg_cpf: "Dep — RG/CPF",
  dependente_vacinacao: "Dep — Vacinação",
  dependente_escolar: "Dep — Escolar",
};

type OcrShape = { values?: Record<string, string>; confidences?: Record<string, number> };
function parseOcr(ocr_data: unknown): { values: Record<string, string>; confidences: Record<string, number> } {
  const raw = (ocr_data ?? {}) as OcrShape & Record<string, unknown>;
  if (raw && typeof raw === "object" && "values" in raw && raw.values) {
    return { values: raw.values as Record<string, string>, confidences: (raw.confidences ?? {}) as Record<string, number> };
  }
  return { values: raw as Record<string, string>, confidences: {} };
}

function CandidatoDetailPage() {
  const { id } = Route.useParams();
  const get = useServerFn(getCandidateById);
  const approve = useServerFn(approveCandidate);
  const reject = useServerFn(rejectCandidate);
  const reopen = useServerFn(reopenCandidate);
  const updateForm = useServerFn(updateCandidateForm);
  const updateBasics = useServerFn(updateCandidateBasicsRH);
  const updateOcr = useServerFn(updateDocumentOcr);
  const getNotif = useServerFn(getCandidateNotifications);
  const softDelete = useServerFn(softDeleteDocumentRH);
  const getDocLink = useServerFn(getDocumentLinkRH);
  // Baixa o arquivo para a memória do navegador e abre/salva a partir dele.
  // Evita o bloqueio do navegador ao abrir arquivos de outro endereço.
  const openDoc = async (documentId: string, download: boolean) => {
    const w = download ? null : window.open("", "_blank");
    try {
      const { url } = await getDocLink({ data: { document_id: documentId, download: false } });
      const res = await fetch(url);
      if (!res.ok) throw new Error("Não foi possível carregar o arquivo");
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      const d = q.data?.documents.find((x) => x.id === documentId);
      const ext = d?.storage_path.split(".").pop() ?? "pdf";
      if (download || !w) {
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = `${DOC_LABELS[d?.type ?? ""] ?? d?.type ?? "documento"}.${ext}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        w.location.href = blobUrl;
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
    } catch (e) {
      w?.close();
      toast.error(e instanceof Error ? e.message : "Erro ao abrir documento");
    }
  };
  const restoreDoc = useServerFn(restoreDocumentRH);
  const purgeDoc = useServerFn(purgeDocumentRH);
  const getConsents = useServerFn(listLgpdConsentsForCandidate);
  const receiptUrlFn = useServerFn(getConsentReceiptUrl);
  const qc = useQueryClient();

  const q = useQuery({ queryKey: ["candidate", id], queryFn: () => get({ data: { id } }) });
  const notifQ = useQuery({ queryKey: ["candidate-notif", id], queryFn: () => getNotif({ data: { id } }) });
  const consentsQ = useQuery({ queryKey: ["candidate-lgpd", id], queryFn: () => getConsents({ data: { candidate_id: id } }) });

  const [activeDoc, setActiveDoc] = useState<string | null>(null);
  const [editing, setEditing] = useState<Record<string, string>>({});
  const [reason, setReason] = useState("");
  const [editingBasics, setEditingBasics] = useState(false);
  const [editingFicha, setEditingFicha] = useState(false);
  const [editingOcr, setEditingOcr] = useState(false);
  const [ocrDraft, setOcrDraft] = useState<Record<string, string>>({});
  const [basics, setBasics] = useState({ full_name: "", cpf: "", email: "", phone: "", position: "", data_cadastro: "" });
  const [confirmDateChange, setConfirmDateChange] = useState(false);
  const [savingBasics, setSavingBasics] = useState(false);
  const [activeTab, setActiveTab] = useState("basicos");
  const [pendingTab, setPendingTab] = useState<string | null>(null);
  const [savingPending, setSavingPending] = useState(false);
  const [indicatorsDirty, setIndicatorsDirty] = useState(false);
  const indicatorsSaveRef = useRef<(() => Promise<boolean>) | null>(null);

  useEffect(() => {
    if (q.data?.documents && !activeDoc) setActiveDoc(q.data.documents[0]?.id ?? null);
  }, [q.data, activeDoc]);

  useEffect(() => {
    if (q.data?.candidate) {
      setBasics({
        full_name: q.data.candidate.full_name ?? "",
        cpf: q.data.candidate.cpf ?? "",
        email: q.data.candidate.email ?? "",
        phone: q.data.candidate.phone ?? "",
        position: q.data.candidate.position ?? "",
        data_cadastro: q.data.candidate.data_cadastro ?? "",
      });
    }
  }, [q.data?.candidate]);

  useEffect(() => {
    setEditingOcr(false);
    const d = q.data?.documents.find((x) => x.id === activeDoc);
    const values = parseOcr(d?.ocr_data).values;
    setOcrDraft(d?.type === "aso" ? asoDraft(values) : values);
  }, [activeDoc, q.data?.documents]);

  const doc = q.data?.documents.find((d) => d.id === activeDoc);
  const candidate = q.data?.candidate;
  const approvalHasAso = hasApprovalAso(q.data?.documents ?? []);

  const approveM = useMutation({
    mutationFn: () => approve({ data: { id } }),
    onSuccess: () => {
      toast.success("Candidato aprovado");
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rejectM = useMutation({
    mutationFn: () => reject({ data: { id, reason } }),
    onSuccess: () => {
      toast.success("Candidato rejeitado");
      setReason("");
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const reopenM = useMutation({
    mutationFn: () => reopen({ data: { id } }),
    onSuccess: () => {
      toast.success("Candidato reaberto — em processo de admissão");
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  async function saveBasics() {
    const dateValidation = candidateRegistrationDateSchema.safeParse(basics.data_cadastro);
    if (!dateValidation.success) {
      toast.error(dateValidation.error.issues[0]?.message ?? "Informe a data de inclusão.");
      return false;
    }
    setSavingBasics(true);
    try {
      await updateBasics({ data: { id, ...basics } });
      toast.success("Dados salvos");
      setConfirmDateChange(false);
      await qc.invalidateQueries({ queryKey: ["candidate", id] });
      setEditingBasics(false);
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao salvar os dados.");
      return false;
    } finally {
      setSavingBasics(false);
    }
  }

  function requestSaveBasics() {
    const dateValidation = candidateRegistrationDateSchema.safeParse(basics.data_cadastro);
    if (!dateValidation.success) {
      toast.error(dateValidation.error.issues[0]?.message ?? "Informe a data de inclusão.");
      return;
    }
    if (hasCandidateRegistrationDateChanged(candidate?.data_cadastro, basics.data_cadastro)) {
      setConfirmDateChange(true);
      return;
    }
    void saveBasics();
  }

  async function saveOcr() {
    if (!doc) return true;
    try {
      const prev = parseOcr(doc.ocr_data);
      await updateOcr({ data: { document_id: doc.id, ocr_data: { values: ocrDraft, confidences: prev.confidences } } });
      toast.success("OCR salvo");
      setEditingOcr(false);
      qc.invalidateQueries({ queryKey: ["candidate", id] });
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro");
      return false;
    }
  }

  async function saveFicha(data?: Record<string, string>) {
    if (!candidate) return false;
    try {
      const fdAll = (candidate.form_data ?? {}) as Record<string, unknown>;
      const fdStr = fdAll as Record<string, string>;
      const profile = (fdAll.perfil_recrutamento ?? {}) as Record<string, unknown>;
      const base = consolidateFicha(
        { ...profile, ...fdAll, full_name: (fdStr.full_name || candidate.full_name), cpf: fdStr.cpf || candidate.cpf || "", email: fdStr.email || candidate.email || "", phone: fdStr.telefone || candidate.phone || "" },
        (q.data?.documents ?? []).map((d) => ({ type: d.type as string, dependent_id: d.dependent_id, ocr_data: d.ocr_data })),
      ).data;
      const merged = data ?? { ...base, ...editing };
      const fd = (candidate.form_data ?? {}) as Record<string, unknown>;
      const prev = new Set(Array.isArray(fd._rh_overrides) ? (fd._rh_overrides as string[]) : []);
      for (const k of Object.keys(editing)) if (editing[k] !== base[k]) prev.add(k);
      const { phone, ...rest } = merged;
      await updateForm({ data: { id, form_data: { ...fd, ...rest, telefone: phone, _rh_overrides: [...prev] } as never } });
      toast.success("Ficha salva");
      setEditing({});
      setEditingFicha(false);
      qc.invalidateQueries({ queryKey: ["candidate", id] });
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao salvar a ficha");
      return false;
    }
  }

  const isDirty = editingBasics || editingFicha || editingOcr || indicatorsDirty;
  const dirtyRef = useRef(false);
  dirtyRef.current = isDirty;
  const blocker = useBlocker({ shouldBlockFn: () => dirtyRef.current, enableBeforeUnload: () => dirtyRef.current, withResolver: true });

  async function saveAllPending() {
    setSavingPending(true);
    try {
      if (editingBasics) {
        if (hasCandidateRegistrationDateChanged(candidate?.data_cadastro, basics.data_cadastro)) {
          setConfirmDateChange(true);
          return false;
        }
        if (!(await saveBasics())) return false;
      }
      if (editingFicha && !(await saveFicha())) return false;
      if (editingOcr && !(await saveOcr())) return false;
      if (indicatorsSaveRef.current && !(await indicatorsSaveRef.current())) return false;
      return true;
    } finally {
      setSavingPending(false);
    }
  }

  async function confirmSavePending() {
    const ok = await saveAllPending();
    if (!ok) { cancelPending(); return; }
    dirtyRef.current = false;
    if (pendingTab) { setActiveTab(pendingTab); setPendingTab(null); }
    if (blocker.status === "blocked") blocker.proceed();
  }

  function cancelPending() {
    setPendingTab(null);
    if (blocker.status === "blocked") blocker.reset();
  }

  function cancelDateChange() {
    setBasics((current) => ({ ...current, data_cadastro: candidate?.data_cadastro ?? "" }));
    setConfirmDateChange(false);
  }

  if (q.isLoading) return <p className="text-sm text-muted-foreground">Carregando…</p>;
  if (q.isError || !candidate) return <p className="text-sm text-rose-600">Erro ao carregar candidato.</p>;

  const formData = (candidate.form_data ?? {}) as Record<string, string>;
  const reviewedDocuments = (candidate.form_data as Record<string, unknown> | null)?.documentos_revisados as Record<string, Record<string, string>> | undefined;
  const recruitmentProfile = ((candidate.form_data as Record<string, unknown> | null)?.perfil_recrutamento ?? {}) as Record<string, unknown>;
  const resumeDocument = q.data?.documents.find((document) => document.type === "curriculo");
  const hasSubmitted = Object.keys(formData).some((key) => key !== "perfil_recrutamento");
  const hrTakeover = (candidate.form_data as Record<string, unknown> | null)?.conduzido_por_rh as { nome?: string | null; em?: string } | undefined;

  return (
    <div className="mx-auto max-w-7xl space-y-4">
      <div className="flex items-center gap-3">
        <Button asChild variant="ghost" size="sm"><Link to="/candidatos"><ArrowLeft className="h-4 w-4" /> Voltar</Link></Button>
        <div className="flex-1">
          <h1 className="text-2xl font-semibold">
            {candidate.codigo != null && <span className="mr-2 font-mono text-muted-foreground">#{candidate.codigo}</span>}
            {candidate.full_name}
          </h1>
          <p className="text-sm text-muted-foreground">{candidate.position ?? "—"} · {candidate.email ?? "sem email"}</p>
        </div>
        <CandidateStatusBadge status={candidate.status as never} />
      </div>


      <AlertDialog open={blocker.status === "blocked" || pendingTab !== null} onOpenChange={(open) => { if (!open && !savingPending) cancelPending(); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Alterações não salvas</AlertDialogTitle>
            <AlertDialogDescription>AS INFORMAÇÕES NÃO FORAM SALVAS, DESEJA SALVAR AGORA?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={savingPending} onClick={cancelPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={savingPending} onClick={(e) => { e.preventDefault(); void confirmSavePending(); }}>
              {savingPending ? "Salvando…" : "Salvar"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Tabs value={activeTab} onValueChange={(v) => { if (isDirty) setPendingTab(v); else setActiveTab(v); }} className="space-y-4">
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 p-1">
          <TabsTrigger value="basicos">Dados básicos</TabsTrigger>
          <TabsTrigger value="indicadores">Indicadores de RH</TabsTrigger>
          <TabsTrigger value="perfil">Análise de perfil</TabsTrigger>
          <TabsTrigger value="workflow">Workflow do candidato</TabsTrigger>
        </TabsList>
        <TabsContent value="basicos" className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="text-sm">Dados básicos</CardTitle>
          {!editingBasics ? (
            <Button size="sm" variant="outline" onClick={() => setEditingBasics(true)}>
              <Pencil className="h-3.5 w-3.5" /> Editar
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" disabled={savingBasics} onClick={() => {
                setBasics({
                  full_name: candidate.full_name ?? "",
                  cpf: candidate.cpf ?? "",
                  email: candidate.email ?? "",
                  phone: candidate.phone ?? "",
                  position: candidate.position ?? "",
                  data_cadastro: candidate.data_cadastro ?? "",
                });
                setEditingBasics(false);
              }}>
                <X className="h-3.5 w-3.5" /> Cancelar
              </Button>
              <Button size="sm" disabled={savingBasics} onClick={requestSaveBasics}>
                <Save className="h-3.5 w-3.5" /> {savingBasics ? "Salvando…" : "Salvar"}
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="divide-y divide-border">
          {([
            ["full_name", "Nome completo"],
            ["cpf", "CPF"],
            ["email", "Email"],
            ["phone", "Telefone"],
            ["position", "Cargo"],
            ["data_cadastro", "Data de inclusão"],
          ] as const).map(([k, label]) => (
            <div key={k} className="grid gap-1 py-2.5 sm:grid-cols-[220px_1fr] sm:items-center sm:gap-4">
              <Label htmlFor={`basic-${k}`} className="text-sm font-medium text-muted-foreground">{label}:</Label>
              {!editingBasics ? (
                <div className="break-words text-sm font-medium text-foreground">
                  {(k === "cpf" ? maskCpf(basics[k]) : k === "data_cadastro" && basics[k] ? basics[k].split("-").reverse().join("/") : basics[k]) || "—"}
                </div>
              ) : (
              <Input
                id={`basic-${k}`}
                type={k === "data_cadastro" ? "date" : "text"}
                required={k === "data_cadastro"}
                value={k === "cpf" ? maskCpf(basics[k]) : basics[k]}
                disabled={!editingBasics}
                onChange={(e) => setBasics({ ...basics, [k]: k === "cpf" ? maskCpf(e.target.value) : e.target.value })}
              />
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <AlertDialog open={confirmDateChange} onOpenChange={(open) => open ? setConfirmDateChange(true) : cancelDateChange()}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>tem certeza de que deseja alterar data de cadastro?</AlertDialogTitle>
            <AlertDialogDescription>A data de inclusão só será atualizada após a sua confirmação.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={savingBasics}>Cancelar</AlertDialogCancel>
            <AlertDialogAction disabled={savingBasics} onClick={(event) => {
              event.preventDefault();
              void saveBasics();
            }}>
              {savingBasics ? "Salvando…" : "OK"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DuplicateCandidatesCard candidateId={id} />
        </TabsContent>
        <TabsContent value="indicadores">
      <HrIndicatorsCard candidateId={id} candidate={candidate as unknown as Record<string, unknown>} onPendingChange={(save) => { indicatorsSaveRef.current = save; setIndicatorsDirty(save !== null); }} />
        </TabsContent>
        <TabsContent value="perfil">
      <DiscCard candidateId={id} name={candidate.full_name} phone={candidate.phone} />
        </TabsContent>
        <TabsContent value="workflow" className="space-y-4">
      <CandidateLinkCard candidateId={id} />

      <CandidateStageCard
        candidateId={id}
        stage={(candidate.stage ?? "cadastro_iniciado") as never}
        stageNote={candidate.stage_note}
      />

      {hrTakeover && <HrAdmissionBar candidateId={id} info={hrTakeover} />}
      <Tabs defaultValue="documentos">
        <TabsList className="h-auto flex-wrap justify-start gap-1">
          <TabsTrigger value="documentos">Documentos & OCR</TabsTrigger>
          <TabsTrigger value="ficha">Ficha cadastral</TabsTrigger>
          <TabsTrigger value="conferencia">Conferência cruzada</TabsTrigger>
          <TabsTrigger value="dependentes">Dependentes</TabsTrigger>
          <TabsTrigger value="lixeira">
            Lixeira{q.data?.trash?.length ? ` (${q.data.trash.length})` : ""}
          </TabsTrigger>
          <TabsTrigger value="historico">Histórico</TabsTrigger>
          <TabsTrigger value="lgpd">Termo LGPD</TabsTrigger>
        </TabsList>

        <TabsContent value="documentos" className="space-y-3">
          <div className="flex flex-wrap justify-end gap-2"><HrDocumentUpload candidateId={id} labels={DOC_LABELS} takenOver={!!hrTakeover} asoOnly /><HrDocumentUpload candidateId={id} labels={DOC_LABELS} takenOver={!!hrTakeover} /></div>
          <div className={`grid gap-4 ${hasSubmitted || doc?.type === "aso" ? "lg:grid-cols-[280px_1fr_360px]" : "lg:grid-cols-[280px_1fr]"}`}>
            <Card>
              <CardHeader><CardTitle className="text-sm">Documentos enviados</CardTitle></CardHeader>
              <CardContent className="space-y-1 p-2">
                {q.data!.documents.length === 0 && (
                  <p className="px-2 py-3 text-xs text-muted-foreground">Nenhum documento ainda.</p>
                )}
                {q.data!.documents.map((d) => (
                  <div
                    key={d.id}
                    className={`flex w-full items-center gap-1 rounded-md pr-1 text-sm ${
                      activeDoc === d.id ? "bg-accent text-accent-foreground" : "hover:bg-muted"
                    }`}
                  >
                    <button
                      onClick={() => setActiveDoc(d.id)}
                      className="flex flex-1 items-center gap-2 px-2 py-2 text-left"
                    >
                      <FileText className="h-4 w-4" />
                      <div className="flex-1">
                        <div className="font-medium">{DOC_LABELS[d.type] ?? d.type}</div>
                        <div className="text-[11px] text-muted-foreground">
                          Confiança: {Math.round((d.ocr_confidence ?? 0) * 100)}%
                        </div>
                      </div>
                    </button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-7 w-7 text-muted-foreground hover:text-rose-600"
                          aria-label="Excluir documento"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Tem certeza de que deseja excluir esse arquivo?</AlertDialogTitle>
                          <AlertDialogDescription>
                            O arquivo <strong>{DOC_LABELS[d.type] ?? d.type}</strong> será movido para a lixeira e ficará disponível para restauração por <strong>30 dias</strong> antes de ser excluído permanentemente.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={async () => {
                              try {
                                await softDelete({ data: { document_id: d.id } });
                                toast.success("Documento movido para a lixeira");
                                if (activeDoc === d.id) setActiveDoc(null);
                                qc.invalidateQueries({ queryKey: ["candidate", id] });
                              } catch (e) {
                                toast.error(e instanceof Error ? e.message : "Erro");
                              }
                            }}
                          >
                            Mover para lixeira
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="overflow-hidden">
              {doc && (
                <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
                  <span className="truncate text-sm font-medium">{DOC_LABELS[doc.type] ?? doc.type}</span>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => openDoc(doc.id, false)}>
                      <ExternalLink className="h-3.5 w-3.5" /> Abrir
                    </Button>
                    <Button size="sm" onClick={() => openDoc(doc.id, true)}>
                      <Download className="h-3.5 w-3.5" /> Baixar
                    </Button>
                  </div>
                </div>
              )}
              <CardContent className="flex min-h-[400px] items-center justify-center bg-muted/30 p-2">
                {doc ? (
                  <CandidateDocumentPreview key={doc.id} documentId={doc.id} isPdf={/\.(pdf)$/i.test(doc.storage_path)} />
                ) : (
                  <p className="text-sm text-muted-foreground">Selecione um documento</p>
                )}
              </CardContent>
            </Card>

            {(hasSubmitted || doc?.type === "aso") && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm">Dados extraídos (OCR) — avançado</CardTitle>
                {doc && (!editingOcr ? (
                  <Button size="sm" variant="outline" onClick={() => setEditingOcr(true)}>
                    <Pencil className="h-3.5 w-3.5" /> Editar
                  </Button>
                ) : (
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => {
                      const values = parseOcr(doc.ocr_data).values;
                      setOcrDraft(doc.type === "aso" ? asoDraft(values) : values);
                      setEditingOcr(false);
                    }}>
                      <X className="h-3.5 w-3.5" />
                    </Button>
                    <Button size="sm" onClick={() => void saveOcr()}>
                      <Save className="h-3.5 w-3.5" /> Salvar
                    </Button>
                  </div>
                ))}
              </CardHeader>
              <CardContent className="space-y-3">
                {doc ? (
                  Object.entries(ocrDraft).length === 0 ? (
                    <p className="text-sm text-muted-foreground">Nenhum dado extraído.</p>
                  ) : (
                    Object.entries(ocrDraft).map(([k, v]) => {
                      const conf = doc ? parseOcr(doc.ocr_data).confidences[k] : undefined;
                      const confPct = typeof conf === "number" ? Math.round(conf * 100) : null;
                      const low = confPct !== null && confPct < 90;
                      return (
                        <div key={k} className="space-y-1">
                          <div className="flex items-center justify-between">
                            <Label className="text-xs uppercase tracking-wide text-muted-foreground">{doc.type === "aso" ? ASO_LABELS[k] ?? k.replace(/_/g, " ") : k.replace(/_/g, " ")}</Label>
                            {confPct !== null && (
                              <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${low ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-900"}`}>
                                {low ? "⚠" : "✓"} {confPct}%
                              </span>
                            )}
                          </div>
                          {doc.type === "aso" && k === "exames_realizados" ? <Textarea value={v} disabled={!editingOcr} rows={6} onChange={(e) => setOcrDraft({ ...ocrDraft, [k]: e.target.value })} /> : <Input
                            value={cpfAware(k, String(v ?? ""))}
                            disabled={!editingOcr}
                            onChange={(e) => setOcrDraft({ ...ocrDraft, [k]: e.target.value })}
                            className={low ? "border-amber-400" : undefined}
                          />}
                        </div>
                      );
                    })
                  )
                ) : (
                  <p className="text-sm text-muted-foreground">—</p>
                )}
              </CardContent>
            </Card>
            )}
          </div>

        </TabsContent>

        <TabsContent value="ficha">
          {(() => {
            const fichaDocs = q.data!.documents.map((d) => ({ type: d.type as string, dependent_id: d.dependent_id, ocr_data: d.ocr_data }));
            const consolidated = consolidateFicha(
              { ...recruitmentProfile, ...(candidate.form_data as Record<string, unknown> ?? {}), full_name: (formData.full_name || candidate.full_name), cpf: formData.cpf || candidate.cpf || "", email: formData.email || candidate.email || "", phone: formData.telefone || candidate.phone || "" },
              fichaDocs,
            );
            return (
          <div className="space-y-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between space-y-0">
              <CardTitle className="text-sm">Ficha consolidada</CardTitle>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => downloadFichaPdf(candidate, { ...consolidated.data, ...editing }, consolidated.origem, RACE_OPTIONS.find((o) => o.value === (editing.cor_raca ?? consolidated.data.cor_raca))?.label ?? "")}>
                  <Printer className="h-3.5 w-3.5" /> Imprimir PDF
                </Button>
              {!editingFicha ? (
                <Button size="sm" variant="outline" onClick={() => setEditingFicha(true)}>
                  <Pencil className="h-3.5 w-3.5" /> Editar
                </Button>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => { setEditing({}); setEditingFicha(false); }}>
                  <X className="h-3.5 w-3.5" /> Cancelar
                </Button>
              )}
              </div>
            </CardHeader>
            <CardContent>
              <p className="mb-3 text-xs text-muted-foreground">Preenchida com os dados dos documentos oficiais (RG, CNH, CPF, comprovante…). A origem aparece abaixo de cada campo; correções do RH prevalecem.</p>
              <FichaForm
                disabled={!editingFicha}
                initial={consolidated.data}
                origem={consolidated.origem}
                editing={editing}
                setEditing={setEditing}
                onSave={async (data) => { await saveFicha(data); }}
              />
              {reviewedDocuments && Object.keys(reviewedDocuments).length > 0 && <section className="mt-5 space-y-3 border-t pt-4">
                <h3 className="text-sm font-medium">Dados dos documentos revisados pelo candidato</h3>
                {q.data?.documents.filter((document) => reviewedDocuments[document.id]).map((document) => <div key={document.id} className="space-y-2">
                  <h4 className="text-xs font-medium">{DOC_LABELS[document.type] ?? document.type}</h4>
                  <dl className="grid gap-2 sm:grid-cols-2">
                    {Object.entries(reviewedDocuments[document.id]).map(([key, value]) => <div key={key} className="min-w-0">
                      <dt className="text-xs text-muted-foreground">{key.replace(/_/g, " ")}</dt>
                      <dd className="break-words text-sm">{cpfAware(key, String(value ?? "")) || "—"}</dd>
                    </div>)}
                  </dl>
                </div>)}
              </section>}
            </CardContent>
          </Card>
          {(resumeDocument || Object.keys(recruitmentProfile).length > 0) && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0">
                <CardTitle className="text-sm">Currículo e perfil profissional</CardTitle>
                {resumeDocument && (
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => openDoc(resumeDocument.id, false)}>
                      <ExternalLink className="h-3.5 w-3.5" /> Abrir PDF
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => openDoc(resumeDocument.id, true)}>
                      <Download className="h-3.5 w-3.5" /> Baixar
                    </Button>
                  </div>
                )}
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {resumeDocument?.label && (
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <FileText className="h-4 w-4" /> {resumeDocument.label}
                  </div>
                )}
                {typeof recruitmentProfile.resumo_experiencias === "string" && recruitmentProfile.resumo_experiencias && (
                  <div>
                    <div className="mb-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">Resumo das experiências</div>
                    <p className="whitespace-pre-wrap">{recruitmentProfile.resumo_experiencias}</p>
                  </div>
                )}
                {Array.isArray(recruitmentProfile.palavras_chave) && recruitmentProfile.palavras_chave.length > 0 && (
                  <div>
                    <div className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Palavras-chave</div>
                    <div className="flex flex-wrap gap-2">
                      {(recruitmentProfile.palavras_chave as unknown[]).map((keyword, index) => (
                        <span key={`${String(keyword)}-${index}`} className="rounded-md bg-muted px-2 py-1 text-xs">{String(keyword)}</span>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
          </div>
            );
          })()}
        </TabsContent>

        <TabsContent value="conferencia">
          <CrossCheckCard
            result={crossCheckCandidate({
              declared: extractDeclaredFromFormData(candidate.form_data as Record<string, unknown>, {
                full_name: candidate.full_name,
                cpf: candidate.cpf,
              }),
              documents: q.data!.documents.map((d) => ({ type: d.type, dependent_id: d.dependent_id, ocr_data: d.ocr_data })),
            })}
          />
        </TabsContent>

        <TabsContent value="dependentes">
          <CandidateDependents
            candidateId={id}
            dependents={q.data?.dependents ?? []}
            documents={q.data?.documents ?? []}
            formData={candidate.form_data}
            openDocument={openDoc}
          />
        </TabsContent>

        <TabsContent value="lixeira">
          <Card>
            <CardContent className="p-4">
              {(q.data?.trash?.length ?? 0) === 0 ? (
                <p className="text-sm text-muted-foreground">A lixeira está vazia.</p>
              ) : (
                <ul className="space-y-2">
                  {q.data!.trash!.map((d) => {
                    const deletedAt = d.deleted_at ? new Date(d.deleted_at) : null;
                    const expiresAt = deletedAt ? new Date(deletedAt.getTime() + 30 * 24 * 60 * 60 * 1000) : null;
                    const daysLeft = expiresAt
                      ? Math.max(0, Math.ceil((expiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000)))
                      : 0;
                    return (
                      <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3 text-sm">
                        <div className="flex items-center gap-2">
                          <FileText className="h-4 w-4 text-muted-foreground" />
                          <div>
                            <div className="font-medium">{DOC_LABELS[d.type] ?? d.type}</div>
                            <div className="text-[11px] text-muted-foreground">
                              Excluído em {deletedAt?.toLocaleString("pt-BR")} · expira em {daysLeft} dia(s)
                            </div>
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <Button size="sm" variant="ghost" onClick={() => openDoc(d.id, false)}>Visualizar</Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              try {
                                await restoreDoc({ data: { document_id: d.id } });
                                toast.success("Documento restaurado");
                                qc.invalidateQueries({ queryKey: ["candidate", id] });
                              } catch (e) {
                                toast.error(e instanceof Error ? e.message : "Erro");
                              }
                            }}
                          >
                            <Undo2 className="h-3.5 w-3.5" /> Restaurar
                          </Button>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button size="sm" variant="ghost" className="text-rose-600 hover:text-rose-700">
                                <Trash2 className="h-3.5 w-3.5" /> Excluir agora
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Excluir permanentemente?</AlertDialogTitle>
                                <AlertDialogDescription>
                                  Esta ação não pode ser desfeita. O arquivo será removido do armazenamento.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                <AlertDialogAction
                                  onClick={async () => {
                                    try {
                                      await purgeDoc({ data: { document_id: d.id } });
                                      toast.success("Documento excluído permanentemente");
                                      qc.invalidateQueries({ queryKey: ["candidate", id] });
                                    } catch (e) {
                                      toast.error(e instanceof Error ? e.message : "Erro");
                                    }
                                  }}
                                >
                                  Excluir
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="historico">
          <Card>
            <CardContent className="p-4">
              {(notifQ.data?.length ?? 0) === 0 ? (
                <p className="text-sm text-muted-foreground">Nenhum evento ainda.</p>
              ) : (
                <ul className="space-y-2 text-sm">
                  {notifQ.data!.map((n) => (
                    <li key={n.id} className="flex items-center justify-between border-b pb-2 last:border-b-0">
                      <span className="font-medium">{n.event}</span>
                      <span className="text-xs text-muted-foreground">{new Date(n.created_at).toLocaleString("pt-BR")}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="lgpd">
          <Card>
            <CardContent className="space-y-3 p-4">
              <div className="flex items-center justify-between">
                <div className="text-sm font-medium">Registros de aceite do termo LGPD</div>
                <div className="text-xs text-muted-foreground">{consentsQ.data?.length ?? 0} registro(s)</div>
              </div>
              {consentsQ.isLoading && <p className="text-xs text-muted-foreground">Carregando…</p>}
              {consentsQ.data && consentsQ.data.length === 0 && (
                <p className="text-xs text-muted-foreground">Nenhum aceite registrado até o momento.</p>
              )}
              <ul className="space-y-3">
                {consentsQ.data?.map((c) => {
                  const dev = (c.device_info ?? {}) as Record<string, unknown>;
                  const geo = c.geolocation as { lat?: number; lng?: number; accuracy?: number } | null;
                  return (
                    <li key={c.id} className="rounded-md border p-3 text-xs">
                      <div className="mb-2 flex flex-wrap items-center gap-2">
                        <span className="rounded bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800">Assinado</span>
                        <span className="text-muted-foreground">
                          {new Date(c.accepted_at).toLocaleString("pt-BR", { dateStyle: "medium", timeStyle: "medium" })}
                        </span>
                        <span className="text-muted-foreground">• Versão {c.terms_version}</span>
                        {c.revoked_at && <span className="rounded bg-rose-100 px-2 py-0.5 font-medium text-rose-800">Revogado</span>}
                      </div>
                      <div className="grid gap-2 md:grid-cols-2">
                        <Field label="Nome assinado" value={c.signature_name ?? "—"} />
                        <Field label="CPF confirmado" value={c.signature_cpf ? formatCpf(c.signature_cpf) : "—"} />
                        <Field label="IP" value={c.ip_address ?? "—"} />
                        <Field label="Dispositivo" value={String(dev.device_type ?? "—")} />
                        <Field label="Plataforma" value={String(dev.platform ?? "—")} />
                        <Field label="Idioma" value={String(dev.language ?? "—")} />
                        <Field label="Fuso horário" value={String(dev.timezone ?? "—")} />
                        <Field label="Tela" value={dev.screen ? `${(dev.screen as {w:number;h:number}).w}×${(dev.screen as {w:number;h:number}).h}` : "—"} />
                        <Field
                          label="Localização"
                          value={
                            geo && typeof geo.lat === "number" && typeof geo.lng === "number"
                              ? `${geo.lat.toFixed(5)}, ${geo.lng.toFixed(5)}${geo.accuracy ? ` (±${Math.round(geo.accuracy)}m)` : ""}`
                              : c.geo_consent ? "Autorizada — não capturada" : "Não autorizada"
                          }
                        />
                        <Field label="Hash do termo (SHA-256)" value={c.terms_hash ? c.terms_hash.slice(0, 24) + "…" : "—"} />
                      </div>
                      <div className="mt-3">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await receiptUrlFn({ data: { consentId: c.id } }); // registra no histórico
                              const { downloadConsentPdf } = await import("@/lib/lgpd-pdf");
                              await downloadConsentPdf(c as never, q.data?.candidate ?? {});
                            } catch (e) {
                              toast.error(e instanceof Error ? e.message : "Não foi possível gerar o comprovante.");
                            }
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-primary underline-offset-2 hover:underline"
                        >
                          <FileText className="h-3.5 w-3.5" /> Baixar comprovante (PDF)
                        </button>
                      </div>
                      <details className="mt-2">
                        <summary className="cursor-pointer text-[11px] text-muted-foreground hover:text-foreground">Ver User-Agent completo e texto do termo</summary>
                        <div className="mt-2 space-y-2">
                          <div className="rounded bg-muted/50 p-2 text-[11px] font-mono break-all">{c.user_agent ?? "—"}</div>
                          <div className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded bg-muted/40 p-2 text-[11px] text-muted-foreground">
                            {c.terms_text ?? "—"}
                          </div>
                        </div>
                      </details>
                    </li>
                  );
                })}
              </ul>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      <div className="space-y-3">
          {candidate.status !== "aprovado" && candidate.status !== "rejeitado" && candidate.status !== "admitido" && (
            <Card>
              <CardContent className="flex flex-wrap items-end gap-3 p-4">
                <div className="flex-1 min-w-[260px] space-y-1.5">
                  <Label htmlFor="reason">Motivo (em caso de rejeição)</Label>
                  <Textarea id="reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
                </div>
                <div className="space-y-2">
                  {!approvalHasAso && <p className="text-sm text-destructive">ASO obrigatório para aprovação.</p>}
                  <div className="flex flex-wrap gap-2">
                  {!approvalHasAso && <HrDocumentUpload candidateId={id} labels={DOC_LABELS} takenOver={!!hrTakeover} asoOnly />}
                  <Button variant="outline" disabled={rejectM.isPending || reason.trim().length < 3} onClick={() => rejectM.mutate()}>
                    <XCircle className="h-4 w-4" /> Rejeitar
                  </Button>
                  <Button disabled={approveM.isPending || !approvalHasAso} onClick={() => approveM.mutate()}>
                    <CheckCircle2 className="h-4 w-4" /> Aprovar
                  </Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
          {candidate.status === "rejeitado" && candidate.rejection_reason && (
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div><span className="font-medium">Motivo da rejeição:</span> {candidate.rejection_reason}</div>
                <Button size="sm" disabled={reopenM.isPending} onClick={() => reopenM.mutate()}>
                  <RotateCcw className="h-4 w-4" /> Reabrir — mover para em processo
                </Button>
              </CardContent>
            </Card>
          )}
      </div>

      <CorrectionRequestCard
        candidateId={id}
        availableDocuments={Array.from(
          new Map(
            q.data!.documents.map((d) => [d.type as string, { type: d.type as string, label: (d.label ?? DOC_LABELS[d.type] ?? d.type) as string }]),
          ).values(),
        )}
      />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="truncate text-xs text-foreground">{value}</div>
    </div>
  );
}

function FichaForm({
  initial,
  origem,
  editing,
  setEditing,
  onSave,
  disabled,
}: {
  initial: Record<string, string>;
  origem: Record<string, string>;
  editing: Record<string, string>;
  setEditing: (v: Record<string, string>) => void;
  onSave: (data: Record<string, string>) => Promise<void>;
  disabled?: boolean;
}) {
  const merged = { ...initial, ...editing };
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        await onSave(merged);
      }}
      className="flex flex-col"
    >
      <dl className="divide-y border-y">
      {FICHA_FIELDS.map(([k, label]) => (
        <div key={k} className="grid grid-cols-1 items-center gap-0.5 py-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-4">
          <dt className="text-[13px] leading-tight text-muted-foreground">{label}:</dt>
          <dd className="min-w-0">
            {disabled ? (
              <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="break-words text-sm font-medium uppercase">{cpfAware(k, merged[k] ?? "") || "—"}</span>
                {origem[k] && <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{ORIGEM_LABEL[origem[k]] ?? origem[k]}</span>}
              </span>
            ) : (
              <span className="flex items-center gap-2">
                <Input
                  aria-label={label}
                  className="h-8 min-w-0 flex-1"
                  value={cpfAware(k, merged[k] ?? "")}
                  onChange={(e) => setEditing({ ...editing, [k]: k === "cpf" ? maskCpf(e.target.value) : e.target.value })}
                />
                {origem[k] && <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{ORIGEM_LABEL[origem[k]] ?? origem[k]}</span>}
              </span>
            )}
          </dd>
        </div>
      ))}
        <div className="grid grid-cols-1 items-center gap-0.5 py-1 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-4">
          <dt className="text-[13px] leading-tight text-muted-foreground"><label htmlFor="rh-cor-raca">Raça/cor (autodeclaração):</label></dt>
          <dd className="min-w-0">
            {disabled ? (
              <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-sm font-medium uppercase">{RACE_OPTIONS.find((o) => o.value === merged.cor_raca)?.label ?? "—"}</span>
                {origem.cor_raca && <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">{ORIGEM_LABEL[origem.cor_raca] ?? origem.cor_raca}</span>}
              </span>
            ) : (
              <select id="rh-cor-raca" className="h-8 w-full rounded-md border bg-background px-2 text-sm" value={merged.cor_raca ?? ""} onChange={(event) => setEditing({ ...editing, cor_raca: event.target.value })}>
                <option value="">Não preenchido</option>
                {RACE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            )}
          </dd>
        </div>
      </dl>
      {!disabled && (
        <div className="mt-3">
          <Button type="submit">
            <Save className="h-4 w-4" /> Salvar ficha
          </Button>
        </div>
      )}
    </form>
  );
}

function CrossCheckCard({ result }: { result: CrossCheckResult }) {
  const { fields, summary } = result;
  const statusColor = (s: string) =>
    s === "ok" ? "bg-emerald-100 text-emerald-900" : s === "divergente" ? "bg-amber-100 text-amber-900" : "bg-muted text-muted-foreground";
  const statusLabel = (s: string) => (s === "ok" ? "OK" : s === "divergente" ? "Divergente" : "Ausente");
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle className="text-sm">Conferência entre documentos</CardTitle>
        <div className="flex items-center gap-1 text-xs">
          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-emerald-900">OK {summary.ok}</span>
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">Diverg. {summary.divergente}</span>
          <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">Ausente {summary.ausente}</span>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {fields.map((f) => (
          <div key={f.campo} className="rounded-md border p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-medium">{f.label}</div>
              <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${statusColor(f.status)}`}>
                {f.status === "divergente" && <AlertTriangle className="h-3 w-3" />}
                {f.status === "ok" && <CheckCircle2 className="h-3 w-3" />}
                {statusLabel(f.status)}
              </span>
            </div>
            {f.valores.length === 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">Nenhum documento traz esse campo ainda.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-xs">
                {f.valores.map((v) => (
                  <li key={`${f.campo}-${v.origem}`} className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground">
                      {v.origem_label}
                      {typeof v.confianca === "number" && (
                        <span className="ml-1 text-[10px] text-muted-foreground/70">({Math.round(v.confianca * 100)}%)</span>
                      )}
                    </span>
                    <span className="font-mono">{v.valor}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
