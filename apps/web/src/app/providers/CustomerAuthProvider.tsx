import { useCallback, useEffect, useMemo, useRef, useState, type PropsWithChildren } from "react";
import type { CustomerIdentity, CustomerSessionResponseData } from "@habesha/contracts";
import { fetchCustomerSession } from "@/features/customer/customerApi";
import { setApiCsrfToken } from "@/lib/apiClient";
import { CustomerAuthContext, customerAuthStatusForError, type CustomerAuthContextValue, type CustomerAuthStatus, useCustomerAuth } from "@/app/providers/CustomerAuthContext";

export { useCustomerAuth } from "@/app/providers/CustomerAuthContext";

export function CustomerAuthProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<CustomerAuthStatus>("loading");
  const [customer, setCustomer] = useState<CustomerIdentity>();
  const [expiresAt, setExpiresAt] = useState<number>();
  const refreshInFlight = useRef<Promise<CustomerAuthStatus> | undefined>(undefined);

  const acceptSession = useCallback((session: CustomerSessionResponseData) => {
    setApiCsrfToken(session.csrfToken, "customer");
    setCustomer(session.customer);
    setExpiresAt(Date.parse(session.expiresAt));
    setStatus("authenticated");
  }, []);

  const updateIdentity = useCallback((nextCustomer: CustomerIdentity) => {
    setCustomer(nextCustomer);
  }, []);

  const clearSession = useCallback(() => {
    setApiCsrfToken(undefined, "customer");
    setCustomer(undefined);
    setExpiresAt(undefined);
    setStatus("unauthenticated");
  }, []);

  const refresh = useCallback((): Promise<CustomerAuthStatus> => {
    if (refreshInFlight.current) return refreshInFlight.current;
    const request = fetchCustomerSession().then((session) => {
      acceptSession(session);
      return "authenticated" as const;
    }).catch((error: unknown) => {
      const nextStatus = customerAuthStatusForError(error);
      if (nextStatus === "unauthenticated") clearSession();
      else setStatus("error");
      return nextStatus;
    }).finally(() => {
      refreshInFlight.current = undefined;
    });
    refreshInFlight.current = request;
    return request;
  }, [acceptSession, clearSession]);

  useEffect(() => {
    if (status !== "authenticated" || expiresAt === undefined) return;
    const timeout = window.setTimeout(() => { void refresh(); }, Math.max(0, Math.min(expiresAt - Date.now(), 2_147_000_000)));
    return () => window.clearTimeout(timeout);
  }, [expiresAt, refresh, status]);

  const value = useMemo(() => ({ status, customer, refresh, acceptSession, updateIdentity, clearSession }), [status, customer, refresh, acceptSession, updateIdentity, clearSession]);
  return <CustomerAuthContext.Provider value={value}>{children}</CustomerAuthContext.Provider>;
}
