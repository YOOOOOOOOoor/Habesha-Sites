import { StoreOrderCreateInputSchema, StoreOrderSchema, type StoreOrder, type StoreOrderCreateInput } from "@habesha/contracts";
import { apiClient } from "@/lib/apiClient";

function responseData(value: unknown): unknown {
  if (value && typeof value === "object" && "data" in value) {
    const outer = (value as { data: unknown }).data;
    if (outer && typeof outer === "object" && "data" in outer) return (outer as { data: unknown }).data;
    return outer;
  }
  return value;
}

export async function createStoreOrder(slug: string, input: StoreOrderCreateInput): Promise<StoreOrder> {
  const response = await apiClient.post(`/public/orders/${encodeURIComponent(slug)}`, StoreOrderCreateInputSchema.parse(input));
  return StoreOrderSchema.parse(responseData(response.data));
}
