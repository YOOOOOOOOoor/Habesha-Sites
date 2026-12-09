import assert from "node:assert/strict";
import test from "node:test";
import type { WebsitePublication } from "@habesha/contracts";
import { getAdminActivityDestination, getAdminActivityResourceLabel, getPublicationLabel } from "./adminDashboardModel.js";

const publication = (published: boolean, changed: boolean): WebsitePublication => ({
  websiteId: "0e8bcedc-32eb-48d0-a8bb-5427c73acc0d",
  slug: "example",
  publishedVersionId: published ? "b7d9e515-e03e-4eaf-a273-e29590a6fa91" : null,
  versionNumber: published ? 2 : null,
  publishedAt: published ? "2026-11-09T00:00:00.000Z" : null,
  publishedContent: null,
  draftRevision: 3,
  hasUnpublishedChanges: changed,
});

test("dashboard publication labels distinguish unpublished, current, and changed drafts", () => {
  assert.equal(getPublicationLabel(publication(false, true)), "Not published");
  assert.equal(getPublicationLabel(publication(true, false)), "Published · up to date");
  assert.equal(getPublicationLabel(publication(true, true)), "Published · draft has changes");
  assert.equal(getPublicationLabel(undefined), "Publication status unavailable");
});

test("recent platform events link to the relevant existing admin workflow without exposing raw identifiers",()=>{
  assert.equal(getAdminActivityDestination("customer","customer-1"),"/admin/customers/customer-1");
  assert.equal(getAdminActivityDestination("website","site/1"),"/admin/websites/site%2F1/settings");
  assert.equal(getAdminActivityDestination("payment","payment-1"),"/admin/payments?paymentId=payment-1");
  assert.equal(getAdminActivityDestination("plan_change","request-1"),"/admin/subscriptions?tab=requests");
  assert.equal(getAdminActivityDestination("unknown","id"),undefined);
  assert.equal(getAdminActivityResourceLabel("plan_change"),"plan request");
});
