import { useCallback, useEffect, useRef, useState } from "react";
import type { CustomerGuideProgress } from "@habesha/contracts";
import { fetchCustomerGuideProgress, saveCustomerGuideProgress } from "@/features/customer/customerApi";

/**
 * The creation wizard's walkthrough, in the order the customer meets the fields. The website address
 * comes before the design because the wizard's pages do: the design is picked on the last page, beside
 * the Create button, so a choice that is not saved until creation can never be lost to a reload.
 */
export const WIZARD_GUIDE_STEPS = ["business-name", "website-type", "description", "contact", "address", "design", "confirm", "create"] as const;
export type WizardGuideStepId = (typeof WIZARD_GUIDE_STEPS)[number];

/** The wizard page (2 = business, 3 = address, 4 = design and review) each step lives on. */
export const WIZARD_GUIDE_PAGE: Record<WizardGuideStepId, 2 | 3 | 4> = {
  "business-name": 2, "website-type": 2, description: 2, contact: 2, address: 3, design: 4, confirm: 4, create: 4,
};

/** The design suggested for each website type, when it is one the customer can pick. */
export const RECOMMENDED_DESIGN = { "cafe-bakery": "cafe-urban", restaurant: "restaurant-heritage", personal: "personal-portfolio", "e-commerce": "ecommerce-brutalist" } as const;

/** The steps that apply: no type step when the account's type is already set, no confirmation step when none is asked. */
export function wizardGuideSteps(options: { typeChoosable: boolean; needsConfirmation: boolean }): WizardGuideStepId[] {
  return WIZARD_GUIDE_STEPS.filter((step) => (step !== "website-type" || options.typeChoosable) && (step !== "confirm" || options.needsConfirmation));
}

const isStep = (value: unknown, steps: readonly WizardGuideStepId[]): value is WizardGuideStepId => typeof value === "string" && (steps as readonly string[]).includes(value);

/** The step to show on a page: the given one if it is on that page, else the page's first (going forward) or last (going back) step. */
export function stepForPage(steps: readonly WizardGuideStepId[], current: WizardGuideStepId | undefined, page: number, direction: "forward" | "back" = "forward"): WizardGuideStepId | undefined {
  if (current && steps.includes(current) && WIZARD_GUIDE_PAGE[current] === page) return current;
  const onPage = steps.filter((step) => WIZARD_GUIDE_PAGE[step] === page);
  return direction === "back" ? onPage.at(-1) : onPage[0];
}

export type WizardGuideState = { open: boolean; step: WizardGuideStepId | undefined };

/**
 * Where the walkthrough starts. Only a customer creating their first website gets it; it opens by itself
 * unless they finished, skipped or hid it, and resumes at the saved step when that step is on this page.
 */
export function initialWizardGuide(progress: Pick<CustomerGuideProgress, "outcome" | "step"> | undefined, options: { eligible: boolean; page: number; steps: readonly WizardGuideStepId[] }): WizardGuideState {
  if (!options.eligible || !progress) return { open: false, step: undefined };
  const saved = isStep(progress.step, options.steps) ? progress.step : undefined;
  const step = stepForPage(options.steps, saved, options.page);
  // On the welcome page there is no step yet; the guide stays open and takes the first step when setup begins.
  return { open: progress.outcome === null, step };
}

/** The next step, and whether reaching it means moving to the next wizard page. */
export function nextWizardGuideStep(steps: readonly WizardGuideStepId[], current: WizardGuideStepId): { step?: WizardGuideStepId; changesPage: boolean } {
  const next = steps[steps.indexOf(current) + 1];
  return { step: next, changesPage: next !== undefined && WIZARD_GUIDE_PAGE[next] !== WIZARD_GUIDE_PAGE[current] };
}

export function previousWizardGuideStep(steps: readonly WizardGuideStepId[], current: WizardGuideStepId): { step?: WizardGuideStepId; changesPage: boolean } {
  const previous = steps[steps.indexOf(current) - 1];
  return { step: previous, changesPage: previous !== undefined && WIZARD_GUIDE_PAGE[previous] !== WIZARD_GUIDE_PAGE[current] };
}

/**
 * Completing the highlighted field (or one after it) moves the guide on, but only within the page: the step after the
 * last one on a page is reached by the wizard's own Continue. A completion for any other step is ignored.
 */
export function completeWizardGuideStep(state: WizardGuideState, steps: readonly WizardGuideStepId[], completed: WizardGuideStepId): WizardGuideState {
  if (!state.open || !state.step) return state;
  // A field further down the same page counts too (the customer got ahead of the guide); an earlier one doesn't.
  if (WIZARD_GUIDE_PAGE[completed] !== WIZARD_GUIDE_PAGE[state.step] || steps.indexOf(completed) < steps.indexOf(state.step)) return state;
  const next = nextWizardGuideStep(steps, completed);
  const step = next.step && !next.changesPage ? next.step : completed;
  return step === state.step ? state : { ...state, step };
}

/**
 * Loads the customer's walkthrough state, keeps it on the step for the page they are on, and saves every
 * change (the step, or that it was hidden or finished) so a reload or another device picks up where they were.
 */
export function useWizardGuide(options: { eligible: boolean; page: number; steps: WizardGuideStepId[] }) {
  const { eligible, page, steps } = options;
  const [state, setState] = useState<WizardGuideState>({ open: false, step: undefined });
  const [loaded, setLoaded] = useState(false);
  const lastPage = useRef(page);
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  const stepsKey = steps.join(",");

  const save = useCallback((outcome: CustomerGuideProgress["outcome"], step: WizardGuideStepId | undefined) => {
    saving.current = saving.current.catch(() => undefined).then(() => saveCustomerGuideProgress("wizard_guide", outcome, step ?? null)).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!eligible) { setLoaded(true); return; }
    const controller = new AbortController();
    void fetchCustomerGuideProgress("wizard_guide", controller.signal)
      .then((progress) => { setState(initialWizardGuide(progress, { eligible, page: lastPage.current, steps })); setLoaded(true); })
      .catch(() => { if (!controller.signal.aborted) setLoaded(true); });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligible]);

  // Follow the wizard's pages: Continue lands on the next page's first step, Back on the previous page's last.
  useEffect(() => {
    const direction = page < lastPage.current ? "back" : "forward";
    lastPage.current = page;
    setState((current) => {
      const step = stepForPage(steps, current.step, page, direction);
      if (step === current.step) return current;
      if (current.open) save(null, step);
      return { ...current, step };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, stepsKey]);

  const goTo = useCallback((step: WizardGuideStepId | undefined) => {
    setState((current) => {
      if (!step || step === current.step) return current;
      save(null, step);
      return { ...current, step };
    });
  }, [save]);

  const complete = useCallback((completed: WizardGuideStepId) => {
    setState((current) => {
      const next = completeWizardGuideStep(current, steps, completed);
      if (next !== current) save(null, next.step);
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [save, stepsKey]);

  const hide = useCallback(() => setState((current) => { save("hidden", current.step); return { ...current, open: false }; }), [save]);
  const show = useCallback(() => setState((current) => {
    const step = stepForPage(steps, current.step, lastPage.current);
    save(null, step);
    return { open: true, step };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [save, stepsKey]);
  const finish = useCallback(() => { setState((current) => ({ ...current, open: false })); save("completed", undefined); }, [save]);

  return { ...state, loaded, available: eligible && loaded && page >= 2, goTo, complete, hide, show, finish };
}
