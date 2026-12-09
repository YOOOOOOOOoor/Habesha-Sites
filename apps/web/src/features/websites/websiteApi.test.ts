import assert from "node:assert/strict";
import { test } from "node:test";
import type { AxiosAdapter } from "axios";
import { apiClient } from "@/lib/apiClient";
import { createWebsite, fetchWebsite, fetchWebsites, updateWebsiteSettings, WebsiteCreationResponseError } from "./websiteApi";

const detail = { id: "b7d9e515-e03e-4eaf-a273-e29590a6fa91", slug: "sample-site", businessName: "Sample Cafe", status: "active", lifecycleState: "active", expiresAt: null, createdAt: "2026-11-17T00:00:00.000Z", updatedAt: "2026-11-17T00:00:00.000Z", revision: 1, description: "A sample cafe.", seoTitle: "Sample Cafe", seoDescription: "A sample cafe.", canonicalUrl: null, openGraphImageUrl: null, templateId: "premium-coffee" };

test("admin creation parses template identity in the committed website response without retrying POST", async () => {
  const previous = apiClient.defaults.adapter;
  let posts = 0;
  apiClient.defaults.adapter = (async (config) => {
    posts += 1;
    return { data: { success: true, data: detail }, status: 201, statusText: "Created", headers: {}, config };
  }) as AxiosAdapter;
  try {
    const result = await createWebsite({ slug: "sample-site", businessName: "Sample Cafe", description: "A sample cafe.", templateId: "premium-coffee" });
    assert.equal(result.templateId, "premium-coffee");
    assert.equal(posts, 1);
  } finally { apiClient.defaults.adapter = previous; }
});

test("settings load, settings update, and website list responses preserve templateId", async () => {
  const previous = apiClient.defaults.adapter;
  apiClient.defaults.adapter = (async (config) => {
    const data = config.url === "/websites" && config.method === "get"
      ? { items: [{ id: detail.id, slug: detail.slug, businessName: detail.businessName, status: detail.status, lifecycleState: detail.lifecycleState, expiresAt: detail.expiresAt, createdAt: detail.createdAt, updatedAt: detail.updatedAt, revision: detail.revision, templateId: "premium-coffee" }], pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 }, summary: { total: 1, active: 1, suspended: 0, expired: 0 } }
      : detail;
    return { data: { success: true, data }, status: config.method === "patch" ? 200 : 200, statusText: "OK", headers: {}, config };
  }) as AxiosAdapter;
  try {
    assert.equal((await fetchWebsite(detail.id)).templateId, "premium-coffee");
    assert.equal((await updateWebsiteSettings(detail.id, { expectedRevision: 1, businessName: "Sample Cafe", description: "A sample cafe.", seoTitle: "Sample Cafe", seoDescription: "A sample cafe.", canonicalUrl: "", openGraphImageUrl: "", expiresAt: null })).templateId, "premium-coffee");
    assert.equal((await fetchWebsites({ page: 1, pageSize: 10 })).items[0]?.templateId, "premium-coffee");
  } finally { apiClient.defaults.adapter = previous; }
});

test("response validation recovery fetches a committed website by returned ID instead of resubmitting creation", async () => {
  const previous = apiClient.defaults.adapter;
  const methods: string[] = [];
  apiClient.defaults.adapter = (async (config) => {
    methods.push(`${config.method}:${config.url}`);
    const data = config.method === "post" ? { success: true, data: { ...detail, templateId: "unsupported" } } : { success: true, data: detail };
    return { data, status: config.method === "post" ? 201 : 200, statusText: "OK", headers: {}, config };
  }) as AxiosAdapter;
  try {
    const result = await createWebsite({ slug: "sample-site", businessName: "Sample Cafe", description: "A sample cafe." });
    assert.equal(result.id, detail.id);
    assert.deepEqual(methods.map((value) => value.split(":")[0]), ["post", "get"]);
    assert.equal(methods.filter((value) => value.startsWith("post:")).length, 1);
  } finally { apiClient.defaults.adapter = previous; }
});

test("unrecoverable post-commit response tells the admin to check the list before retrying", async () => {
  const previous = apiClient.defaults.adapter;
  apiClient.defaults.adapter = (async (config) => ({ data: { success: true, data: { ...detail, templateId: "unsupported" } }, status: 201, statusText: "Created", headers: {}, config })) as AxiosAdapter;
  try {
    await assert.rejects(createWebsite({ slug: "sample-site", businessName: "Sample Cafe", description: "A sample cafe." }), (error: unknown) => error instanceof WebsiteCreationResponseError && /Check your website list before trying again/u.test(error.message));
  } finally { apiClient.defaults.adapter = previous; }
});

test("an interrupted creation response is treated as ambiguous and never automatically resubmitted", async () => {
  const previous = apiClient.defaults.adapter;
  let posts = 0;
  apiClient.defaults.adapter = (async () => { posts += 1; throw new Error("connection interrupted"); }) as AxiosAdapter;
  try {
    await assert.rejects(createWebsite({ slug: "sample-site", businessName: "Sample Cafe", description: "A sample cafe." }), WebsiteCreationResponseError);
    assert.equal(posts, 1);
  } finally { apiClient.defaults.adapter = previous; }
});
