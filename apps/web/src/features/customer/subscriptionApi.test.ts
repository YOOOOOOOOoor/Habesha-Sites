import assert from "node:assert/strict";
import test from "node:test";
import { apiClient } from "@/lib/apiClient";
import { fetchCustomerSubscriptionHistory } from "./subscriptionApi.js";

test("customer subscription history client sends bounded pagination and parses the response envelope", async () => {
  const previousAdapter = apiClient.defaults.adapter;
  let requestedUrl = "";
  let requestedParams: unknown;
  apiClient.defaults.adapter = async (config) => {
    requestedUrl = config.url ?? "";
    requestedParams = config.params;
    return {
      data: { success: true, data: { events: [], hasNext: false, limit: 25, offset: 50 } },
      status: 200,
      statusText: "OK",
      headers: {},
      config,
    };
  };
  try {
    const response = await fetchCustomerSubscriptionHistory({ limit: 25, offset: 50 });
    assert.equal(requestedUrl, "/customer/subscription/history");
    assert.deepEqual(requestedParams, { limit: 25, offset: 50 });
    assert.deepEqual(response, { events: [], hasNext: false, limit: 25, offset: 50 });
    await assert.rejects(fetchCustomerSubscriptionHistory({ limit: 101, offset: 0 }));
  } finally {
    apiClient.defaults.adapter = previousAdapter;
  }
});
