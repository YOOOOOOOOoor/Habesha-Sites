import { useEffect, useRef, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Compass, EyeOff } from "lucide-react";
import { guidance, type GuidanceTypeKey } from "@/content/guidance";
import { cx } from "@/lib/cx";
import type { WizardGuideStepId } from "./wizardGuide";

const g = guidance.wizardGuide;

/** The step's example line, matched to the website type the customer picked (where the step has one). */
export function wizardGuideExample(step: WizardGuideStepId, type: GuidanceTypeKey): string | undefined {
  const copy = g.steps[step] as { example?: Record<GuidanceTypeKey, string> };
  return copy.example?.[type];
}

/**
 * One step of the wizard's walkthrough, shown right under the field it explains (so it reads in order
 * with the form and never covers what the customer is typing into). It says what to write, why it
 * matters, where it shows on the website and gives an example. Not a dialog: the field stays usable.
 */
export function WizardGuideCard({ step, index, total, type, onBack, onNext, nextLabel, onHide, children }: {
  step: WizardGuideStepId;
  index: number;
  total: number;
  type: GuidanceTypeKey;
  onBack?: () => void;
  /** Omitted on the last step, where the wizard's own Create button is the next move. */
  onNext?: () => void;
  nextLabel?: string;
  onHide: () => void;
  children?: ReactNode;
}) {
  const copy = g.steps[step];
  const example = wizardGuideExample(step, type);
  const ref = useRef<HTMLElement>(null);
  const titleId = `wizard-guide-${step}-title`;

  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    // Bring the highlighted field and its card into view; the card is placed right after the field.
    const target = ref.current?.closest("[data-guide-spot]") ?? ref.current;
    target?.scrollIntoView?.({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [step]);

  return <aside aria-labelledby={titleId} className="wizard-guide-card" data-guide-card={step} ref={ref}>
    <div className="flex items-center justify-between gap-3">
      <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary"><Compass aria-hidden="true" size={14}/>{g.stepOf(index + 1, total)}</p>
      <button className="inline-flex min-h-9 items-center gap-1.5 rounded-md px-2 text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground" onClick={onHide} type="button"><EyeOff aria-hidden="true" size={14}/>{g.hide}</button>
    </div>
    <h2 className="mt-1 text-base font-semibold text-foreground" id={titleId}>{copy.title}</h2>
    <p className="mt-1 text-sm leading-6 text-secondary-foreground">{copy.body}</p>
    {children}
    <dl className="mt-3 grid gap-2 text-sm leading-5 sm:grid-cols-2">
      <div><dt className="font-semibold text-foreground">{g.whyLabel}</dt><dd className="mt-0.5 text-muted-foreground">{copy.why}</dd></div>
      <div><dt className="font-semibold text-foreground">{g.whereLabel}</dt><dd className="mt-0.5 text-muted-foreground">{copy.where}</dd></div>
    </dl>
    {example && <p className="mt-3 rounded-lg bg-card px-3 py-2 text-sm leading-5"><span className="font-semibold text-foreground">{g.exampleLabel}: </span><span className="text-secondary-foreground">{example}</span></p>}
    <div className="mt-4 flex items-center justify-between gap-3">
      {onBack ? <button className="inline-flex min-h-10 items-center gap-1.5 rounded-control border border-border bg-card px-3 text-sm font-semibold text-muted-foreground hover:bg-muted" onClick={onBack} type="button"><ArrowLeft aria-hidden="true" size={15}/>{g.back}</button> : <span/>}
      {onNext && <button className={cx("inline-flex min-h-10 items-center gap-1.5 rounded-control bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-hover")} onClick={onNext} type="button">{nextLabel ?? g.next}<ArrowRight aria-hidden="true" size={15}/></button>}
    </div>
  </aside>;
}

/** The highlighted area: the field (or group) the guide is pointing at, with its card right after it. */
export function GuideSpot({ active, className, children, card }: { active: boolean; className?: string; children: ReactNode; card?: ReactNode }) {
  return <div className={cx("wizard-guide-spot", className)} data-guide-active={active || undefined} data-guide-spot="">
    {children}
    {active && card}
  </div>;
}
