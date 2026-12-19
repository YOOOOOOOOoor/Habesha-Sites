import { createContext, useCallback, useContext, useMemo, useState, type PropsWithChildren } from "react";
import {
  AdminCredentialInputSchema,
  AdminSessionResponseDataSchema,
  type AdminIdentity,
} from "@habesha/contracts";
import { ApiError, apiClient, setApiCsrfToken } from "@/lib/apiClient";

type AuthStatus = "loading" | "authenticated" | "unauthenticated" | "error";

export interface AuthContextValue {
  status: AuthStatus;
  admin?: AdminIdentity;
  error?: string;
  login(email: string, password: string): Promise<void>;
  logout(): Promise<void>;
  refresh(): Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function parseSessionResponse(value: unknown) {
  const response = value as { data?: unknown };
  return AdminSessionResponseDataSchema.parse(response.data);
}

export function AuthProvider({ children }: PropsWithChildren) {
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [admin, setAdmin] = useState<AdminIdentity>();
  const [error, setError] = useState<string>();

  const refresh = useCallback(async () => {
    setStatus("loading");
    setError(undefined);
    try {
      const response = await apiClient.get("/auth/me");
      const session = parseSessionResponse(response.data);
      setApiCsrfToken(session.csrfToken);
      setAdmin(session.admin);
      setStatus("authenticated");
    } catch (cause) {
      setApiCsrfToken(undefined);
      setAdmin(undefined);
      // 403: signed in, but not as an administrator (for example a customer); the admin area stays hidden.
      if (cause instanceof ApiError && (cause.status === 401 || cause.status === 403)) {
        setStatus("unauthenticated");
      } else {
        setStatus("error");
        setError(cause instanceof Error ? cause.message : "Could not verify your session.");
      }
    }
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const credentials = AdminCredentialInputSchema.parse({ email, password });
    const response = await apiClient.post("/auth/login", credentials);
    const session = parseSessionResponse(response.data);
    setApiCsrfToken(session.csrfToken);
    setAdmin(session.admin);
    setError(undefined);
    setStatus("authenticated");
  }, []);

  const logout = useCallback(async () => {
    await apiClient.post("/auth/logout");
    setApiCsrfToken(undefined);
    setAdmin(undefined);
    setError(undefined);
    setStatus("unauthenticated");
  }, []);

  const value = useMemo(() => ({ status, admin, error, login, logout, refresh }), [status, admin, error, login, logout, refresh]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider.");
  return context;
}
