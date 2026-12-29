import { useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router";
import { failureKind, failureMessage, notify, reportFormErrors } from "@/lib/notify";
import { requestCustomerPasswordReset, resetCustomerPassword } from "@/features/customer/customerApi";
import { ArrowRight } from "lucide-react";
import { AuthFrame } from "@/features/auth/AuthFrame";
import { PasswordField, SubmitButton, TextField } from "@/features/auth/authUi";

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
  const emailRef = useRef<HTMLInputElement | null>(null);
  const passwordRef = useRef<HTMLInputElement | null>(null);
  const confirmRef = useRef<HTMLInputElement | null>(null);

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

  const requesting = mode === "request";
  const title = message ? (requesting ? "Check your inbox." : "Password updated.") : requesting ? "Forgot password?" : "Choose a password.";
  const lead = message ?? (requesting
    ? "Enter the email for your customer account. If it matches, we’ll send a one-time reset link."
    : "Reset links expire after 20 minutes and can be used only once.");
  return (
    <AuthFrame action={<Link className="au-link" to="/login">Sign in</Link>} labelledBy="recovery-heading">
      <h1 className="au-title" id="recovery-heading">{title}</h1>
      <p className="au-lead" role="status">{lead}</p>
      {message ? (
        <div className="au-stack"><Link className="au-submit" to="/login">{requesting ? "Return to sign in" : "Sign in"}<ArrowRight aria-hidden="true" focusable="false" /></Link></div>
      ) : (
        <form aria-busy={busy} className="au-form au-stack" noValidate onSubmit={(event) => void submit(event)} ref={formRef}>
          {requesting
            ? <TextField autoComplete="email" error={fieldErrors.email} id="recovery-email" inputMode="email" inputRef={(element) => { emailRef.current = element; }} label="Email address" maxLength={254} onChange={setEmail} type="email" value={email} />
            : <>
              <PasswordField autoComplete="new-password" error={fieldErrors.password} hint="Use 12–128 characters." id="recovery-password" inputRef={(element) => { passwordRef.current = element; }} label="New password" maxLength={128} minLength={12} onChange={setPassword} value={password} />
              <PasswordField autoComplete="new-password" error={fieldErrors.confirmPassword} id="recovery-confirm" inputRef={(element) => { confirmRef.current = element; }} label="Confirm password" maxLength={128} onChange={setConfirmPassword} value={confirmPassword} />
            </>}
          <SubmitButton busy={busy} busyLabel="Please wait…">{requesting ? "Send reset link" : "Update password"}<ArrowRight aria-hidden="true" focusable="false" /></SubmitButton>
        </form>
      )}
      {requesting && <p className="au-switch">{message
        ? <button onClick={() => setMessage(undefined)} type="button">Try a different email</button>
        : <Link to="/login">← Back to sign in</Link>}</p>}
    </AuthFrame>
  );
}
