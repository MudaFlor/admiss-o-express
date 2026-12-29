/** Accept Brazilian dates and ISO dates copied from other applications. */
export function maskDateEntry(input: string): string {
  const text = input.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/.exec(text);
  if (iso) return `${iso[3]}/${iso[2]}/${iso[1]}`;
  const separated = /^(\d{1,2})\s*[/.-]\s*(\d{1,2})\s*[/.-]\s*(\d{4})(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/.exec(text);
  if (separated) return `${separated[1]!.padStart(2, "0")}/${separated[2]!.padStart(2, "0")}/${separated[3]}`;
  const digits = text.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

export function dateEntryToIso(input: string): string | null {
  const display = maskDateEntry(input);
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(display)) return null;
  const [day, month, year] = display.split("/");
  if (year === "0000") return null;
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

export function dateEntryError(display: string, min?: string | number, max?: string | number): string {
  if (!display) return "";
  const iso = dateEntryToIso(display);
  if (!iso) return "Informe uma data válida no formato DD/MM/AAAA.";
  if (typeof min === "string" && iso < min) return `Informe uma data a partir de ${maskDateEntry(min)}.`;
  if (typeof max === "string" && iso > max) return `Informe uma data até ${maskDateEntry(max)}.`;
  return "";
}

/** Partial/invalid text stays in the control, never in a saved value or filter. */
export function acceptedDateEntry(input: string, isoValue: boolean, min?: string | number, max?: string | number): string | null {
  const display = maskDateEntry(input);
  if (dateEntryError(display, min, max)) return null;
  return isoValue ? dateEntryToIso(display) ?? "" : display;
}