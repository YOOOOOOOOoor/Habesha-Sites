import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { CheckCircle2, Coffee, Users } from "lucide-react";
import { ApiError, apiClient } from "@/lib/apiClient";
import { acceptTeamInvitation } from "@/features/customer/teamApi";
import { useCustomerAuth } from "@/app/providers/CustomerAuthContext";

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
  const accept=async()=>{if(!token)return;setBusy(true);setError(undefined);try{const result=await acceptTeamInvitation(token);setAccepted({websiteName:result.websiteName,role:result.role});}catch(cause){setError(cause instanceof ApiError&&cause.code==="TEAM_INVITATION_INVALID"?"This invitation is invalid, expired, revoked, or intended for a different email address.":cause instanceof ApiError?cause.message:"The invitation could not be accepted. Try again.");}finally{setBusy(false);}};
  const switchAccount=async()=>{setBusy(true);setError(undefined);try{await apiClient.post("/customer/logout");auth.clearSession();navigate("/customer/login",{replace:true,state:{invitationToken:token}});}catch{setError("Sign out could not be completed. Try again.");}finally{setBusy(false);}};
  const authState={invitationToken:token};
  return <main className="platform-auth min-h-screen bg-background px-5 py-12 text-foreground sm:py-20"><div className="mx-auto max-w-xl">
    <Link aria-label="Habesha Sites home" className="inline-flex items-center gap-3 font-semibold" to="/"><span className="flex size-10 items-center justify-center rounded-xl bg-[#e7efe8] text-[#176b4e]"><Coffee size={20}/></span>Habesha Sites</Link>
    <section className="mt-10 rounded-[28px] border border-[#e5e6dc] bg-white p-7 shadow-sm sm:p-10">
      {accepted?<><span className="flex size-12 items-center justify-center rounded-2xl bg-[#e7efe8] text-[#176b4e]"><CheckCircle2/></span><h1 className="mt-5 text-3xl font-semibold">You’re on the team</h1><p className="mt-3 text-[#637067]">You now have {accepted.role} access to {accepted.websiteName}.</p><Link className="mt-7 inline-flex rounded-full bg-[#176b4e] px-5 py-3 text-sm font-semibold text-white" to="/customer/dashboard">Go to your dashboard</Link></>
      :<><span className="flex size-12 items-center justify-center rounded-2xl bg-[#e7efe8] text-[#176b4e]"><Users/></span><h1 className="mt-5 text-3xl font-semibold">Join a website team</h1><p className="mt-3 text-sm leading-6 text-[#637067]">Accept the invitation using the customer account that matches the email address it was sent to.</p>
        {loading?<p className="mt-6 text-sm text-[#68746b]" role="status">Checking your account…</p>:!token?<p className="mt-6 rounded-xl bg-rose-50 p-4 text-sm text-rose-800" role="alert">This invitation link is incomplete. Ask the website owner to share a current link.</p>:auth.status!=="authenticated"?<div className="mt-7 flex flex-col gap-3 sm:flex-row"><Link className="rounded-full bg-[#176b4e] px-5 py-3 text-center text-sm font-semibold text-white" state={authState} to="/customer/login">Sign in to accept</Link><Link className="rounded-full border border-[#d8ded5] px-5 py-3 text-center text-sm font-semibold text-[#405449]" state={authState} to="/customer/register">Create an account</Link></div>:<button className="mt-7 rounded-full bg-[#176b4e] px-5 py-3 text-sm font-semibold text-white disabled:opacity-60" disabled={busy} onClick={()=>void accept()} type="button">{busy?"Accepting…":"Accept invitation"}</button>}
        {error&&<div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800" role="alert"><p>{error}</p>{error.includes("different email")&&auth.status==="authenticated"&&<button className="mt-3 font-semibold underline disabled:opacity-50" disabled={busy} onClick={()=>void switchAccount()} type="button">Sign out and use the invited email</button>}</div>}
      </>}
    </section>
  </div></main>;
}
