import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { ShieldCheck } from "lucide-react";
import { ApiError, apiClient } from "@/lib/apiClient";
import { notify, reportFormErrors } from "@/lib/notify";
import { acceptOwnerInvitationAsExistingCustomer, acceptOwnerInvitationAsNewCustomer, inspectOwnerInvitation } from "@/features/customer/ownerInvitationApi";
import { useCustomerAuth } from "@/app/providers/CustomerAuthContext";
import { AuthFrame } from "@/features/auth/AuthFrame";
import { FormAlert, PasswordField, SubmitButton, TextField } from "@/features/auth/authUi";
import { AdminPasswordSchema } from "@habesha/contracts";

function stateToken(state:unknown){if(typeof state!=="object"||state===null||!("primaryOwnerInvitationToken" in state))return undefined;const token=state.primaryOwnerInvitationToken;return typeof token==="string"&&/^[A-Za-z0-9_-]{43}$/u.test(token)?token:undefined;}

export function CustomerOwnerInvitationPage(){
  const location=useLocation(),navigate=useNavigate(),auth=useCustomerAuth();
  const [token]=useState(()=>stateToken(location.state)??(typeof window!=="undefined"&&/^[A-Za-z0-9_-]{43}$/u.test(window.location.hash.slice(1))?window.location.hash.slice(1):undefined));
  const [invitation,setInvitation]=useState<Awaited<ReturnType<typeof inspectOwnerInvitation>>>();
  const [password,setPassword]=useState("");const [confirmPassword,setConfirmPassword]=useState("");
  const [loading,setLoading]=useState(true);const [busy,setBusy]=useState(false);const [error,setError]=useState("");
  const [fieldErrors,setFieldErrors]=useState<{password?:string;confirmPassword?:string}>({});const passwordRef=useRef<HTMLInputElement|null>(null);const confirmRef=useRef<HTMLInputElement|null>(null);
  useEffect(()=>{if(typeof window!=="undefined"&&window.location.hash)window.history.replaceState(window.history.state,"",`${window.location.pathname}${window.location.search}`);},[]);
  useEffect(()=>{let live=true;void Promise.all([inspectOwnerInvitation(token??""),auth.refresh()]).then(([data])=>{if(live)setInvitation(data);}).catch(cause=>{if(live)setError(cause instanceof ApiError?cause.message:"The invitation could not be loaded. Ask the administrator to send a new link.");}).finally(()=>live&&setLoading(false));return()=>{live=false;};},[token,auth.refresh]);
  const acceptExisting=async()=>{if(!token)return;setBusy(true);try{await acceptOwnerInvitationAsExistingCustomer(token);navigate("/customer/dashboard",{replace:true});}catch(cause){notify.failure(cause,"The invitation could not be accepted. Try again.",{retry:()=>void acceptExisting()});}finally{setBusy(false);}};
  const acceptNew=async(event:FormEvent<HTMLFormElement>)=>{event.preventDefault();if(!token)return;const valid=AdminPasswordSchema.safeParse(password);const errors=!valid.success?{password:"Use a password with 12–128 characters."}:password!==confirmPassword?{confirmPassword:"The passwords do not match."}:{};setFieldErrors(errors);if(reportFormErrors([{element:passwordRef.current,invalid:Boolean(errors.password)},{element:confirmRef.current,invalid:Boolean(errors.confirmPassword)}],errors.password??errors.confirmPassword))return;setBusy(true);try{const result=await acceptOwnerInvitationAsNewCustomer({token,password,confirmPassword});auth.acceptSession(result.session);navigate("/customer/dashboard",{replace:true});}catch(cause){if(cause instanceof ApiError&&cause.code==="OWNER_INVITATION_ACCOUNT_EXISTS")notify.error("An account now exists for this email. Sign in with that account to accept the invitation.");else notify.failure(cause,"The invitation could not be accepted. Try again.");}finally{setBusy(false);setPassword("");setConfirmPassword("");}};
  const signOut=async()=>{setBusy(true);try{await apiClient.post("/customer/logout");auth.clearSession();}catch(cause){notify.failure(cause,"Sign out could not be completed. Try again.",{retry:()=>void signOut()});}finally{setBusy(false);}};
  const primaryState={primaryOwnerInvitationToken:token,primaryOwnerInvitationEmail:invitation?.email};
  return (
    <AuthFrame labelledBy="owner-invitation-heading">
      <span aria-hidden="true" className="au-icon"><ShieldCheck size={21} /></span>
      <h1 className="au-title" id="owner-invitation-heading">Set up your account.</h1>
      {invitation && token && !loading && <p className="au-lead">You have been invited to set up your customer account and own <strong>{invitation.websiteName}</strong>.</p>}
      <div className="au-stack">
        {loading ? <p className="au-hint" role="status">Checking this invitation…</p>
          : !token ? <FormAlert>This invitation link is incomplete. Ask the administrator to send a new link.</FormAlert>
          : !invitation ? <FormAlert>{error || "This invitation is invalid, expired, revoked, or already used. Ask the administrator for help."}</FormAlert>
          : <>
            <div className="au-identity"><strong>{invitation.displayName}</strong>{invitation.email}<br />Expires {new Date(invitation.expiresAt).toLocaleDateString()}</div>
            {auth.status === "authenticated" && auth.customer?.email === invitation.email
              ? <button className="au-submit" disabled={busy} onClick={() => void acceptExisting()} type="button">{busy ? "Accepting…" : "Accept invitation"}</button>
              : auth.status === "authenticated" ? <>
                <FormAlert tone="info">You are signed in as {auth.customer?.email}. This invitation was sent to {invitation.email}.</FormAlert>
                <button className="au-submit au-submit-secondary" disabled={busy} onClick={() => void signOut()} type="button">Sign out to use the invited account</button>
              </>
              : invitation.accountExists ? <>
                <p className="au-hint">Sign in to the existing customer account for this email. The invitation will not change its password or profile.</p>
                <Link className="au-submit" state={primaryState} to="/login">Sign in to accept</Link>
              </>
              : <form className="au-form" onSubmit={(event) => void acceptNew(event)}>
                <TextField autoComplete="name" id="owner-name" label="Full name" maxLength={200} onChange={() => undefined} readOnly value={invitation.displayName} />
                <TextField autoComplete="username" id="owner-email" label="Email address" maxLength={254} onChange={() => undefined} type="email" readOnly value={invitation.email} />
                <PasswordField autoComplete="new-password" error={fieldErrors.password} hint="Use 12–128 characters." id="owner-password" inputRef={(element) => { passwordRef.current = element; }} label="Create password" maxLength={128} minLength={12} onChange={(value) => { setPassword(value); setFieldErrors(({ password: _cleared, ...rest }) => rest); }} value={password} />
                <PasswordField autoComplete="new-password" error={fieldErrors.confirmPassword} id="owner-confirm" inputRef={(element) => { confirmRef.current = element; }} label="Confirm password" maxLength={128} onChange={(value) => { setConfirmPassword(value); setFieldErrors(({ confirmPassword: _cleared, ...rest }) => rest); }} value={confirmPassword} />
                <SubmitButton busy={busy} busyLabel="Creating account…">Create account and accept</SubmitButton>
              </form>}
          </>}
      </div>
    </AuthFrame>
  );
}
