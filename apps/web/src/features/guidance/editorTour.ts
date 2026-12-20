import { useCallback, useEffect, useState } from "react";
import type { CustomerGuideProgress } from "@habesha/contracts";
import { guidance } from "@/content/guidance";
import { fetchCustomerGuideProgress, saveCustomerGuideProgress } from "@/features/customer/customerApi";

export type TourOutcome = "completed" | "skipped";
/** `target` and `mobileTarget` accept "a || b" alternatives; the first visible one is highlighted. */
export type TourStep = { id: string; title: string; body: string; target: string; mobileTarget?: string; prepare?: () => void };
export type TourState = { open: boolean; seen: boolean };

/** Before the server answers nothing opens; a customer who never finished or skipped the tour gets it once. */
export function initialTourState(progress: Pick<CustomerGuideProgress, "outcome"> | undefined, autoStart: boolean): TourState {
  if (!progress) return { open: false, seen: true };
  const seen = progress.outcome !== null;
  return { open: autoStart && !seen, seen };
}

/** Closing records the outcome on the server (only for customers, never for administrators). */
export function closeTour(_state: TourState, outcome: TourOutcome, persist: boolean): { state: TourState; save?: TourOutcome } {
  return { state: { open: false, seen: true }, ...(persist ? { save: outcome } : {}) };
}

/** The help button reopens the tour from the first step at any time. */
export function restartTour(state: TourState): TourState { return { ...state, open: true }; }

/**
 * The editor's first-run tour: asks the server whether this customer has seen it, opens it automatically
 * when they have not, and stores "completed" or "skipped" when it closes so it never repeats on another
 * device. `autoStart` is false for administrators, who only open it from the help button.
 */
export function useEditorTour(autoStart: boolean) {
  const [state, setState] = useState<TourState>({ open: false, seen: true });
  useEffect(() => {
    if (!autoStart) return;
    const controller = new AbortController();
    let timer = 0;
    void fetchCustomerGuideProgress("editor_tour", controller.signal).then((progress) => {
      const next = initialTourState(progress, true);
      // Let the editor finish laying out before the spotlight measures it.
      timer = window.setTimeout(() => setState(next), next.open ? 500 : 0);
    }).catch(() => undefined);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [autoStart]);
  const close = useCallback((outcome: TourOutcome) => {
    setState((current) => {
      const result = closeTour(current, outcome, autoStart);
      if (result.save) void saveCustomerGuideProgress("editor_tour", result.save).catch(() => undefined);
      return result.state;
    });
  }, [autoStart]);
  const start = useCallback(() => setState(restartTour), []);
  return { open: state.open, seen: state.seen, start, close };
}

const s = guidance.tour.steps;

/** The tour for the template and catalog studios (shared `ts-` shell). */
export function studioTourSteps(options: { showEditor: () => void; showSection: (view: string) => void; firstView: string }): TourStep[] {
  const inEditor = (view?: string) => () => { options.showEditor(); if (view) options.showSection(view); };
  return [
    { id: "sections", ...s.sections, target: ".ts-tabs", prepare: inEditor() },
    { id: "text", ...s.text, target: ".ts-panel-body .ts-field || .ts-panel-body", prepare: inEditor(options.firstView) },
    { id: "photos", ...s.photos, target: ".ts-photo || .ts-panel-body", prepare: inEditor(options.firstView) },
    { id: "preview", ...s.preview, target: ".ts-preview-tools", mobileTarget: ".ts-viewswitch" },
    { id: "save", ...s.save, target: ".ts-save" },
    { id: "publish", ...s.publish, target: ".ts-btn--publish || .ts-save" },
    { id: "help", ...s.help, target: ".ts-btn--tour" },
  ];
}

/** The tour for the general editor workspace, whose landmarks carry `data-tour` attributes. */
export function workspaceTourSteps(options: { showEditor: () => void }): TourStep[] {
  return [
    { id: "sections", ...s.sections, target: "[data-tour=sections]", prepare: options.showEditor },
    { id: "text", ...s.text, target: "[data-tour=editor]", prepare: options.showEditor },
    { id: "photos", ...s.photos, target: "[data-tour=images] || [data-tour=sections]", prepare: options.showEditor },
    { id: "preview", ...s.preview, target: "[data-tour=preview-devices]", mobileTarget: "[data-tour=view-switch]" },
    { id: "save", ...s.save, target: "[data-tour=save]" },
    { id: "publish", ...s.publish, target: "[data-tour=publish] || [data-tour=save]" },
    { id: "help", ...s.help, target: "[data-tour=help]" },
  ];
}
