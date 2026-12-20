import {
  CustomerOnboardingDataSchema,
  CustomerWebsiteCreationInputSchema,
  type CustomerOnboardingData,
  type CustomerWebsiteCreationInput,
} from "@habesha/contracts";
import type { AccountCategoryKey, CafeTemplateDesignId } from "@habesha/contracts";

export type CustomerSlugStatus = "checking" | "available" | "taken" | "invalid" | "error";
export interface CustomerSlugAvailability { slug: string; status: CustomerSlugStatus }

export function currentCustomerSlugStatus(slug: string | undefined, availability: CustomerSlugAvailability): CustomerSlugStatus {
  if (!slug) return "invalid";
  return availability.slug === slug ? availability.status : "checking";
}

export function applyCustomerSlugAvailabilityResult(
  current: CustomerSlugAvailability,
  requestedSlug: string,
  available: boolean | "error",
): CustomerSlugAvailability {
  if (current.slug !== requestedSlug) return current;
  return { slug: requestedSlug, status: available === "error" ? "error" : available ? "available" : "taken" };
}

export function canSubmitCustomerWebsite(slug: string | undefined, availability: CustomerSlugAvailability): boolean {
  return Boolean(slug && currentCustomerSlugStatus(slug, availability) === "available");
}

export function customerWebsiteCreationError(cause: unknown): { message: string; slugTaken: boolean } {
  const code = cause && typeof cause === "object" && "code" in cause ? String(cause.code) : "";
  if (code === "WEBSITE_SLUG_TAKEN") return { message: "That website address was just taken. Choose another one.", slugTaken: true };
  if (code === "WEBSITE_LIMIT_REACHED") return { message: "Your current plan has reached its website limit.", slugTaken: false };
  if (cause instanceof Error && "status" in cause && cause.status !== undefined) {
    return { message: cause.message || "Your website could not be created. Please try again.", slugTaken: false };
  }
  return { message: "Your website could not be created. Your saved details are still here; please try again.", slugTaken: false };
}

/** The id of a website returned by website creation, when the response carries one. */
export function createdWebsiteId(result: unknown): string | undefined {
  const id = (result as { id?: unknown } | null | undefined)?.id;
  return typeof id === "string" && id.length > 0 ? id : undefined;
}

/** Where a customer lands after creating a website: straight into its editor, which starts the first-time tour. */
export function newWebsiteDestination(result: unknown): string {
  const id = createdWebsiteId(result);
  return id ? `/customer/websites/${encodeURIComponent(id)}/editor` : "/customer/dashboard";
}

export async function submitCustomerWebsiteOnce(options: {
  data: Partial<CustomerOnboardingData>;
  templateId?: CafeTemplateDesignId;
  catalogTemplateId?: string;
  generatedTemplateId?: string;
  /** The website type the customer confirmed; sent only for the first website, which sets the account's type. */
  accountCategory?: AccountCategoryKey;
  slug: string | undefined;
  availability: CustomerSlugAvailability;
  lock: { current: boolean };
  setBusy(busy: boolean): void;
  setError(message: string | undefined): void;
  create(input: CustomerWebsiteCreationInput): Promise<unknown>;
  navigate(path: string, options: { replace: boolean }): void;
  onSlugTaken?(): void;
}): Promise<void> {
  if (options.lock.current) return;
  if (!options.slug || !canSubmitCustomerWebsite(options.slug, options.availability)) {
    options.setError(options.slug ? "Wait for the website address check to finish and choose an available address." : "Enter a website address before creating your draft.");
    return;
  }
  const parsed = CustomerOnboardingDataSchema.safeParse(options.data);
  if (!parsed.success) {
    options.setError("Review the business information before creating your draft.");
    return;
  }
  const input = CustomerWebsiteCreationInputSchema.safeParse({
    data: (({ slug: _slug, ...businessData }) => businessData)(parsed.data),
    slug: options.slug,
    ...(options.templateId ? { templateId: options.templateId } : {}),
    ...(options.catalogTemplateId ? { catalogTemplateId: options.catalogTemplateId } : {}),
    ...(options.generatedTemplateId ? { generatedTemplateId: options.generatedTemplateId } : {}),
    ...(options.accountCategory ? { accountCategory: options.accountCategory } : {}),
  });
  if (!input.success) {
    options.setError("Review the business information and website address before creating your draft.");
    return;
  }

  options.lock.current = true;
  options.setBusy(true);
  options.setError(undefined);
  try {
    const created = await options.create(input.data);
    options.navigate(newWebsiteDestination(created), { replace: true });
  } catch (cause) {
    const result = customerWebsiteCreationError(cause);
    options.setError(result.message);
    if (result.slugTaken) options.onSlugTaken?.();
  } finally {
    options.lock.current = false;
    options.setBusy(false);
  }
}
