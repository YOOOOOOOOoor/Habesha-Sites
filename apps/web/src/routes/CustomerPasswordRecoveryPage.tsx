import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { ApiError } from "@/lib/apiClient";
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
  const [error, setError] = useState<string>();

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError(undefined); setMessage(undefined);
    try {
      if (mode === "request") {
        await requestCustomerPasswordReset(email);
        setMessage("If an active customer account matches that email, reset instructions will be sent.");
      } else {
        if (!token) { setError("This reset link is invalid or expired. Request another link."); return; }
        if (password !== confirmPassword) { setError("The passwords do not match."); return; }
        await resetCustomerPassword(token, password);
        setMessage("Your password has been updated. You can now sign in.");
      }
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "The request could not be completed. Please try again.");
    } finally { setBusy(false); }
  };

  return <main className="platform-auth min-h-screen bg-background px-5 py-14 text-foreground sm:px-8">
    <section className="mx-auto max-w-md rounded-card border border-border bg-card p-6 shadow-raised sm:p-8">
      <Link className="text-sm font-medium text-primary hover:underline" to="/customer/login">← Customer sign in</Link>
      <h1 className="mt-5 text-2xl font-semibold tracking-[-0.02em]">{mode === "request" ? "Reset your password" : "Choose a new password"}</h1>
      <p className="mt-3 text-sm leading-6 text-muted-foreground">{mode === "request" ? "Enter the email for your customer account. If it matches, we’ll send a one-time reset link." : "Reset links expire after 20 minutes and can be used only once."}</p>
      <form className="mt-6 space-y-4" noValidate onSubmit={(event) => void submit(event)}>
        {mode === "request" ? <label className="block text-[13px] font-medium text-foreground">Email address<input autoComplete="email" className="mt-1.5 block min-h-11 w-full rounded-control border border-border-strong bg-card px-3 text-sm font-normal text-foreground shadow-raised outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25" maxLength={254} onChange={(event) => setEmail(event.target.value)} required type="email" value={email} /></label> : <>
          <label className="block text-[13px] font-medium text-foreground">New password<input autoComplete="new-password" className="mt-1.5 block min-h-11 w-full rounded-control border border-border-strong bg-card px-3 text-sm font-normal text-foreground shadow-raised outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25" maxLength={128} minLength={12} onChange={(event) => setPassword(event.target.value)} required type="password" value={password} /><span className="mt-1.5 block text-xs font-normal text-muted-foreground">Use 12–128 characters.</span></label>
          <label className="block text-[13px] font-medium text-foreground">Confirm password<input autoComplete="new-password" className="mt-1.5 block min-h-11 w-full rounded-control border border-border-strong bg-card px-3 text-sm font-normal text-foreground shadow-raised outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25" maxLength={128} onChange={(event) => setConfirmPassword(event.target.value)} required type="password" value={confirmPassword} /></label>
        </>}
        {message && <p className="rounded-control border border-success/30 bg-success-soft px-3 py-2.5 text-sm text-success" role="status">{message}</p>}
        {error && <p className="rounded-control border border-danger/30 bg-danger-soft px-3 py-2.5 text-sm text-danger" role="alert">{error}</p>}
        <button className={buttonClassName({ size: "lg", className: "w-full disabled:cursor-wait" })} disabled={busy} type="submit">{busy ? "Please wait…" : mode === "request" ? "Send reset link" : "Update password"}</button>
      </form>
      {mode === "reset" && message && <Link className="mt-5 block text-center text-sm font-semibold text-primary hover:underline" to="/customer/login">Sign in</Link>}
    </section>
  </main>;
}
