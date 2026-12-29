import * as React from "react";
import { CalendarDays } from "lucide-react";
import { acceptedDateEntry, dateEntryError, dateEntryToIso, maskDateEntry } from "@/lib/date-entry";

type Props = React.ComponentProps<"input"> & { isoValue: boolean };

export const DateInput = React.forwardRef<HTMLInputElement, Props>(
  ({ isoValue, value, defaultValue, onChange, onBlur, name, min, max, className, ...props }, ref) => {
    const initial = String(value ?? defaultValue ?? "");
    const [display, setDisplay] = React.useState(() => maskDateEntry(initial));
    const emitted = React.useRef(initial);
    const field = React.useRef<HTMLInputElement | null>(null);
    const picker = React.useRef<HTMLInputElement | null>(null);
    const [touched, setTouched] = React.useState(false);
    const error = dateEntryError(display, min, max);
    const errorId = React.useId();

    React.useEffect(() => {
      if (value !== undefined && String(value) !== emitted.current) {
        emitted.current = String(value);
        setDisplay(maskDateEntry(String(value)));
      }
    }, [value]);
    React.useEffect(() => { field.current?.setCustomValidity(error); }, [error]);

    function change(event: React.ChangeEvent<HTMLInputElement>) {
      const next = maskDateEntry(event.currentTarget.value);
      const output = acceptedDateEntry(next, isoValue, min, max);
      setDisplay(next);
      field.current?.setCustomValidity(dateEntryError(next, min, max));
      if (output === null) return;
      emitted.current = output;
      event.currentTarget.value = output;
      onChange?.(event);
      event.currentTarget.value = next;
    }

    return (
      <span className="block min-w-0">
        <span className="relative block">
          <input {...props} ref={(node) => {
            field.current = node;
            if (typeof ref === "function") ref(node);
            else if (ref) ref.current = node;
          }} type="text" inputMode="numeric" placeholder={props.placeholder ?? "DD/MM/AAAA"}
            value={display} className={`${className ?? ""} pr-10 aria-[invalid=true]:border-destructive`}
            aria-invalid={touched && !!error || props["aria-invalid"]}
            aria-describedby={touched && error ? [props["aria-describedby"], errorId].filter(Boolean).join(" ") : props["aria-describedby"]}
            onInvalid={(event) => { setTouched(true); props.onInvalid?.(event); }}
            onChange={change} onBlur={(event) => {
              setTouched(true);
              const output = acceptedDateEntry(display, isoValue, min, max);
              if (output === null) return;
              const shown = event.currentTarget.value;
              event.currentTarget.value = output;
              onBlur?.(event);
              event.currentTarget.value = shown;
            }} />
          <button type="button" aria-label="Abrir calendário" disabled={props.disabled || props.readOnly}
            className="absolute inset-y-0 right-0 flex w-9 items-center justify-center rounded-r-md text-muted-foreground disabled:opacity-50"
            onClick={() => picker.current?.showPicker()}><CalendarDays className="h-4 w-4" /></button>
          <input ref={picker} type="date" tabIndex={-1} aria-hidden="true"
            className="pointer-events-none absolute bottom-0 right-0 h-px w-px opacity-0"
            value={dateEntryToIso(display) ?? ""} min={min} max={max}
            onChange={change} />
        </span>
        {name && <input type="hidden" name={name} value={acceptedDateEntry(display, isoValue, min, max) ?? ""} disabled={props.disabled} />}
        {touched && error && <span id={errorId} className="mt-1 block text-xs text-destructive">{error}</span>}
      </span>
    );
  },
);
DateInput.displayName = "DateInput";