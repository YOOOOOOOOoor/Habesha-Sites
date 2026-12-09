import assert from "node:assert/strict";
import { test } from "node:test";
import { canCustomerAccessWebsite } from "./websiteAuthorization.js";

test("owner and editor can read and edit content, while viewer remains read-only", () => {
  for (const role of ["owner", "editor"] as const) {
    assert.equal(canCustomerAccessWebsite(role, "GET", "content"), true);
    assert.equal(canCustomerAccessWebsite(role, "PUT", "content"), true);
    assert.equal(canCustomerAccessWebsite(role, "POST", "products"), true);
    assert.equal(canCustomerAccessWebsite(role, "POST", "media"), true);
  }
  assert.equal(canCustomerAccessWebsite("viewer", "GET", "content"), true);
  assert.equal(canCustomerAccessWebsite("viewer", "PUT", "content"), false);
  assert.equal(canCustomerAccessWebsite("viewer", "DELETE", "media/asset"), false);
});

test("customer lifecycle, settings, team, ownership, and publication operations are restricted", () => {
  assert.equal(canCustomerAccessWebsite("owner", "POST", "publish"), true);
  assert.equal(canCustomerAccessWebsite("editor", "POST", "publish"), false);
  assert.equal(canCustomerAccessWebsite("editor", "PATCH", "settings"), false);
  assert.equal(canCustomerAccessWebsite("owner", "PATCH", "settings"), true);
  assert.equal(canCustomerAccessWebsite("owner", "GET", "team"), true);
  assert.equal(canCustomerAccessWebsite("owner", "POST", "team/invitations"), true);
  for (const role of ["owner", "editor", "viewer"] as const) {
    assert.equal(canCustomerAccessWebsite(role, "PATCH", "status"), false);
    if (role !== "owner") assert.equal(canCustomerAccessWebsite(role, "GET", "team"), false);
    if (role !== "owner") assert.equal(canCustomerAccessWebsite(role, "POST", "team/invitations"), false);
    assert.equal(canCustomerAccessWebsite(role, "POST", "ownership"), false);
  }
});

test("only website owners may submit review moderation mutations", () => {
  assert.equal(canCustomerAccessWebsite("owner", "PATCH", "reviews/review-id"), true);
  assert.equal(canCustomerAccessWebsite("editor", "PATCH", "reviews/review-id"), false);
  assert.equal(canCustomerAccessWebsite("viewer", "PATCH", "reviews/review-id"), false);
});

test("analytics access is owner-only for the requested website and always read-only", () => {
  assert.equal(canCustomerAccessWebsite("owner", "GET", "analytics"), true);
  assert.equal(canCustomerAccessWebsite("owner", "HEAD", "analytics"), true);
  assert.equal(canCustomerAccessWebsite("owner", "POST", "analytics"), false);
  assert.equal(canCustomerAccessWebsite("editor", "GET", "analytics"), false);
  assert.equal(canCustomerAccessWebsite("viewer", "GET", "analytics"), false);
});
