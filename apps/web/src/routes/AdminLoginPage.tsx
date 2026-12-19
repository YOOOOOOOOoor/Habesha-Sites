import { useEffect, useRef, useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { AdminCredentialInputSchema } from "@habesha/contracts";
import { ApiError } from "@/lib/apiClient";
import { useAuth } from "@/app/providers/AuthProvider";
import { FormAlert, PasswordField, SubmitButton, TextField } from "@/features/auth/authUi";
import "@/styles/authPages.css";

/** Administrator sign-in at /gentesyor/login: email and password only, nothing public links here. */
export function AdminLoginPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string }>({});
  const emailInput = useRef<HTMLInputElement | null>(null);
  const passwordInput = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (auth.status === "loading") void auth.refresh();
  }, [auth.status, auth.refresh]);

  if (auth.status === "authenticated") return <Navigate to="/admin" replace />;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(undefined);
    const errors = {
      ...(!email.trim() ? { email: "Enter your email address." } : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email.trim()) ? { email: "Enter a valid email address." } : {}),
      ...(!password ? { password: "Enter your password." } : {}),
    };
    setFieldErrors(errors);
    if (errors.email) { emailInput.current?.focus(); return; }
    if (errors.password) { passwordInput.current?.focus(); return; }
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
      if (cause instanceof ApiError && cause.code === "LOGIN_RATE_LIMITED") setError("Too many attempts. Try again in a few minutes.");
      else if (cause instanceof ApiError && cause.status === 401) setError("Email or password is incorrect.");
      else if (cause instanceof ApiError && cause.status === 400) setError("Enter a valid email address and password.");
      else setError("Sign-in could not be completed. Please try again.");
    } finally {
      setBusy(false);
      setPassword("");
    }
  };

  return (
    <div className="au-page au-admin">
      <title>Sign in — Administration</title>
      <meta content="noindex, nofollow" name="robots" />
      <section aria-labelledby="admin-login-heading" className="au-panel">
        <p className="au-admin-name">Ethio Sites administration</p>
        <h1 className="au-title" id="admin-login-heading">Sign in</h1>
        <div className="au-card">
          <form aria-busy={busy} className="au-form" noValidate onSubmit={(event) => void onSubmit(event)}>
            <TextField autoComplete="username" error={fieldErrors.email} id="admin-email" inputMode="email" inputRef={(element) => { emailInput.current = element; }} label="Email address" maxLength={254} onChange={(value) => { setEmail(value); setFieldErrors(({ email: _cleared, ...rest }) => rest); }} type="email" value={email} />
            <PasswordField autoComplete="current-password" error={fieldErrors.password} id="admin-password" inputRef={(element) => { passwordInput.current = element; }} label="Password" maxLength={256} onChange={(value) => { setPassword(value); setFieldErrors(({ password: _cleared, ...rest }) => rest); }} value={password} />
            {error && <FormAlert>{error}</FormAlert>}
            {auth.status === "error" && <FormAlert tone="info">{auth.error}</FormAlert>}
            <SubmitButton busy={busy || auth.status === "loading"} busyLabel={busy ? "Signing in…" : "Checking your session…"}>Sign in</SubmitButton>
          </form>
        </div>
      </section>
    </div>
  );
}
