import * as React from "react";

import { cn } from "@/lib/utils";
import { DateInput } from "./date-input";

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, ...props }, ref) => {
    const dateField = type === "date" || /^dd\/mm\/(aaaa|yyyy)$/i.test(props.placeholder ?? "")
      || /^(data (de |do |da )?|validade)/i.test(String(props["aria-label"] ?? ""))
      || /^(data_nascimento|rg_emissao|ctps_emissao)$/.test(props.name ?? props.id ?? "");
    const styles = cn(
      "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-base shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
      className,
    );
    if (dateField) return <DateInput {...props} isoValue={type === "date"} className={styles} ref={ref} />;
    return (
      <input
        type={type}
        className={styles}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
