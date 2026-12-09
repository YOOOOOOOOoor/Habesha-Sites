import {
  CustomerEntitlementAuditCollectionSchema,
  CustomerEntitlementOverrideCollectionSchema,
  CustomerEntitlementOverrideCreateSchema,
  CustomerEntitlementOverrideSchema,
  CustomerEntitlementOverrideUpdateSchema,
  EntitlementAuditCollectionSchema,
  EntitlementOverrideCollectionSchema,
  EntitlementOverrideCreateSchema,
  EntitlementOverrideSchema,
  EntitlementOverrideUpdateSchema,
  PlanEntitlementAdminResponseSchema,
  PlanEntitlementBatchUpdateSchema,
  PlanEntitlementUpdateSchema,
  type EntitlementAuditCollection,
  type EntitlementOverride,
  type CustomerEntitlementAuditEvent,
  type CustomerEntitlementOverride,
  type PlanEntitlementFeatureKey,
  type PlanEntitlementValue,
  type PlanKey,
} from "@habesha/contracts";
import { apiClient } from "@/lib/apiClient";
import { apiSuccessDataOf } from "@/features/customer/customerApiResponse";

export async function fetchPlanEntitlements() {
  const response = await apiClient.get("/admin/entitlements/plans");
  return PlanEntitlementAdminResponseSchema.parse(apiSuccessDataOf(response.data));
}

export async function fetchPlanConfigurations(planKey?: PlanKey) {
  const response=await apiClient.get("/admin/entitlements/configurations",{params:planKey?{planKey}:{}});
  return apiSuccessDataOf(response.data) as {configurations:Array<{id:string;planKey:PlanKey;versionNumber:number;displayName:string;websiteLimit:number|null;features:Record<string,PlanEntitlementValue>;status:string;effectiveAt:string|null;createdAt:string;createdByName:string|null;reason:string|null;cancelledAt:string|null;cancelledByName:string|null;cancellationReason:string|null;activatedAt:string|null;auditEvents:Array<{action:string;actorUserId:string|null;actorName:string|null;reason:string;occurredAt:string;beforeConfiguration:unknown;afterConfiguration:unknown}>}>};
}
export async function schedulePlanConfiguration(planKey:PlanKey,input:{displayName:string;websiteLimit:number|null;features:Record<string,PlanEntitlementValue>;effectiveAt:string;reason:string}) {
  const response=await apiClient.post(`/admin/entitlements/plans/${planKey}/configurations`,input); return apiSuccessDataOf(response.data);
}
export async function cancelPlanConfiguration(id:string,reason:string) {
  const response=await apiClient.post(`/admin/entitlements/configurations/${encodeURIComponent(id)}/cancel`,{reason}); return apiSuccessDataOf(response.data);
}

export async function updatePlanEntitlement(planKey: PlanKey, featureKey: PlanEntitlementFeatureKey, value: PlanEntitlementValue, reason?: string) {
  const body = PlanEntitlementUpdateSchema.parse({ value, ...(reason ? { reason } : {}) });
  const response = await apiClient.put(`/admin/entitlements/plans/${planKey}/entitlements/${featureKey}`, body);
  return apiSuccessDataOf(response.data) as { planKey: PlanKey; featureKey: PlanEntitlementFeatureKey; value: PlanEntitlementValue; updated: boolean };
}

export async function updatePlanEntitlements(planKey: PlanKey, changes: Array<{ featureKey: PlanEntitlementFeatureKey; value: PlanEntitlementValue }>, reason?: string) {
  const body = PlanEntitlementBatchUpdateSchema.parse({ changes, ...(reason ? { reason } : {}) });
  const response = await apiClient.put(`/admin/entitlements/plans/${planKey}/entitlements`, body);
  return apiSuccessDataOf(response.data) as { planKey: PlanKey; updates: Array<{ planKey: PlanKey; featureKey: PlanEntitlementFeatureKey; value: PlanEntitlementValue; updated: boolean }> };
}

