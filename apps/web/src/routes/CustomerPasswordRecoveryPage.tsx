import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { ApiError } from "@/lib/apiClient";
import { requestCustomerPasswordReset, resetCustomerPassword } from "@/features/customer/customerApi";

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
    <section className="mx-auto max-w-md rounded-[26px] border border-[#e5e6dc] bg-white p-7 shadow-[0_24px_60px_-44px_rgba(30,54,39,.35)] sm:p-9">
      <Link className="text-sm font-medium text-[#176b4e] hover:underline" to="/customer/login">← Customer sign in</Link>
      <h1 className="mt-6 text-3xl font-semibold tracking-[-0.04em]">{mode === "request" ? "Reset your password" : "Choose a new password"}</h1>
      <p className="mt-3 text-sm leading-6 text-[#69746c]">{mode === "request" ? "Enter the email for your customer account. If it matches, we’ll send a one-time reset link." : "Reset links expire after 20 minutes and can be used only once."}</p>
      <form className="mt-7 space-y-5" noValidate onSubmit={(event) => void submit(event)}>
        {mode === "request" ? <label className="block space-y-2 text-sm font-semibold">Email address<input autoComplete="email" className="w-full rounded-xl border border-[#dfe4dc] bg-[#fffefa] px-4 py-3 font-normal outline-none focus:border-[#57916d] focus:ring-4 focus:ring-[#176b4e]/10" maxLength={254} onChange={(event) => setEmail(event.target.value)} required type="email" value={email} /></label> : <>
          <label className="block space-y-2 text-sm font-semibold">New password<input autoComplete="new-password" className="w-full rounded-xl border border-[#dfe4dc] bg-[#fffefa] px-4 py-3 font-normal outline-none focus:border-[#57916d]" maxLength={128} minLength={12} onChange={(event) => setPassword(event.target.value)} required type="password" value={password} /><span className="block text-xs font-normal text-[#849087]">Use 12–128 characters.</span></label>
          <label className="block space-y-2 text-sm font-semibold">Confirm password<input autoComplete="new-password" className="w-full rounded-xl border border-[#dfe4dc] bg-[#fffefa] px-4 py-3 font-normal outline-none focus:border-[#57916d]" maxLength={128} onChange={(event) => setConfirmPassword(event.target.value)} required type="password" value={confirmPassword} /></label>
        </>}
        {message && <p className="rounded-xl bg-[#edf5ee] px-4 py-3 text-sm text-[#28724f]" role="status">{message}</p>}
        {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{error}</p>}
        <button className="w-full rounded-full bg-[#176b4e] px-5 py-3 text-sm font-semibold text-white disabled:cursor-wait disabled:opacity-60" disabled={busy} type="submit">{busy ? "Please wait…" : mode === "request" ? "Send reset link" : "Update password"}</button>
      </form>
      {mode === "reset" && message && <Link className="mt-5 block text-center text-sm font-semibold text-[#176b4e] hover:underline" to="/customer/login">Sign in</Link>}
    </section>
  </main>;
}
