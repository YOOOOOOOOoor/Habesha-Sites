import { FREE_DRAFT_MEDIA_ERROR_CODES, FREE_DRAFT_MEDIA_LIMITS, type FreeDraftMediaErrorCode } from "@habesha/contracts";
import { guidance } from "@/content/guidance";

const MiB = 1024 * 1024;
const copy = guidance.freePlan;

/** The friendly message for an upload a free draft's image limits refused, or null for any other error. */
export function freeDraftLimitMessage(cause: unknown): string | null {
  const code = typeof cause === "object" && cause !== null && "code" in cause ? (cause as { code?: unknown }).code : undefined;
  if (!FREE_DRAFT_MEDIA_ERROR_CODES.includes(code as FreeDraftMediaErrorCode)) return null;
  if (code === "FREE_IMAGE_TOO_LARGE") return copy.imageTooLarge(FREE_DRAFT_MEDIA_LIMITS.maxFileBytes / MiB);
  if (code === "FREE_IMAGE_LIMIT_REACHED") return copy.imageLimit(FREE_DRAFT_MEDIA_LIMITS.maxImages);
  return copy.storageLimit(FREE_DRAFT_MEDIA_LIMITS.maxTotalBytes / MiB);
}

/** "See plans", opened in a new tab so the editor keeps unsaved changes. */
export function SeePlansLink({ className }: { className?: string }) {
  return <a className={className ?? "font-semibold underline"} href="/customer/subscription" rel="noreferrer" target="_blank" title={copy.seePlansHint}>{copy.seePlans}</a>;
}
