import assert from "node:assert/strict";
import { test } from "node:test";
import { AdminCustomerCreateInputSchema, AdminCustomerCreateResponseSchema, CustomerAccountUpdateInputSchema, CustomerIdentitySchema, CustomerPasswordResetCompleteSchema, CustomerPasswordResetRequestSchema, CustomerRegistrationInputSchema } from "../src/auth.js";
import { AcceptNewOwnerInvitationInputSchema } from "../src/ownerInvitations.js";

test("customer registration normalizes email and accepts no role or platform authority fields", () => {
  const result = CustomerRegistrationInputSchema.parse({ displayName: " Customer ", email: " User@Example.Test ", password: "a sufficiently long password" });
  assert.deepEqual(result, { displayName: "Customer", email: "user@example.test", password: "a sufficiently long password" });
  assert.equal(CustomerRegistrationInputSchema.safeParse({ ...result, platformRole: "admin" }).success, false);
  assert.equal(CustomerRegistrationInputSchema.safeParse({ ...result, role: "owner" }).success, false);
});

test("customer identity contracts exclude password and session secrets", () => {
  const customer = CustomerIdentitySchema.parse({ id: "b7d9e515-e03e-4eaf-a273-e29590a6fa91", email: "user@example.test", displayName: "Customer", platformRole: "client" });
  assert.equal(customer.platformRole, "client");
  assert.equal(CustomerIdentitySchema.safeParse({ ...customer, passwordHash: "secret" }).success, false);
  assert.equal(CustomerIdentitySchema.safeParse({ ...customer, platformRole: "admin" }).success, false);
});

test("administrator customer creation validates identity fields and returns no credentials", () => {
  assert.deepEqual(AdminCustomerCreateInputSchema.parse({ displayName: " New Customer ", email: " NEW@Example.Test " }), { displayName: "New Customer", email: "new@example.test" });
  assert.equal(AdminCustomerCreateInputSchema.safeParse({ displayName: "Customer", email: "bad", password: "secret" }).success, false);
  const response = AdminCustomerCreateResponseSchema.parse({ customer: { id: "b7d9e515-e03e-4eaf-a273-e29590a6fa91", email: "new@example.test", displayName: "New Customer", platformRole: "client" }, activation: { delivery: "manual", invitationUrl: "https://example.test/customer/activate#token=opaque" } });
  assert.equal("password" in response.customer, false);
});

test("customer recovery and account contracts validate normalized email, opaque token, and safe profile fields", () => {
  assert.deepEqual(CustomerPasswordResetRequestSchema.parse({ email: " USER@Example.Test " }), { email: "user@example.test" });
  assert.equal(CustomerPasswordResetCompleteSchema.safeParse({ token: "bad", password: "a sufficiently long password" }).success, false);
  assert.equal(CustomerPasswordResetCompleteSchema.safeParse({ token: "A".repeat(43), password: "short" }).success, false);
  assert.equal(CustomerPasswordResetCompleteSchema.safeParse({ token: "A".repeat(43), password: "a sufficiently long password" }).success, true);
  assert.deepEqual(CustomerAccountUpdateInputSchema.parse({ displayName: " Customer " }), { displayName: "Customer" });
  assert.equal(CustomerAccountUpdateInputSchema.safeParse({ email: "attacker@example.test" }).success, false);
});

test("new Owner invitation registration accepts only the token and password fields", () => {
  const input = { token: "A".repeat(43), password: "a sufficiently long password", confirmPassword: "a sufficiently long password" };
  assert.deepEqual(AcceptNewOwnerInvitationInputSchema.parse(input), input);
  assert.equal(AcceptNewOwnerInvitationInputSchema.safeParse({ ...input, displayName: "Changed name" }).success, false);
});
