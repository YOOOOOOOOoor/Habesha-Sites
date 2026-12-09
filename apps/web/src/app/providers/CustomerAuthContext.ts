import { createContext, useContext } from "react";
import type { CustomerIdentity, CustomerSessionResponseData } from "@habesha/contracts";

export type CustomerAuthStatus = "loading" | "authenticated" | "unauthenticated" | "error";

export interface CustomerAuthContextValue {
  status: CustomerAuthStatus;
  customer?: CustomerIdentity;
  refresh(): Promise<CustomerAuthStatus>;
  acceptSession(session: CustomerSessionResponseData): void;
  updateIdentity(customer: CustomerIdentity): void;
  clearSession(): void;
}

export const CustomerAuthContext = createContext<CustomerAuthContextValue | undefined>(undefined);

export function useCustomerAuth(): CustomerAuthContextValue {
  const context = useContext(CustomerAuthContext);
  if (!context) throw new Error("useCustomerAuth must be used inside CustomerAuthProvider.");
  return context;
}

export function customerAuthStatusForError(error: unknown): CustomerAuthStatus {
  return error instanceof Error && "status" in error && error.status === 401 ? "unauthenticated" : "error";
}
