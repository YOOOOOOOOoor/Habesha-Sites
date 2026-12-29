import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { CheckCircle2, Users } from "lucide-react";
import { ApiError, apiClient } from "@/lib/apiClient";
import { notify } from "@/lib/notify";
import { acceptTeamInvitation } from "@/features/customer/teamApi";
import { useCustomerAuth } from "@/app/providers/CustomerAuthContext";
import { AuthFrame } from "@/features/auth/AuthFrame";
import { FormAlert } from "@/features/auth/authUi";

function tokenFromState(state:unknown){
  if(typeof state!=="object"||state===null||!("invitationToken" in state))return undefined;
  const value=state.invitationToken;
  return typeof value==="string"&&/^[A-Za-z0-9_-]{43}$/u.test(value)?value:undefined;
}

export function CustomerInvitationPage(){
  const location=useLocation(),navigate=useNavigate(),auth=useCustomerAuth();
  const [token]=useState(()=>tokenFromState(location.state)??(typeof window!=="undefined"&&/^[A-Za-z0-9_-]{43}$/u.test(window.location.hash.slice(1))?window.location.hash.slice(1):undefined));
  const [loading,setLoading]=useState(auth.status==="loading"),[busy,setBusy]=useState(false),[error,setError]=useState<string>(),[accepted,setAccepted]=useState<{websiteName:string;role:string}>();
  useEffect(()=>{if(typeof window!=="undefined"&&window.location.hash){window.history.replaceState(window.history.state,"",`${window.location.pathname}${window.location.search}`);}},[]);
  useEffect(()=>{let live=true;void auth.refresh().finally(()=>live&&setLoading(false));return()=>{live=false};},[auth.refresh]);
  const accept=async()=>{if(!token)return;setBusy(true);setError(undefined);try{const result=await acceptTeamInvitation(token);setAccepted({websiteName:result.websiteName,role:result.role});}catch(cause){if(cause instanceof ApiError&&cause.code==="TEAM_INVITATION_INVALID")setError("This invitation is invalid, expired, revoked, or intended for a different email address.");else notify.failure(cause,"The invitation could not be accepted. Try again.",{retry:()=>void accept()});}finally{setBusy(false);}};
  const switchAccount=async()=>{setBusy(true);try{await apiClient.post("/customer/logout");auth.clearSession();navigate("/login",{replace:true,state:{invitationToken:token}});}catch(cause){notify.failure(cause,"Sign out could not be completed. Try again.",{retry:()=>void switchAccount()});}finally{setBusy(false);}};
  const authState={invitationToken:token};
  return (
    <AuthFrame labelledBy="invitation-heading">
      <span aria-hidden="true" className="au-icon">{accepted ? <CheckCircle2 size={21} /> : <Users size={21} />}</span>
      <h1 className="au-title" id="invitation-heading">{accepted ? "You’re on the team." : "Join a website team."}</h1>
      {accepted ? <>
        <p className="au-lead">You now have {accepted.role} access to <strong>{accepted.websiteName}</strong>.</p>
        <div className="au-stack"><Link className="au-submit" to="/customer/dashboard">Go to your dashboard</Link></div>
      </> : <>
        <p className="au-lead">Accept the invitation using the customer account that matches the email address it was sent to.</p>
        <div className="au-stack">
          {loading ? <p className="au-hint" role="status">Checking your account…</p>
            : !token ? <FormAlert>This invitation link is incomplete. Ask the website owner to share a current link.</FormAlert>
            : auth.status !== "authenticated" ? <>
              <Link className="au-submit" state={authState} to="/login">Sign in to accept</Link>
              <Link className="au-submit au-submit-secondary" state={authState} to="/register">Create an account</Link>
            </>
            : <button className="au-submit" disabled={busy} onClick={() => void accept()} type="button">{busy ? "Accepting…" : "Accept invitation"}</button>}
          {error && <FormAlert>{error}{error.includes("different email") && auth.status === "authenticated" && <><br /><button disabled={busy} onClick={() => void switchAccount()} type="button">Sign out and use the invited email</button></>}</FormAlert>}
        </div>
      </>}
    </AuthFrame>
  );
}
