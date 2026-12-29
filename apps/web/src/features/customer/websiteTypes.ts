import {
  ACCOUNT_CATEGORY_LABELS,
  AccountCategoryKeySchema,
  CustomerWebsiteTypesSchema,
  type AccountCategoryKey,
  type CustomerOnboardingData,
  type CustomerWebsiteTypes,
  type GeneratedTemplate,
} from "@habesha/contracts";
import { apiClient } from "@/lib/apiClient";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";
import { builtInTemplateCatalog } from "@/templates/catalog";
import { hasPublicTemplatePreview } from "@/templates/rendererRegistry";

export type BusinessType = CustomerOnboardingData["businessType"];

export async function fetchCustomerWebsiteTypes(): Promise<CustomerWebsiteTypes> {
  const response = await apiClient.get("/customer/website-types");
  return CustomerWebsiteTypesSchema.parse(apiSuccessDataOf(response.data));
}

/** The onboarding form calls Café & Bakery "cafe"; everything else uses the account category key. */
export function categoryForBusinessType(businessType: BusinessType | undefined): AccountCategoryKey {
  return businessType === "restaurant" || businessType === "personal" || businessType === "e-commerce" ? businessType : "cafe-bakery";
}
export function businessTypeForCategory(category: AccountCategoryKey): BusinessType {
  return category === "cafe-bakery" ? "cafe" : category;
}
export const websiteTypeLabel = (category: AccountCategoryKey) => ACCOUNT_CATEGORY_LABELS[category];

export type WebsiteTypeState = {
  /** Kept for older callers; website types are no longer locked by the account. */
  locked: AccountCategoryKey | null;
  /** Types the customer can choose from now. */
  allowed: AccountCategoryKey[];
  /** The first website sets the account's type, so the customer must confirm it. */
  needsConfirmation: boolean;
  underReview: boolean;
};

export function websiteTypeState(types: CustomerWebsiteTypes | undefined): WebsiteTypeState {
  return {
    locked: null,
    allowed: [...AccountCategoryKeySchema.options],
    needsConfirmation: false,
    underReview: false,
  };
}

/** Lowest monthly price for a website type, used as "From ETB … / month". Undefined when nothing is for sale. */
export function startingMonthlyPrice(types: CustomerWebsiteTypes | undefined, category: AccountCategoryKey): number | undefined {
  const plans = types?.types.find((type) => type.categoryKey === category)?.plans ?? [];
  const monthly = plans.flatMap((plan) => plan.monthly ?? (plan.annual ? Math.round((plan.annual / 12) * 100) / 100 : []));
  return monthly.length ? Math.min(...monthly) : undefined;
}

/** How many designs a customer can pick for each type (public built-in designs plus visible generated café designs). */
export function designCountsByType(publicTemplateIds: ReadonlySet<string> | undefined, generated: readonly GeneratedTemplate[]): Partial<Record<AccountCategoryKey, number>> {
  if (!publicTemplateIds) return {};
  const counts: Partial<Record<AccountCategoryKey, number>> = {};
  for (const template of builtInTemplateCatalog) {
    const category = template.category as string;
    if ((category === "restaurant" || category === "cafe-bakery" || category === "personal" || category === "e-commerce") && hasPublicTemplatePreview(template.rendererKey) && publicTemplateIds.has(template.id)) {
      counts[category] = (counts[category] ?? 0) + 1;
    }
  }
  const generatedCafe = generated.filter((entry) => entry.category === "cafe-bakery" && entry.isVisible && entry.status !== "archived").length;
  if (generatedCafe) counts["cafe-bakery"] = (counts["cafe-bakery"] ?? 0) + generatedCafe;
  return counts;
}

/**
 * What to do with a design the customer arrived with (for example from the public template gallery):
 * keep it when its type is allowed, otherwise drop it and explain why.
 */
export function reconcileTemplateSelection(state: WebsiteTypeState, selectedCategory: AccountCategoryKey | undefined): { keep: boolean; notice?: string } {
  void state;
  void selectedCategory;
  return { keep: true };
}
