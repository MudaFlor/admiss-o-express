export function normalizeCpf(input: string): string {
  return input.replace(/\D/g, "");
}

export function formatCpf(cpf: string): string {
  const c = normalizeCpf(cpf);
  if (c.length !== 11) return cpf;
  return `${c.slice(0, 3)}.${c.slice(3, 6)}.${c.slice(6, 9)}-${c.slice(9)}`;
}

export function isValidCpf(input: string): boolean {
  const cpf = normalizeCpf(input);
  if (cpf.length !== 11) return false;
  if (/^(\d)\1+$/.test(cpf)) return false;
  const calc = (base: string, factor: number) => {
    let total = 0;
    for (let i = 0; i < base.length; i++) total += parseInt(base[i], 10) * (factor - i);
    const rest = (total * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  const d1 = calc(cpf.slice(0, 9), 10);
  const d2 = calc(cpf.slice(0, 10), 11);
  return d1 === parseInt(cpf[9], 10) && d2 === parseInt(cpf[10], 10);
}

export function formatPhone(input: string): string {
  const p = input.replace(/\D/g, "");
  if (p.length === 11) return `(${p.slice(0, 2)}) ${p.slice(2, 7)}-${p.slice(7)}`;
  if (p.length === 10) return `(${p.slice(0, 2)}) ${p.slice(2, 6)}-${p.slice(6)}`;
  return input;
}
// Máscara progressiva para digitação: 000.000.000-00
export function maskCpf(input: string): string {
  const d = normalizeCpf(input ?? "").slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

/** Formata o valor quando o nome do campo indica CPF. */
export function cpfAware(key: string, value: string): string {
  if (!value) return value;
  if (/(^|_)cpf$/i.test(key)) return formatCpf(value);
  if (/(^|_)(pis|nit|pis_pasep|pis_nit)$/i.test(key)) return formatPis(value);
  return value;
}

const PIS_KEY = /(^|_)(pis|nit|pis_pasep|pis_nit)$/i;

/** PIS/PASEP/NIT completo: 000.00000.00-0 (11 dígitos). */
export function formatPis(pis: string): string {
  const d = normalizeCpf(pis);
  if (d.length !== 11) return pis;
  return `${d.slice(0, 3)}.${d.slice(3, 8)}.${d.slice(8, 10)}-${d.slice(10)}`;
}

/** Máscara progressiva de digitação para PIS: 000.00000.00-0 */
export function maskPis(input: string): string {
  const d = normalizeCpf(input ?? "").slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 8) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 10) return `${d.slice(0, 3)}.${d.slice(3, 8)}.${d.slice(8)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 8)}.${d.slice(8, 10)}-${d.slice(10)}`;
}

/** Máscara de digitação conforme o campo (CPF ou PIS); demais campos inalterados. */
export function maskDocField(key: string, value: string): string {
  if (key === "cpf") return maskCpf(value);
  if (PIS_KEY.test(key)) return maskPis(value);
  return value;
}
