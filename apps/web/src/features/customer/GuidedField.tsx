import { useId, useState, type ReactNode } from "react";
import { CircleHelp } from "lucide-react";
import { guidance, type FieldGuide } from "@/content/guidance";
import { cx } from "@/lib/cx";

/**
 * A wizard field with plain-language help: a short line under the label saying what it is and where it
 * shows, and a "?" that opens more detail with an example. Optional fields also say why they are useful.
 * The help is linked to the input with aria-describedby so screen readers read it with the field.
 */
export function GuidedField({ label, guide, optional = false, className, error, onHelpOpen, children }: {
  label: string;
  guide: FieldGuide;
  optional?: boolean;
  className?: string;
  /** A mistake to fix: shown in red under the field, and the field is marked invalid. */
  error?: string;
  /** Called when the "?" is opened (the wizard asks for a website type first). */
  onHelpOpen?: () => void;
  children: (input: { id: string; "aria-describedby": string; "aria-invalid"?: true }) => ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const helpId = `${id}-help`;
  const moreId = `${id}-more`;
  const errorId = `${id}-error`;
  const describedBy = [error ? errorId : "", helpId, open ? moreId : ""].filter(Boolean).join(" ");
  return <div className={cx("space-y-2 text-sm", className)}>
    <div className="flex items-center justify-between gap-3">
      <label className="font-semibold" htmlFor={id}>{label}{optional && <span className="font-normal text-muted-foreground"> ({guidance.actions.optional})</span>}</label>
      <button aria-controls={moreId} aria-expanded={open} aria-label={guidance.actions.moreAboutField(label)} className="field-help-toggle" onClick={() => { if (!open) onHelpOpen?.(); setOpen((value) => !value); }} type="button"><CircleHelp aria-hidden="true" size={15}/></button>
    </div>
    {children({ id, "aria-describedby": describedBy, ...(error ? { "aria-invalid": true as const } : {}) })}
    {error && <p className="font-medium leading-5 text-danger" id={errorId}>{error}</p>}
    <p className="leading-5 text-muted-foreground" id={helpId}>{guide.help}{optional && guide.why ? ` ${guide.why}` : ""}</p>
    <p className="rounded-xl bg-muted/60 px-3 py-2.5 leading-5 text-secondary-foreground" hidden={!open} id={moreId}>{guide.more}</p>
  </div>;
}
