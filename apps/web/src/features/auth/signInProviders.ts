import { z } from "zod";
import { apiClient } from "@/lib/apiClient";

export type SignInProviders = { google: boolean };
const ProvidersResponseSchema = z.object({ data: z.object({ google: z.boolean() }) });

/** Which sign-in methods the server offers. Any failure hides the optional ones. */
export async function fetchSignInProviders(signal?: AbortSignal): Promise<SignInProviders> {
  try {
    const response = await apiClient.get("/auth/providers", { signal });
    return ProvidersResponseSchema.parse(response.data).data;
  } catch {
    return { google: false };
  }
}

/** The server route that starts Google sign-in (a full-page navigation, not an API call). */
export function googleSignInStartUrl(intent: "login" | "register"): string {
  const base = (import.meta.env?.VITE_API_BASE_URL || "/api/v1").replace(/\/$/u, "");
  return `${base}/auth/google/start?intent=${intent}`;
}

/** Messages for the ?error= codes the Google callback sends back to /login. */
export const GOOGLE_SIGN_IN_ERRORS: Readonly<Record<string, string>> = {
  google_cancelled: "Google sign-in was cancelled. Choose a Google account to continue, or use your email and password.",
  google_state: "That Google sign-in expired or was started in another tab. Please try again.",
  google_failed: "Google sign-in could not be completed. Please try again, or use your email and password.",
  google_unverified: "Your Google account’s email address isn’t verified yet. Verify it with Google, or sign in with your email and password.",
  google_suspended: "This account is suspended. Contact support if you think this is a mistake.",
  google_not_customer: "This email belongs to an account that can’t sign in with Google here. Use your email and password.",
  google_activation_pending: "This account hasn’t been activated yet. Use the activation link in your invitation email to set a password first.",
  google_already_linked: "This account is already linked to a different Google account. Sign in with that Google account, or with your email and password.",
  google_unavailable: "Google sign-in isn’t available right now. Use your email and password.",
};

export function googleSignInErrorMessage(search: string): string | undefined {
  const code = new URLSearchParams(search).get("error");
  return code ? GOOGLE_SIGN_IN_ERRORS[code] ?? GOOGLE_SIGN_IN_ERRORS.google_failed : undefined;
}

/**
 * Navigation state (a chosen template, website type or invitation) survives the trip to Google and back
 * in sessionStorage, so Google sign-up continues to the same onboarding as email sign-up.
 */
const RETURN_STATE_KEY = "ethio-sites:sign-in-return-state";

export function storeSignInReturnState(state: unknown): void {
  try {
    if (state === null || state === undefined) sessionStorage.removeItem(RETURN_STATE_KEY);
    else sessionStorage.setItem(RETURN_STATE_KEY, JSON.stringify(state));
  } catch { /* storage unavailable: the customer continues without the saved choice */ }
}

export function readSignInReturnState(): unknown {
  try {
    const value = sessionStorage.getItem(RETURN_STATE_KEY);
    return value ? JSON.parse(value) as unknown : undefined;
  } catch { return undefined; }
}

export function clearSignInReturnState(): void {
  try { sessionStorage.removeItem(RETURN_STATE_KEY); } catch { /* nothing to clear */ }
}
