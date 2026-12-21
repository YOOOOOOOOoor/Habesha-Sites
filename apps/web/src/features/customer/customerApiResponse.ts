import { CustomerOnboardingProgressInputSchema, type CustomerOnboardingData, type CustomerOnboardingProgressInput } from "@habesha/contracts";

/** Extracts the payload from the API success envelope in AxiosResponse.data. */
export function apiSuccessDataOf(value: unknown): unknown {
  return (value as { data?: unknown } | null)?.data;
}

export function customerDestination(state: { complete: boolean; hasWebsite: boolean }): string {
  return state.complete || state.hasWebsite ? "/customer/dashboard" : "/customer/onboarding";
}

export function prepareCustomerOnboardingProgress(input: CustomerOnboardingProgressInput) {
  const data = { ...input.data };
  if (data.slug === "") delete data.slug;
  return CustomerOnboardingProgressInputSchema.parse({ ...input, data });
}

export type CustomerSlugState = "checking" | "available" | "taken" | "invalid" | "error";

export function customerSlugMessage(slug: string | undefined, state: CustomerSlugState): string {
  if (state === "available") return `Available — your page will be /site/${slug}`;
  if (state === "taken") return "That address is already in use. Try another.";
  if (state === "checking") return "Checking address…";
  if (state === "error") return "We couldn’t check this address. Check your connection and try again.";
  return slug ? "Use letters, numbers, and single hyphens." : "Enter a website address to continue.";
}

export function shouldAutosaveCustomerProgress(step: number, data: Partial<CustomerOnboardingData>, slugState: CustomerSlugState): boolean {
  if (step <= 1) return false;
  if (step === 2) return Boolean(data.businessType || data.businessName || data.description || data.phone || data.email || data.address);
  if (step === 3) return slugState === "available";
  return true;
}
