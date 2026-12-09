import { z } from "zod";

export const ADMIN_PASSWORD_MIN_CHARACTERS = 12;
export const ADMIN_PASSWORD_MAX_CHARACTERS = 128;
export const ADMIN_PASSWORD_MAX_BYTES = 512;
export const ADMIN_EMAIL_MAX_LENGTH = 254;

export function normalizeEmailAddress(email: string): string {
  return email.trim().toLowerCase();
}

const normalizedEmailSchema = z
  .string()
  .transform(normalizeEmailAddress)
  .pipe(z.email().max(ADMIN_EMAIL_MAX_LENGTH));

function isValidAdminPasswordLength(password: string): boolean {
  const characterCount = Array.from(password).length;
  const byteCount = new TextEncoder().encode(password).byteLength;
  return characterCount >= ADMIN_PASSWORD_MIN_CHARACTERS
    && characterCount <= ADMIN_PASSWORD_MAX_CHARACTERS
    && byteCount <= ADMIN_PASSWORD_MAX_BYTES;
}

export const AdminPasswordSchema = z.string().refine(isValidAdminPasswordLength, {
  message: `Password must be ${ADMIN_PASSWORD_MIN_CHARACTERS}-${ADMIN_PASSWORD_MAX_CHARACTERS} characters and no more than ${ADMIN_PASSWORD_MAX_BYTES} UTF-8 bytes.`,
});

export const AdminCredentialInputSchema = z.object({
  email: normalizedEmailSchema,
  password: AdminPasswordSchema,
});

export const CustomerRegistrationInputSchema = z.object({
  displayName: z.string().trim().min(1).max(120),
  email: normalizedEmailSchema,
  password: AdminPasswordSchema,
}).strict();

export const AdminCustomerCreateInputSchema = z.object({
  displayName: z.string().trim().min(1).max(120),
  email: normalizedEmailSchema,
}).strict();

export const CustomerPasswordResetRequestSchema = z.object({ email: normalizedEmailSchema }).strict();
export const CustomerPasswordResetCompleteSchema = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
  password: AdminPasswordSchema,
}).strict();
export const CustomerAccountUpdateInputSchema = z.object({ displayName: z.string().trim().min(1).max(120) }).strict();

export const CustomerIdentitySchema = z.object({
  id: z.uuid(),
  email: normalizedEmailSchema,
  displayName: z.string(),
  platformRole: z.literal("client"),
  createdAt: z.iso.datetime().optional(),
}).strict();

export const AdminCustomerCreateResponseSchema = z.object({
  customer: CustomerIdentitySchema,
  activation: z.object({ delivery: z.enum(["email", "manual"]), invitationUrl: z.url().optional() }).strict(),
}).strict();

export const CustomerSessionResponseDataSchema = z.object({
  customer: CustomerIdentitySchema,
  csrfToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
  expiresAt: z.iso.datetime(),
});

export const InitialAdminProfileSchema = z.object({
  email: normalizedEmailSchema,
  displayName: z.string().trim().min(1).max(120),
});

export const InitialAdminProvisioningInputSchema = InitialAdminProfileSchema.extend({
  password: AdminPasswordSchema,
});

export const AdminIdentitySchema = z.object({
  id: z.uuid(),
  email: normalizedEmailSchema,
  displayName: z.string(),
  platformRole: z.literal("admin"),
});

export const AdminAuthenticationResultSchema = z.discriminatedUnion("authenticated", [
  z.object({
    authenticated: z.literal(true),
    admin: AdminIdentitySchema,
  }),
  z.object({
    authenticated: z.literal(false),
    code: z.literal("INVALID_CREDENTIALS"),
    message: z.literal("Email or password is incorrect."),
  }),
]);

export const AdminSessionResponseDataSchema = z.object({
  admin: AdminIdentitySchema,
  csrfToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
  expiresAt: z.iso.datetime(),
});

export const AdminLogoutResponseDataSchema = z.object({
  loggedOut: z.literal(true),
});

export type AdminCredentialInput = z.infer<typeof AdminCredentialInputSchema>;
export type CustomerRegistrationInput = z.infer<typeof CustomerRegistrationInputSchema>;
export type CustomerPasswordResetRequest = z.infer<typeof CustomerPasswordResetRequestSchema>;
export type CustomerPasswordResetComplete = z.infer<typeof CustomerPasswordResetCompleteSchema>;
export type CustomerAccountUpdateInput = z.infer<typeof CustomerAccountUpdateInputSchema>;
export type CustomerIdentity = z.infer<typeof CustomerIdentitySchema>;
export type CustomerSessionResponseData = z.infer<typeof CustomerSessionResponseDataSchema>;
export type InitialAdminProfile = z.infer<typeof InitialAdminProfileSchema>;
export type InitialAdminProvisioningInput = z.infer<typeof InitialAdminProvisioningInputSchema>;
export type AdminIdentity = z.infer<typeof AdminIdentitySchema>;
export type AdminAuthenticationResult = z.infer<typeof AdminAuthenticationResultSchema>;
export type AdminSessionResponseData = z.infer<typeof AdminSessionResponseDataSchema>;
