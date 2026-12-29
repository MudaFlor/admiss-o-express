import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { CalendarDays, ChevronDown, ExternalLink, Search, ShieldCheck, Sparkles, X } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { listNumerologyProfiles } from "@/lib/disc.functions";
import { NumerologyConsultation, personKey, type ConsultationPrefill } from "@/components/NumerologyConsultation";
import { matchesNumerologyEmployeeStatus, NUMEROLOGY_ETHICS_NOTICE, NUMEROLOGY_MEANINGS, type NumerologyEmployeeStatusFilter, type NumerologyNumber } from "@/lib/profile/numerology";

type Item = Awaited<ReturnType<typeof listNumerologyProfiles>>[number];
const NUMBERS = Object.keys(NUMEROLOGY_MEANINGS).map(Number) as NumerologyNumber[];

export function NumerologyProfilePanel() {
  const list = useServerFn(listNumerologyProfiles);
  const q = useQuery({ queryKey: ["numerology-profiles"], queryFn: () => list() });
  const [search, setSearch] = useState("");
  const [tipo, setTipo] = useState("todos");
  const [numero, setNumero] = useState("todos");
  const [situacao, setSituacao] = useState<NumerologyEmployeeStatusFilter>("todos");
  const [openId, setOpenId] = useState<string | null>(null);
  const [prefill, setPrefill] = useState<ConsultationPrefill | null>(null);

  const rows = useMemo(() => (q.data ?? []).filter((row) => {
    const text = `${row.nome} ${row.cargo}`.toLocaleLowerCase("pt-BR");
    if (search && !text.includes(search.trim().toLocaleLowerCase("pt-BR"))) return false;
    if (tipo !== "todos" && row.tipo !== tipo) return false;
    if (numero !== "todos" && row.numerology?.number !== Number(numero)) return false;
    if (!matchesNumerologyEmployeeStatus(row, situacao)) return false;
    return true;
  }), [q.data, search, tipo, numero, situacao]);
  const withProfile = rows.filter((row) => row.numerology);
  const missing = rows.filter((row) => !row.numerology);
  const totalMissing = (q.data ?? []).filter((row) => !row.numerology).length;
  const hasFilters = Boolean(search || tipo !== "todos" || numero !== "todos" || situacao !== "todos");

  return (
    <div className="space-y-5 pt-4">
      <Alert className="border-primary/25 bg-primary/5">
        <ShieldCheck className="h-4 w-4" />
        <AlertTitle>Uso responsável e simbólico</AlertTitle>
        <AlertDescription>{NUMEROLOGY_ETHICS_NOTICE}</AlertDescription>
      </Alert>

      <NumerologyConsultation people={q.data ?? []} prefill={prefill} />

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-display text-xl font-semibold"><Sparkles className="h-5 w-5 text-primary" /> Tendência profissional por numerologia</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Soma dos algarismos da data completa de nascimento, reduzida até restar um único algarismo de 1 a 9. Esta lista é calculada automaticamente, sem IA.</p>
        </div>
        {q.data && <div className="flex gap-2"><Badge variant="outline">{q.data.length - totalMissing} calculados</Badge><Badge variant="secondary">{totalMissing} sem data válida</Badge></div>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar nome ou cargo" className="w-64 pl-8" />
        </div>
        <Select value={tipo} onValueChange={setTipo}>
          <SelectTrigger aria-label="Filtrar por tipo" className="w-40"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="todos">Todos os tipos</SelectItem><SelectItem value="candidato">Candidatos</SelectItem><SelectItem value="colaborador">Colaboradores</SelectItem></SelectContent>
        </Select>
        <Select value={numero} onValueChange={setNumero}>
          <SelectTrigger aria-label="Filtrar por número" className="w-44"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value="todos">Todos os números</SelectItem>{NUMBERS.map((number) => <SelectItem key={number} value={String(number)}>Número {number}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={situacao} onValueChange={(value) => setSituacao(value as NumerologyEmployeeStatusFilter)}>
          <SelectTrigger aria-label="Filtrar por situação do colaborador" className="w-56"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todas as situações</SelectItem>
            <SelectItem value="ativos">Colaboradores ativos</SelectItem>
            <SelectItem value="inativos">Colaboradores inativos</SelectItem>
          </SelectContent>
        </Select>
        {hasFilters && <Button variant="ghost" size="sm" onClick={() => { setSearch(""); setTipo("todos"); setNumero("todos"); setSituacao("todos"); }}><X className="mr-1 h-3 w-3" /> Limpar</Button>}
      </div>

      {q.isLoading ? <p className="text-sm text-muted-foreground">Calculando tendências…</p>
        : q.error ? <p role="alert" className="text-sm text-destructive">{(q.error as Error).message}</p>
        : rows.length === 0 ? <p className="rounded-xl border p-8 text-center text-sm text-muted-foreground">Nenhum cadastro encontrado.</p>
        : <div className="space-y-2">
          {withProfile.map((row) => <NumerologyRow key={`${row.tipo}-${row.id}`} row={row} open={openId === `${row.tipo}-${row.id}`} onToggle={() => setOpenId(openId === `${row.tipo}-${row.id}` ? null : `${row.tipo}-${row.id}`)} onConsult={() => setPrefill({ key: personKey(row), nonce: Date.now() })} />)}
          {missing.length > 0 && numero === "todos" && <section className="space-y-2 pt-4">
            <h3 className="text-sm font-medium">Cadastros sem data de nascimento válida</h3>
            <p className="text-xs text-muted-foreground">Complete ou corrija a data na ficha para calcular a tendência.</p>
            {missing.map((row) => <div key={`${row.tipo}-${row.id}`} className="flex flex-wrap items-center gap-3 rounded-xl border border-dashed p-4">
              <CalendarDays className="h-4 w-4 text-muted-foreground" />
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{row.nome}</p><p className="text-xs text-muted-foreground">{row.tipo === "colaborador" ? "Colaborador" : "Candidato"}{row.cargo && ` · ${row.cargo}`}</p></div>
              <Button size="sm" variant="ghost" onClick={() => setPrefill({ key: personKey(row), nonce: Date.now() })}>Consulta pendente</Button>
              <PersonLink row={row} label="Abrir ficha" />
            </div>)}
          </section>}
        </div>}
    </div>
  );
}

function NumerologyRow({ row, open, onToggle, onConsult }: { row: Item; open: boolean; onToggle: () => void; onConsult: () => void }) {
  const result = row.numerology!;
  return (
    <article className="rounded-xl border bg-card">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full flex-wrap items-center gap-3 p-4 text-left">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 font-display text-lg font-semibold text-primary">{result.number}</span>
        <div className="min-w-0 flex-1"><p className="truncate font-medium">{row.nome}</p><p className="text-xs text-muted-foreground">{row.tipo === "colaborador" ? "Colaborador" : "Candidato"}{row.cargo && ` · ${row.cargo}`} · {result.displayDate}</p></div>
        <Badge variant="outline" className="border-primary/30 bg-primary/5 text-primary">{result.meaning.title}</Badge>
        <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && <div className="space-y-4 border-t p-4">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-medium">Número {result.number} · {result.meaning.title}</p><p className="mt-1 max-w-3xl text-sm text-muted-foreground">{result.meaning.summary}</p></div><div className="flex flex-wrap gap-2"><Button size="sm" onClick={onConsult}><Sparkles className="mr-1 h-3 w-3" /> Consulta aprofundada</Button><PersonLink row={row} label="Abrir ficha" /></div></div>
        <div><p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">Tendências simbólicas</p><div className="flex flex-wrap gap-2">{result.meaning.tendencies.map((tendency) => <Badge key={tendency} variant="secondary">{tendency}</Badge>)}</div></div>
        <div className="grid gap-3 md:grid-cols-2">
          <div className="rounded-lg bg-muted/50 p-3"><p className="text-sm font-medium">Ponto para reflexão</p><p className="mt-1 text-sm text-muted-foreground">{result.meaning.attention}</p></div>
          <div className="rounded-lg bg-muted/50 p-3"><p className="text-sm font-medium">Sugestão de desenvolvimento</p><p className="mt-1 text-sm text-muted-foreground">{result.meaning.development}</p></div>
        </div>
        <p className="break-words rounded-lg border bg-background p-3 font-mono text-xs text-muted-foreground">{result.calculation}</p>
      </div>}
    </article>
  );
}

function PersonLink({ row, label }: { row: Item; label: string }) {
  return <Button asChild size="sm" variant="outline"><Link to={row.tipo === "colaborador" ? "/colaboradores/$id" : "/candidatos/$id"} params={{ id: row.id }}>{label}<ExternalLink className="ml-1 h-3 w-3" /></Link></Button>;
}
