import {
  AdminAccountCategoryReviewResolutionSchema,
  AdminCategoryPricesUpdateSchema,
  AdminCategoryPricingSchema,
  AdminCustomerAccountCategorySchema,
  AdminPlanCheckoutUpdateSchema,
  type AdminAccountCategoryReviewResolution,
  type AdminCategoryPricesUpdate,
  type AdminPlanCheckoutUpdate,
} from "@habesha/contracts";
import { apiClient } from "@/lib/apiClient";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";

export async function fetchAdminCategoryPricing() {
  const response = await apiClient.get("/admin/subscriptions/category-pricing");
  return AdminCategoryPricingSchema.parse(apiSuccessDataOf(response.data));
}

export async function saveAdminCategoryPrices(input: AdminCategoryPricesUpdate) {
  const body = AdminCategoryPricesUpdateSchema.parse(input);
  const response = await apiClient.put("/admin/subscriptions/category-pricing", body);
  return apiSuccessDataOf(response.data) as { changed: number };
}

export async function updateAdminPlanCheckout(planKey: "free" | "basic" | "premium", input: AdminPlanCheckoutUpdate) {
  const body = AdminPlanCheckoutUpdateSchema.parse(input);
  const response = await apiClient.patch(`/admin/subscriptions/plans/${planKey}/checkout`, body);
  return apiSuccessDataOf(response.data);
}

export async function fetchAdminCustomerAccountCategory(customerId: string) {
  const response = await apiClient.get(`/admin/subscriptions/customers/${encodeURIComponent(customerId)}/account-category`);
  return AdminCustomerAccountCategorySchema.parse(apiSuccessDataOf(response.data));
}

export async function resolveAdminAccountCategoryReview(customerId: string, input: AdminAccountCategoryReviewResolution) {
  const body = AdminAccountCategoryReviewResolutionSchema.parse(input);
  const response = await apiClient.post(`/admin/subscriptions/customers/${encodeURIComponent(customerId)}/account-category/resolve-review`, body);
  return apiSuccessDataOf(response.data);
}
