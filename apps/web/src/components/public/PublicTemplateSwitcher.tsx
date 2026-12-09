import { useId, type SelectHTMLAttributes } from "react";

export interface PublicTemplateOption {
  id: string;
  label: string;
}

export interface PublicTemplateSwitcherProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "value" | "onChange"> {
  options: readonly PublicTemplateOption[];
  value: string;
  onValueChange: (templateId: string) => void;
  label?: string;
}

export function PublicTemplateSwitcher({
  options,
  value,
  onValueChange,
  label = "Template",
  className = "",
  disabled = false,
  id: suppliedId,
  ...props
}: PublicTemplateSwitcherProps) {
  const generatedId = useId();
  const id = suppliedId ?? generatedId;
  return (
    <label className="grid min-w-0 gap-2" htmlFor={id}>
      <span className="text-xs font-semibold text-[var(--public-muted-text)]">{label}</span>
      <select
        {...props}
        className={`min-h-10 max-w-full rounded-xl border border-[var(--public-border)] bg-[var(--public-surface)] px-3 text-sm text-[var(--public-text)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--public-focus-ring)] disabled:cursor-not-allowed disabled:opacity-60 ${className}`}
        disabled={options.length === 0 || disabled}
        id={id}
        onChange={(event) => onValueChange(event.currentTarget.value)}
        value={value}
      >
        {options.length === 0 && <option value="">No templates available</option>}
        {options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
    </label>
  );
}
