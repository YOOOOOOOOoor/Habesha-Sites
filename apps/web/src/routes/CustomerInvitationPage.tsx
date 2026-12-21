import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { CheckCircle2, Users } from "lucide-react";
import { ApiError, apiClient } from "@/lib/apiClient";
import { notify } from "@/lib/notify";
import { acceptTeamInvitation } from "@/features/customer/teamApi";
import { useCustomerAuth } from "@/app/providers/CustomerAuthContext";
import { PortalBrandMark } from "@/components/PortalHeaderFrame";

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
  return <main className="platform-auth min-h-screen bg-background px-5 py-12 text-foreground sm:py-20"><div className="mx-auto max-w-xl">
    <Link aria-label="Ethio Sites home" className="inline-flex items-center gap-3 text-[15px] font-semibold" to="/"><PortalBrandMark/>Ethio Sites</Link>
    <section className="mt-8 rounded-card border border-border bg-card p-6 shadow-raised sm:p-8">
      {accepted?<><span className="flex size-11 items-center justify-center rounded-control bg-brass-soft text-brass-strong"><CheckCircle2/></span><h1 className="mt-4 text-2xl font-semibold tracking-[-0.02em]">You’re on the team</h1><p className="mt-3 text-muted-foreground">You now have {accepted.role} access to {accepted.websiteName}.</p><Link className="mt-7 inline-flex inline-flex min-h-11 items-center justify-center gap-2 rounded-control border border-primary bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" to="/customer/dashboard">Go to your dashboard</Link></>
      :<><span className="flex size-11 items-center justify-center rounded-control bg-brass-soft text-brass-strong"><Users/></span><h1 className="mt-4 text-2xl font-semibold tracking-[-0.02em]">Join a website team</h1><p className="mt-3 text-sm leading-6 text-muted-foreground">Accept the invitation using the customer account that matches the email address it was sent to.</p>
        {loading?<p className="mt-6 text-sm text-muted-foreground" role="status">Checking your account…</p>:!token?<p className="mt-6 rounded-control border border-danger/30 bg-danger-soft p-3 text-sm text-danger" role="alert">This invitation link is incomplete. Ask the website owner to share a current link.</p>:auth.status!=="authenticated"?<div className="mt-7 flex flex-col gap-3 sm:flex-row"><Link className="inline-flex min-h-11 items-center justify-center gap-2 rounded-control border border-primary bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring text-center" state={authState} to="/login">Sign in to accept</Link><Link className="inline-flex min-h-11 items-center justify-center rounded-control border border-border-strong bg-card px-5 text-sm font-semibold text-foreground shadow-raised transition-colors hover:bg-surface-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring text-center" state={authState} to="/register">Create an account</Link></div>:<button className="mt-7 inline-flex min-h-11 items-center justify-center gap-2 rounded-control border border-primary bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60" disabled={busy} onClick={()=>void accept()} type="button">{busy?"Accepting…":"Accept invitation"}</button>}
        {error&&<div className="mt-4 rounded-control border border-danger/30 bg-danger-soft p-3 text-sm text-danger" role="alert"><p>{error}</p>{error.includes("different email")&&auth.status==="authenticated"&&<button className="mt-3 font-semibold underline disabled:opacity-50" disabled={busy} onClick={()=>void switchAccount()} type="button">Sign out and use the invited email</button>}</div>}
      </>}
    </section>
  </div></main>;
}
