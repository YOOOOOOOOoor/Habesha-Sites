import { useEffect, useState } from "react";
import { Toaster, toast, type ExternalToast } from "sonner";
import { feedback } from "@/content/feedback";
import { ApiError } from "@/lib/apiClient";

/**
 * The app's one toast system (success, info, warning, error), on top of Sonner. Screens call `notify.*`;
 * `<AppToaster />` is mounted once. Errors are red, stay longer, and real connection or server problems
 * carry a "Try again" action when the screen can repeat what failed.
 */
type Options = { description?: string; retry?: () => void; id?: string | number; duration?: number };

export type FailureKind = "network" | "session" | "permission" | "server" | "tooLarge" | "rateLimited" | "notFound" | "validation" | "unknown";

/** What went wrong, from an error thrown by the API client (or anything else). */
export function failureKind(cause: unknown): FailureKind {
  if (cause instanceof ApiError) {
    if (cause.status === undefined || cause.code === "NETWORK_ERROR") return "network";
    if (cause.status === 401) return "session";
    if (cause.status === 403) return "permission";
    if (cause.status === 404) return "notFound";
    if (cause.status === 413) return "tooLarge";
    if (cause.status === 429) return "rateLimited";
    if (cause.status >= 500) return "server";
    return "validation";
  }
  if (cause instanceof TypeError && /fetch|network/iu.test(cause.message)) return "network";
  return "unknown";
}

/**
 * The message a person should read for a failure: real connection, session, permission and server problems
 * get their own plain words; a rejected request keeps the server's explanation; anything else the screen's fallback.
 */
export function failureMessage(cause: unknown, fallback: string = feedback.errors.generic): string {
  const kind = failureKind(cause);
  switch (kind) {
    case "network": return feedback.errors.network;
    case "session": return feedback.errors.session;
    case "permission": return cause instanceof ApiError && cause.message && cause.code !== "HTTP_ERROR" ? cause.message : feedback.errors.permission;
    case "server": return feedback.errors.server;
    case "tooLarge": return feedback.errors.tooLarge;
    case "rateLimited": return feedback.errors.rateLimited;
    case "notFound": return cause instanceof ApiError && cause.code !== "HTTP_ERROR" && cause.message ? cause.message : feedback.errors.notFound;
    case "validation": return cause instanceof ApiError && cause.code !== "HTTP_ERROR" && cause.message ? cause.message : fallback;
    default: return fallback;
  }
}

/** Only failures that can succeed by repeating the same action offer "Try again". */
export const retryable = (cause: unknown) => ["network", "server", "rateLimited"].includes(failureKind(cause));

// ---------- placement: above the phone's bottom tab bar or Save dock, and clear of a guide bubble ----------

const TOAST_GAP = 12;
type Position = "top-right" | "bottom-right" | "top-center" | "bottom-center";

/** The top of the lowest fixed bar along the bottom edge (tab bar, Save dock), as a distance from the bottom. */
export function bottomBarHeight(): number {
  if (typeof document === "undefined") return 0;
  let top = window.innerHeight;
  for (const x of [16, window.innerWidth / 2, window.innerWidth - 16]) {
    for (const element of document.elementsFromPoint(x, window.innerHeight - 2)) {
      if (element.closest("[data-sonner-toaster], .gt-tour, .ts-tour")) continue;
      let node: Element | null = element;
      while (node && node !== document.body) {
        // Fixed bars (tab bar) and sticky ones pinned to the bottom edge (the wizard's Continue, the Save dock).
        const position = getComputedStyle(node).position;
        const box = node.getBoundingClientRect();
        if (position === "fixed" || (position === "sticky" && box.bottom >= window.innerHeight - 4 && box.height < window.innerHeight / 3)) { top = Math.min(top, box.top); break; }
        node = node.parentElement;
      }
    }
  }
  return Math.max(0, window.innerHeight - top);
}

