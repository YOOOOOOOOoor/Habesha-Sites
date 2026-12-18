import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { AdminCredentialInputSchema } from "@habesha/contracts";
import { ApiError } from "@/lib/apiClient";
import { useAuth } from "@/app/providers/AuthProvider";

export function AdminLoginPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (auth.status === "loading") void auth.refresh();
  }, [auth.status, auth.refresh]);

  if (auth.status === "authenticated") return <Navigate to="/admin" replace />;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(undefined);
    const parsed = AdminCredentialInputSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError("Enter a valid email address and password.");
      return;
    }

    setBusy(true);
    try {
      await auth.login(parsed.data.email, parsed.data.password);
      const from = (location.state as { from?: unknown } | null)?.from;
      navigate(typeof from === "string" && from.startsWith("/admin") ? from : "/admin", { replace: true });
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "LOGIN_RATE_LIMITED") {
        setError("Too many attempts. Try again in a few minutes.");
      } else if (cause instanceof ApiError && cause.status === 401) {
        setError("Email or password is incorrect.");
      } else if (cause instanceof ApiError && cause.status === 400) {
        setError("Enter a valid email address and password.");
      } else {
        setError("Sign-in could not be completed. Please try again.");
      }
    } finally {
      setBusy(false);
      setPassword("");
    }
  };

  return (
    <section className="mx-auto flex min-h-[80vh] w-full max-w-md flex-col justify-center px-6 py-12">
      <Link className="text-sm text-muted-foreground hover:text-foreground" to="/">← Ethio Sites</Link>
      <div className="mt-8 rounded-card border border-border bg-card p-8 shadow-raised">
        <p className="text-sm font-medium text-primary">Platform administration</p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Sign in</h1>
        <form className="mt-7 space-y-5" onSubmit={(event) => void onSubmit(event)}>
          <label className="block space-y-2 text-sm font-medium">
            Email address
            <input
              autoComplete="username"
              className="w-full rounded-lg border border-input bg-card px-3 py-2.5 font-normal text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-ring"
              maxLength={254}
              name="email"
              onChange={(event) => setEmail(event.target.value)}
              required
              inputMode="email"
              type="text"
              value={email}
            />
          </label>
          <label className="block space-y-2 text-sm font-medium">
            Password
            <input
              autoComplete="current-password"
              className="w-full rounded-lg border border-input bg-card px-3 py-2.5 font-normal text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-ring"
              maxLength={256}
              name="password"
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>
          {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
          {auth.status === "error" && <p className="text-sm text-destructive" role="status">{auth.error}</p>}
          <button
            className="w-full rounded-lg bg-primary px-4 py-2.5 font-medium text-primary-foreground disabled:opacity-60"
            disabled={busy || auth.status === "loading"}
            type="submit"
          >
            {busy ? "Signing in…" : "Sign in"}
          </button>
        </form>
      </div>
    </section>
  );
}
