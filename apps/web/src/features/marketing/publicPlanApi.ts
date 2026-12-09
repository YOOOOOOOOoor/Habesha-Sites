import { PublicPlanInformationSchema } from "@habesha/contracts";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";

export function parsePublicPlanEnvelope(body: unknown) {
  if (!body || typeof body !== "object" || (body as { success?: unknown }).success !== true) throw new Error("Public plan information could not be loaded.");
  return PublicPlanInformationSchema.parse(apiSuccessDataOf(body));
}

export async function fetchPublicPlanInformation(signal?: AbortSignal) {
  const response = await fetch("/api/v1/public/plans", { headers: { Accept: "application/json" }, cache: "no-cache", signal });
  if (!response.ok) throw new Error("Plan information is temporarily unavailable. Please try again.");
  return parsePublicPlanEnvelope(await response.json());
}