/** Where a new toast goes: bottom on phones, top-right on wide screens, and away from an open guide bubble. */
export function toastPosition(): Position {
  if (typeof window === "undefined") return "top-right";
  const phone = window.innerWidth < 768;
  const bubble = document.querySelector(".gt-tour-card, .ts-tour-card")?.getBoundingClientRect();
  if (phone) {
    // The bubble docks at the top or the bottom on a phone: the toast takes the other edge.
    return bubble && bubble.top + bubble.height / 2 > window.innerHeight / 2 ? "top-center" : "bottom-center";
  }
  const corner = { top: 0, bottom: 120, left: window.innerWidth - 420, right: window.innerWidth };
  const overlapsTop = bubble && bubble.top < corner.bottom && bubble.left + bubble.width > corner.left;
  return overlapsTop ? "bottom-right" : "top-right";
}

function place(): ExternalToast {
  if (typeof document !== "undefined") document.documentElement.style.setProperty("--toast-bottom", `${bottomBarHeight() + TOAST_GAP}px`);
  return { position: toastPosition() };
}

const show = (tone: "success" | "info" | "warning" | "error", message: string, options: Options = {}) => {
  const { retry, ...rest } = options;
  return toast[tone](message, {
    ...place(),
    ...rest,
    duration: options.duration ?? (tone === "error" ? 9000 : tone === "warning" ? 7000 : 4500),
    ...(retry ? { action: { label: feedback.actions.retry, onClick: retry } } : {}),
  });
};

export const notify = {
  success: (message: string, options?: Options) => show("success", message, options),
  info: (message: string, options?: Options) => show("info", message, options),
  warning: (message: string, options?: Options) => show("warning", message, options),
  error: (message: string, options?: Options) => show("error", message, options),
  /**
   * A red toast for a failed action. `fallback` is the screen's own sentence ("The draft could not be saved.");
   * connection, session, permission and server problems get their own words, and "Try again" is offered only
   * when repeating the action can help.
   */
  failure: (cause: unknown, fallback?: string, options: Options = {}) =>
    show("error", failureMessage(cause, fallback), { ...options, retry: options.retry && retryable(cause) ? options.retry : undefined }),
  dismiss: (id?: string | number) => toast.dismiss(id),
};

/**
 * Marks a form's mistakes: a red toast says how many fields need attention, and focus moves to the first
 * invalid field (each field shows its own red message). Returns true when there was something to fix.
 */
export function reportFormErrors(fields: Array<{ element: HTMLElement | null | undefined; invalid: boolean }>, message?: string): boolean {
  const invalid = fields.filter((field) => field.invalid);
  if (invalid.length === 0) return false;
  notify.error(message ?? feedback.form.fixFields(invalid.length), { id: "form-errors" });
  const first = invalid.find((field) => field.element)?.element;
  first?.focus({ preventScroll: false });
  first?.scrollIntoView?.({ block: "center", behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  return true;
}

/** The one toaster: polite announcements, a close button on every toast, and Escape dismisses the newest one. */
export function AppToaster() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const update = () => setPhone(window.innerWidth < 768);
    update();
    window.addEventListener("resize", update);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && document.activeElement?.closest("[data-sonner-toaster]")) { event.stopPropagation(); toast.dismiss(); }
    };
    document.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("resize", update); document.removeEventListener("keydown", onKey, true); };
  }, []);
  return <Toaster
    className="app-toaster"
    closeButton
    containerAriaLabel={feedback.toaster.label}
    gap={8}
    mobileOffset={{ bottom: "var(--toast-bottom, 16px)", left: 12, right: 12, top: 12 }}
    offset={{ bottom: "var(--toast-bottom, 24px)", right: 24, top: 24 }}
    position={phone ? "bottom-center" : "top-right"}
    richColors
    toastOptions={{ closeButtonAriaLabel: feedback.toaster.close, classNames: { toast: "app-toast" } }}
    visibleToasts={3}
  />;
}