export async function fetchEntitlementOverrides(filters: { status?: string; planKey?: PlanKey; limit?: number; offset?: number } = {}) {
  const response = await apiClient.get("/admin/entitlements/overrides", { params: filters });
  return EntitlementOverrideCollectionSchema.parse(apiSuccessDataOf(response.data));
}

export async function createEntitlementOverride(input: { planKey: PlanKey; featureKey: PlanEntitlementFeatureKey; value: PlanEntitlementValue; startsAt: string; expiresAt: string; reason: string }): Promise<EntitlementOverride> {
  const body = EntitlementOverrideCreateSchema.parse(input);
  const response = await apiClient.post("/admin/entitlements/overrides", body);
  return EntitlementOverrideSchema.parse(apiSuccessDataOf(response.data));
}

export async function updateEntitlementOverride(overrideId: string, input: { value: PlanEntitlementValue; startsAt: string; expiresAt: string; reason: string }): Promise<EntitlementOverride> {
  const body = EntitlementOverrideUpdateSchema.parse(input);
  const response = await apiClient.patch(`/admin/entitlements/overrides/${encodeURIComponent(overrideId)}`, body);
  return EntitlementOverrideSchema.parse(apiSuccessDataOf(response.data));
}

export async function cancelEntitlementOverride(overrideId: string, reason: string): Promise<EntitlementOverride> {
  const response = await apiClient.post(`/admin/entitlements/overrides/${encodeURIComponent(overrideId)}/cancel`, { reason });
  return EntitlementOverrideSchema.parse(apiSuccessDataOf(response.data));
}

export async function fetchCustomerEntitlementOverrides(filters: { customerUserId?: string; status?: string; limit?: number; offset?: number } = {}) {
  const response=await apiClient.get("/admin/entitlements/customer-overrides",{params:filters});
  return CustomerEntitlementOverrideCollectionSchema.parse(apiSuccessDataOf(response.data));
}
export async function createCustomerEntitlementOverride(input: { customerUserId: string; featureKey: PlanEntitlementFeatureKey; value: PlanEntitlementValue; startsAt: string; expiresAt: string; reason: string }): Promise<CustomerEntitlementOverride> {
  const body=CustomerEntitlementOverrideCreateSchema.parse(input);
  const response=await apiClient.post("/admin/entitlements/customer-overrides",body);
  return CustomerEntitlementOverrideSchema.parse(apiSuccessDataOf(response.data));
}
export async function updateCustomerEntitlementOverride(overrideId: string,input:{value:PlanEntitlementValue;startsAt:string;expiresAt:string;reason:string}):Promise<CustomerEntitlementOverride>{
  const body=CustomerEntitlementOverrideUpdateSchema.parse(input);
  const response=await apiClient.patch(`/admin/entitlements/customer-overrides/${encodeURIComponent(overrideId)}`,body);
  return CustomerEntitlementOverrideSchema.parse(apiSuccessDataOf(response.data));
}
export async function cancelCustomerEntitlementOverride(overrideId:string,reason:string):Promise<CustomerEntitlementOverride>{
  const response=await apiClient.post(`/admin/entitlements/customer-overrides/${encodeURIComponent(overrideId)}/cancel`,{reason});
  return CustomerEntitlementOverrideSchema.parse(apiSuccessDataOf(response.data));
}
export async function fetchCustomerEntitlementAudit(filters:{customerUserId?:string;featureKey?:PlanEntitlementFeatureKey;limit?:number;offset?:number}={}):Promise<{events:CustomerEntitlementAuditEvent[];limit:number;offset:number}>{
  const response=await apiClient.get("/admin/entitlements/customer-overrides/history",{params:filters});
  return CustomerEntitlementAuditCollectionSchema.parse(apiSuccessDataOf(response.data));
}

export async function fetchEntitlementAudit(filters: { planKey?: PlanKey; featureKey?: PlanEntitlementFeatureKey; limit?: number; offset?: number } = {}): Promise<EntitlementAuditCollection> {
  const response = await apiClient.get("/admin/entitlements/history", { params: filters });
  return EntitlementAuditCollectionSchema.parse(apiSuccessDataOf(response.data));
}
