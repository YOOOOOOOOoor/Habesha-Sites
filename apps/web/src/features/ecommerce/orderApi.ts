import { StoreOrderListSchema, StoreOrderSchema, type StoreOrder } from "@habesha/contracts";
import { apiClient } from "@/lib/apiClient";

function unwrap(value: unknown): unknown {
  if (!value || typeof value !== "object" || !("data" in value)) return value;
  const outer = (value as { data: unknown }).data;
  return outer && typeof outer === "object" && "data" in outer ? (outer as { data: unknown }).data : outer;
}

export async function fetchWebsiteOrders(websiteId: string): Promise<StoreOrder[]> {
  const response = await apiClient.get(`/websites/${encodeURIComponent(websiteId)}/orders`, { params: { limit: 100, offset: 0 } });
  return StoreOrderListSchema.parse(unwrap(response.data)).orders;
}

export async function changeWebsiteOrderStatus(websiteId: string, order: StoreOrder, status: StoreOrder["status"]): Promise<StoreOrder> {
  const response = await apiClient.patch(`/websites/${encodeURIComponent(websiteId)}/orders/${encodeURIComponent(order.id)}/status`, { expectedStatus: order.status, status });
  return StoreOrderSchema.parse(unwrap(response.data));
}
