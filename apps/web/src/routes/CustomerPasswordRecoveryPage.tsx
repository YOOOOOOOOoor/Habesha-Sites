import { useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { failureKind, failureMessage, notify, reportFormErrors } from "@/lib/notify";
import { requestCustomerPasswordReset, resetCustomerPassword } from "@/features/customer/customerApi";
import { buttonClassName } from "@/components/ui/button";

export function CustomerPasswordRecoveryPage({ mode }: { mode: "request" | "reset" }) {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<{ email?: string; password?: string; confirmPassword?: string }>({});
  const formRef = useRef<HTMLFormElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setFieldErrors({}); setMessage(undefined);
    try {
      if (mode === "request") {
        await requestCustomerPasswordReset(email);
        setMessage("If an active customer account matches that email, reset instructions will be sent.");
      } else {
        if (!token) { notify.error("This reset link is invalid or expired. Request another link."); return; }
        if (password !== confirmPassword) {
          setFieldErrors({ confirmPassword: "The passwords do not match." });
          reportFormErrors([{ element: confirmRef.current, invalid: true }], "The passwords do not match.");
          return;
        }
        await resetCustomerPassword(token, password);
        setMessage("Your password has been updated. You can now sign in.");
      }
    } catch (cause) {
      const fallback = "The request could not be completed. Please try again.";
      notify.failure(cause, fallback, { retry: () => formRef.current?.requestSubmit() });
      // A rejected email or password is marked on the field itself.
      if (failureKind(cause) === "validation") {
        const field = mode === "request" ? "email" : "password";
        setFieldErrors({ [field]: failureMessage(cause, fallback) });
        (mode === "request" ? emailRef : passwordRef).current?.focus();
      }
    } finally { setBusy(false); }
  };

  return <main className="platform-auth min-h-screen bg-background px-5 py-14 text-foreground sm:px-8">
    <section className="mx-auto max-w-md rounded-card border border-border bg-card p-6 shadow-raised sm:p-8">
      <Link className="text-sm font-medium text-primary hover:underline" to="/login">← Customer sign in</Link>
      <h1 className="mt-5 text-2xl font-semibold tracking-[-0.02em]">{mode === "request" ? "Reset your password" : "Choose a new password"}</h1>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">{mode === "request" ? "Enter the email for your customer account. If it matches, we’ll send a one-time reset link." : "Reset links expire after 20 minutes and can be used only once."}</p>
      <form className="mt-6 space-y-4" noValidate onSubmit={(event) => void submit(event)} ref={formRef}>
        {mode === "request" ? <label className="block text-[13px] font-medium text-foreground">Email address<input aria-describedby={fieldErrors.email ? "recovery-email-error" : undefined} aria-invalid={fieldErrors.email ? true : undefined} autoComplete="email" className="mt-1.5 block min-h-11 w-full rounded-control border border-border-strong bg-card px-3 text-sm font-normal text-foreground shadow-raised outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 aria-invalid:border-danger" maxLength={254} onChange={(event) => setEmail(event.target.value)} ref={emailRef} required type="email" value={email} />{fieldErrors.email && <span className="mt-1.5 block text-xs font-medium text-danger" id="recovery-email-error">{fieldErrors.email}</span>}</label> : <>
          <label className="block text-[13px] font-medium text-foreground">New password<input aria-describedby={fieldErrors.password ? "recovery-password-hint recovery-password-error" : "recovery-password-hint"} aria-invalid={fieldErrors.password ? true : undefined} autoComplete="new-password" className="mt-1.5 block min-h-11 w-full rounded-control border border-border-strong bg-card px-3 text-sm font-normal text-foreground shadow-raised outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 aria-invalid:border-danger" maxLength={128} minLength={12} onChange={(event) => setPassword(event.target.value)} ref={passwordRef} required type="password" value={password} /><span className="mt-1.5 block text-xs font-normal text-muted-foreground" id="recovery-password-hint">Use 12–128 characters.</span>{fieldErrors.password && <span className="mt-1.5 block text-xs font-medium text-danger" id="recovery-password-error">{fieldErrors.password}</span>}</label>
          <label className="block text-[13px] font-medium text-foreground">Confirm password<input aria-describedby={fieldErrors.confirmPassword ? "recovery-confirm-error" : undefined} aria-invalid={fieldErrors.confirmPassword ? true : undefined} autoComplete="new-password" className="mt-1.5 block min-h-11 w-full rounded-control border border-border-strong bg-card px-3 text-sm font-normal text-foreground shadow-raised outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 aria-invalid:border-danger" maxLength={128} onChange={(event) => setConfirmPassword(event.target.value)} ref={confirmRef} required type="password" value={confirmPassword} />{fieldErrors.confirmPassword && <span className="mt-1.5 block text-xs font-medium text-danger" id="recovery-confirm-error">{fieldErrors.confirmPassword}</span>}</label>
        </>}
        {message && <p className="rounded-control border border-success/30 bg-success-soft px-3 py-2.5 text-sm text-success" role="status">{message}</p>}
        <button className={buttonClassName({ size: "lg", className: "w-full disabled:cursor-wait" })} disabled={busy} type="submit">{busy ? "Please wait…" : mode === "request" ? "Send reset link" : "Update password"}</button>
      </form>
      {mode === "reset" && message && <Link className="mt-5 block text-center text-sm font-semibold text-primary hover:underline" to="/login">Sign in</Link>}
    </section>
  </main>;
}
