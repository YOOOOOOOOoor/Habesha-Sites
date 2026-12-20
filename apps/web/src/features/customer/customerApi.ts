import {
  CustomerDashboardSchema,
  CustomerIdentitySchema,
  CustomerOnboardingStateSchema,
  CustomerSessionResponseDataSchema,
  EffectiveCustomerEntitlementsSchema,
  CustomerWebsiteCreationInputSchema,
  type CustomerDashboard,
  type CustomerAccountUpdateInput,
  type CustomerOnboardingProgressInput,
  type CustomerWebsiteCreationInput,
  CustomerReviewCollectionSchema, CustomerReviewInputSchema, CustomerReviewSchema, CustomerReviewPhotoSchema,
  CustomerWebsiteReviewCollectionSchema,
  type CustomerReviewInput, type CustomerReview,
} from "@habesha/contracts";
import { CustomerGuideProgressInputSchema, CustomerGuideProgressSchema, PublicGeneratedTemplateCollectionSchema, type CustomerGuideKey, type CustomerGuideOutcome } from "@habesha/contracts";
import { apiClient } from "@/lib/apiClient";
import { apiSuccessDataOf, prepareCustomerOnboardingProgress } from "@/features/customer/customerApiResponse";

export async function fetchCustomerSession() {
  const response = await apiClient.get("/customer/me");
  return CustomerSessionResponseDataSchema.parse(apiSuccessDataOf(response.data));
}

export async function fetchCustomerOnboarding() {
  const response = await apiClient.get("/customer/onboarding", { headers: { "Cache-Control": "no-cache" } });
  return CustomerOnboardingStateSchema.parse(apiSuccessDataOf(response.data));
}

export async function saveCustomerOnboarding(input: CustomerOnboardingProgressInput) {
  const parsed = prepareCustomerOnboardingProgress(input);
  const response = await apiClient.put("/customer/onboarding", parsed);
  return CustomerOnboardingStateSchema.parse(apiSuccessDataOf(response.data));
}

export async function checkCustomerSlug(slug: string): Promise<boolean> {
  const response = await apiClient.get("/customer/onboarding/slug", { params: { slug } });
  const result = apiSuccessDataOf(response.data) as { available?: unknown };
  return result?.available === true;
}

export async function createCustomerWebsite(input: CustomerWebsiteCreationInput) {
  const response = await apiClient.post("/customer/websites", CustomerWebsiteCreationInputSchema.parse(input));
  return apiSuccessDataOf(response.data);
}

export async function fetchPublicGeneratedTemplates(signal?: AbortSignal) {
  const response = await apiClient.get("/public/generated-templates", { signal });
  return PublicGeneratedTemplateCollectionSchema.parse(apiSuccessDataOf(response.data)).templates;
}

export async function fetchCustomerDashboard(): Promise<CustomerDashboard> {
  const response = await apiClient.get("/customer/dashboard");
  return CustomerDashboardSchema.parse(apiSuccessDataOf(response.data));
}

export async function fetchCustomerEntitlements() {
  const response = await apiClient.get("/customer/entitlements");
  return EffectiveCustomerEntitlementsSchema.parse(apiSuccessDataOf(response.data));
}

export async function updateCustomerAccount(input: CustomerAccountUpdateInput) {
  const response = await apiClient.patch("/customer/account", input);
  return CustomerIdentitySchema.parse(apiSuccessDataOf(response.data));
}

export async function fetchCustomerReviews() { const r=await apiClient.get("/customer/reviews");return CustomerReviewCollectionSchema.parse(apiSuccessDataOf(r.data)).reviews; }
export async function fetchCustomerWebsiteReviews(websiteId: string) { const r=await apiClient.get(`/websites/${encodeURIComponent(websiteId)}/reviews`);return CustomerWebsiteReviewCollectionSchema.parse(apiSuccessDataOf(r.data)).reviews; }
export async function saveCustomerReview(input:CustomerReviewInput,id?:string):Promise<CustomerReview>{const body=CustomerReviewInputSchema.parse(input);const r=id?await apiClient.put(`/customer/reviews/${id}`,body):await apiClient.post("/customer/reviews",body);return CustomerReviewSchema.parse(apiSuccessDataOf(r.data));}
export async function deleteCustomerReview(id:string){const r=await apiClient.delete(`/customer/reviews/${id}`);return apiSuccessDataOf(r.data);}
export async function uploadCustomerReviewPhoto(file:File){const r=await apiClient.post("/customer/reviews/photos",file,{headers:{"Content-Type":file.type}});return CustomerReviewPhotoSchema.parse(apiSuccessDataOf(r.data));}

export async function requestCustomerPasswordReset(email: string) {
  const response = await apiClient.post("/customer/password-reset/request", { email });
  return apiSuccessDataOf(response.data) as { accepted: boolean };
}

export async function resetCustomerPassword(token: string, password: string) {
  const response = await apiClient.post("/customer/password-reset/confirm", { token, password });
  return apiSuccessDataOf(response.data) as { reset: boolean };
}

/** Whether the signed-in customer already finished or skipped a guided tour (kept on the server, so it follows them across devices). */
export async function fetchCustomerGuideProgress(guideKey: CustomerGuideKey, signal?: AbortSignal) {
  const response = await apiClient.get(`/customer/guides/${guideKey}`, { signal });
  return CustomerGuideProgressSchema.parse(apiSuccessDataOf(response.data));
}

/** Saves the guide's whole state: an outcome, or (outcome null) the step a resumable guide is on. */
export async function saveCustomerGuideProgress(guideKey: CustomerGuideKey, outcome: CustomerGuideOutcome | null, step?: string | null) {
  const response = await apiClient.put(`/customer/guides/${guideKey}`, CustomerGuideProgressInputSchema.parse(step === undefined ? { outcome } : { outcome, step }));
  return CustomerGuideProgressSchema.parse(apiSuccessDataOf(response.data));
}

