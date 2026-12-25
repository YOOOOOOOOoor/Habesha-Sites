import { useState, type FormEvent } from "react";
import { apiClient } from "@/lib/apiClient";
import { AuthFrame } from "@/features/auth/AuthFrame";
import { FormAlert, PasswordField, SubmitButton } from "@/features/auth/authUi";

export function CustomerActivationPage() {
  const [token, setToken] = useState(() => typeof window === "undefined" ? "" : new URLSearchParams(window.location.hash.slice(1)).get("token") ?? ""); const [password, setPassword] = useState(""); const [confirm, setConfirm] = useState("");
  const [status, setStatus] = useState<"ready" | "busy" | "success" | "error">("ready"); const [message, setMessage] = useState("");
  const submit = async (e: FormEvent) => { e.preventDefault(); if (password !== confirm) { setMessage("Passwords do not match."); return; } if (password.length < 12) { setMessage("Use at least 12 characters for your password."); return; } setStatus("busy"); try { await apiClient.post("/customer/activate", { token, password }); if (window.location.hash) window.history.replaceState(window.history.state, "", `${window.location.pathname}${window.location.search}`); setStatus("success"); setMessage("Your account is activated. You can now sign in."); } catch (err) { setStatus("error"); setMessage(err instanceof Error ? err.message : "This link is invalid, expired, or already used. Ask your administrator for a replacement."); } };
  return (
    <AuthFrame labelledBy="activation-heading">
      <h1 className="au-title" id="activation-heading">{status === "success" ? "You’re all set." : "Choose a password."}</h1>
      <p className="au-lead" role="status">{status === "success" ? message : "This activates your customer account."}</p>
      <div className="au-stack">
        {status === "success" ? <a className="au-submit" href="/login">Sign in</a>
          : !token ? <FormAlert>Activation link is missing. Ask your administrator to send a replacement.</FormAlert>
          : <form className="au-form" onSubmit={submit}>
            <PasswordField autoComplete="new-password" hint="Use 12–128 characters." id="activation-password" label="New password" maxLength={128} minLength={12} onChange={setPassword} value={password} />
            <PasswordField autoComplete="new-password" id="activation-confirm" label="Confirm password" maxLength={128} minLength={12} onChange={setConfirm} value={confirm} />
            {message && <FormAlert>{message}</FormAlert>}
            <SubmitButton busy={status === "busy"} busyLabel="Activating…">Set password</SubmitButton>
          </form>}
      </div>
    </AuthFrame>
  );
}
