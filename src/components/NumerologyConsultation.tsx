import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Copy, History, ListChecks, Loader2, Sparkles, Target, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createNumerologyConsultation, listNumerologyConsultations } from "@/lib/numerology.functions";
import { NUMEROLOGY_MEANINGS } from "@/lib/profile/numerology";
import {
  AREAS, DESAFIOS, MAX_DESAFIOS, MIN_BIRTH_DATE, MOMENTOS, SYNTHESIS_ROWS, calculateProfessionalNumerology,
  formatNumerologyReport, saoPauloToday, validateConsultationBirthDate, type NumerologyConsultation as Consultation,
} from "@/lib/profile/numerology-consultation";

export type ConsultationPrefill = { nome: string; birthDate: string; nonce: number };
type Momento = (typeof MOMENTOS)[number];
type Desafio = (typeof DESAFIOS)[number];
const NONE = "nao-informado";

export function NumerologyConsultation({ prefill }: { prefill: ConsultationPrefill | null }) {
  const create = useServerFn(createNumerologyConsultation);
  const list = useServerFn(listNumerologyConsultations);
  const qc = useQueryClient();
  const history = useQuery({ queryKey: ["numerology-consultations"], queryFn: () => list() });
  const sectionRef = useRef<HTMLElement>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  const [birthDate, setBirthDate] = useState("");
  const [nome, setNome] = useState("");
  const [momento, setMomento] = useState<Momento | null>(null);
  const [area, setArea] = useState<string>(NONE);
  const [outraArea, setOutraArea] = useState("");
  const [desafios, setDesafios] = useState<Desafio[]>([]);
  const [dateError, setDateError] = useState<string | null>(null);
  const [current, setCurrent] = useState<Consultation | null>(null);

  useEffect(() => {
    if (!prefill) return;
    setBirthDate(prefill.birthDate);
    setNome(prefill.nome);
    setDateError(null);
    sectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [prefill]);

  const generate = useMutation({
    mutationFn: (input: Parameters<typeof create>[0]) => create(input),
    onSuccess: (result) => {
      setCurrent(result);
      void qc.invalidateQueries({ queryKey: ["numerology-consultations"] });
      if (!result.id) toast.warning("Análise gerada, mas não foi possível guardá-la no histórico.");
      requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    },
    onError: (error) => toast.error(error instanceof Error ? error.message : "Não foi possível gerar a análise."),
  });

  const preview = calculateProfessionalNumerology(birthDate);
  const areaValue = area === NONE ? "" : area === "Outra" ? outraArea.trim() || "Outra" : area;

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const check = validateConsultationBirthDate(birthDate, saoPauloToday());
    if (!check.ok) { setDateError(check.message); return; }
    setDateError(null);
    generate.mutate({
      data: {
        birth_date: check.iso,
        desafios,
        ...(nome.trim() ? { person_name: nome.trim() } : {}),
        ...(momento ? { momento } : {}),
        ...(areaValue ? { area: areaValue } : {}),
      },
    });
  }

  function toggleDesafio(item: Desafio) {
    setDesafios((selected) => selected.includes(item) ? selected.filter((value) => value !== item)
      : selected.length >= MAX_DESAFIOS ? selected : [...selected, item]);
  }

  return (
    <section ref={sectionRef} aria-labelledby="consulta-numerologica" className="scroll-mt-4 space-y-4 rounded-xl border bg-card p-4 sm:p-5">
      <div>
        <h2 id="consulta-numerologica" className="flex items-center gap-2 font-display text-xl font-semibold"><Target className="h-5 w-5 text-primary" /> Consulta aprofundada</h2>
        <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Informe a data de nascimento e, se quiser, o contexto profissional. O cálculo é feito pelo sistema; a IA recebe apenas os números e o contexto, nunca o nome ou a data.</p>
      </div>

      <form onSubmit={submit} className="space-y-4" noValidate>
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="consulta-data">Data de nascimento <span className="text-destructive">*</span></Label>
            <Input id="consulta-data" type="date" required min={MIN_BIRTH_DATE} max={saoPauloToday()} value={birthDate}
              onChange={(event) => { setBirthDate(event.target.value); setDateError(null); }}
              aria-invalid={Boolean(dateError)} aria-describedby={dateError ? "consulta-data-erro" : undefined} />
            {dateError ? <p id="consulta-data-erro" role="alert" className="text-sm text-destructive">{dateError}</p>
              : preview && <p className="text-xs text-muted-foreground">Número do Dia {preview.dayNumber} · Caminho de Vida {preview.lifePath}{preview.masterNumber ? ` (mestre ${preview.masterNumber})` : ""}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="consulta-nome">Nome <span className="font-normal text-muted-foreground">(opcional)</span></Label>
            <Input id="consulta-nome" value={nome} maxLength={120} onChange={(event) => setNome(event.target.value)} placeholder="Para identificar a consulta no histórico" />
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Momento profissional atual <span className="font-normal text-muted-foreground">(opcional)</span></legend>
          <div className="flex flex-wrap gap-2">
            {MOMENTOS.map((item) => <Chip key={item} selected={momento === item} onClick={() => setMomento(momento === item ? null : item)}>{item}</Chip>)}
          </div>
        </fieldset>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="consulta-area">Área de atuação <span className="font-normal text-muted-foreground">(opcional)</span></Label>
            <Select value={area} onValueChange={setArea}>
              <SelectTrigger id="consulta-area"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>Não informar</SelectItem>
                {AREAS.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {area === "Outra" && <div className="space-y-1.5">
            <Label htmlFor="consulta-outra-area">Qual área?</Label>
            <Input id="consulta-outra-area" value={outraArea} maxLength={60} onChange={(event) => setOutraArea(event.target.value)} placeholder="Ex.: Jardinagem, Logística" />
          </div>}
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Principal desafio hoje <span className="font-normal text-muted-foreground">(opcional, até {MAX_DESAFIOS})</span></legend>
          <div className="flex flex-wrap gap-2">
            {DESAFIOS.map((item) => <Chip key={item} selected={desafios.includes(item)} disabled={!desafios.includes(item) && desafios.length >= MAX_DESAFIOS} onClick={() => toggleDesafio(item)}>{item}</Chip>)}
          </div>
        </fieldset>

        <Button type="submit" disabled={generate.isPending}>
          {generate.isPending ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Gerando análise…</> : <><Sparkles className="mr-2 h-4 w-4" /> Gerar análise</>}
        </Button>
        {generate.isPending && <p className="text-xs text-muted-foreground" role="status">Isso pode levar até um minuto.</p>}
      </form>

      {current && <div ref={resultRef} className="scroll-mt-4"><ConsultationResult consultation={current} /></div>}

      {(history.data?.length ?? 0) > 0 && <div className="space-y-2 border-t pt-4">
        <h3 className="flex items-center gap-2 text-sm font-medium"><History className="h-4 w-4 text-muted-foreground" /> Últimas consultas</h3>
        <ul className="grid gap-2 md:grid-cols-2">
          {history.data?.map((item) => <li key={item.id ?? item.created_at}>
            <button type="button" onClick={() => { setCurrent(item); requestAnimationFrame(() => resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })); }}
              className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border p-3 text-left hover:bg-muted/50">
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{item.person_name || `Nascimento ${item.numbers.displayDate}`}</span>
                <span className="block truncate text-xs text-muted-foreground">{new Date(item.created_at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}{item.momento ? ` · ${item.momento}` : ""}</span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">Dia {item.numbers.dayNumber} · Vida {item.numbers.lifePath}</span>
            </button>
          </li>)}
        </ul>
      </div>}
    </section>
  );
}

function Chip({ selected, disabled, onClick, children }: { selected: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-pressed={selected} disabled={disabled} onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${selected ? "border-primary bg-primary text-primary-foreground" : "bg-background hover:bg-muted"}`}>
      {children}
    </button>
  );
}

function ConsultationResult({ consultation }: { consultation: Consultation }) {
  const { numbers, report } = consultation;
  async function copy() {
    try {
      await navigator.clipboard.writeText(formatNumerologyReport(consultation));
      toast.success("Relatório copiado.");
    } catch {
      toast.error("Não foi possível copiar. Tente novamente.");
    }
  }
  return (
    <div className="space-y-4 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-lg font-semibold">Resultado{consultation.person_name ? ` — ${consultation.person_name}` : ""}</h3>
          <p className="text-xs text-muted-foreground">Nascimento {numbers.displayDate}{[consultation.momento, consultation.area, ...consultation.desafios].filter(Boolean).map((item) => ` · ${item}`).join("")}</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={copy}><Copy className="mr-2 h-4 w-4" /> Copiar Relatório</Button>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <NumberCard label="Número do Dia" hint="Energia de Ação" number={numbers.dayNumber} calculation={numbers.dayCalculation} />
        <NumberCard label="Caminho de Vida" hint="Direção Profissional" number={numbers.lifePath} calculation={numbers.lifeCalculation} master={numbers.masterNumber} />
      </div>

      <p className="rounded-lg bg-muted/50 p-4 text-sm leading-relaxed">{report.resumo_perfil}</p>

      <div className="grid gap-3 md:grid-cols-2">
        <div className="rounded-lg border p-4">
          <h4 className="flex items-center gap-2 text-sm font-semibold"><ThumbsUp className="h-4 w-4 text-primary" /> Pontos fortes</h4>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">{report.pontos_fortes.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4">
          <h4 className="flex items-center gap-2 text-sm font-semibold"><AlertTriangle className="h-4 w-4 text-destructive" /> Alerta de tendências negativas</h4>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-muted-foreground">{report.tendencias_negativas.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      </div>

      <div className="rounded-lg border border-primary/25 bg-primary/5 p-4">
        <h4 className="flex items-center gap-2 text-sm font-semibold"><ListChecks className="h-4 w-4 text-primary" /> Plano de equilíbrio</h4>
        <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">{report.plano_equilibrio.map((item) => <li key={item}>{item}</li>)}</ol>
      </div>

      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full min-w-[640px] text-left text-sm">
          <caption className="border-b p-3 text-left text-sm font-semibold">Tabela síntese</caption>
          <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr><th scope="col" className="p-3 font-medium">Aspecto</th><th scope="col" className="p-3 font-medium">Número do Dia ({numbers.dayNumber})</th><th scope="col" className="p-3 font-medium">Caminho de Vida ({numbers.lifePath})</th><th scope="col" className="p-3 font-medium">Síntese prática</th></tr>
          </thead>
          <tbody>
            {SYNTHESIS_ROWS.map(({ key, label }) => <tr key={key} className="border-t align-top">
              <th scope="row" className="p-3 font-medium">{label}</th>
              <td className="p-3 text-muted-foreground">{report.tabela_sintese[key].numero_dia}</td>
              <td className="p-3 text-muted-foreground">{report.tabela_sintese[key].caminho_vida}</td>
              <td className="p-3">{report.tabela_sintese[key].sintese_pratica}</td>
            </tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function NumberCard({ label, hint, number, calculation, master }: { label: string; hint: string; number: keyof typeof NUMEROLOGY_MEANINGS; calculation: string; master?: number | null }) {
  return (
    <div className="rounded-lg border p-4">
      <div className="flex items-center gap-3">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-primary/10 font-display text-2xl font-semibold text-primary">{number}</span>
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{label} · {hint}</p>
          <p className="font-medium">{NUMEROLOGY_MEANINGS[number].title}</p>
          {master ? <Badge variant="outline" className="mt-1 border-primary/30 bg-primary/5 text-primary">Passou pelo número mestre {master}</Badge> : null}
        </div>
      </div>
      <p className="mt-3 break-words font-mono text-xs text-muted-foreground">{calculation}</p>
    </div>
  );
}
