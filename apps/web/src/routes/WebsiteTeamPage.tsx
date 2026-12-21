import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { ArrowLeft, Copy, Crown, Eye, MailPlus, Pencil, RefreshCw, Users } from "lucide-react";
import type { TeamInvitation, TeamMember } from "@habesha/contracts";
import { ApiError } from "@/lib/apiClient";
import { notify } from "@/lib/notify";
import { createWebsiteInvitation, fetchWebsiteInvitationLink, fetchWebsiteInvitations, fetchWebsiteTeam, removeWebsiteMember, replaceWebsiteInvitation, revokeWebsiteInvitation, updateWebsiteMemberRole } from "@/features/customer/teamApi";
import { copyTeamInvitationLink, invitationCountdown } from "@/features/customer/teamInvitationPresentation";
import { CustomerPortalAvatar, CustomerPortalButton, CustomerPortalCard, CustomerPortalCardHead, CustomerPortalPageHeader, CustomerPortalState, CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";
import { alertClassName } from "@/components/ui/alert";
import { buttonClassName } from "@/components/ui/button";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { CustomerSelect } from "@/components/CustomerSelect";

type Capacity = { limit: number | null; members: number; pendingInvitations: number; used: number; available: number | null };
type RequestFailure = { message: string; requestId?: string };
function invitationStatus(status: TeamInvitation["status"], expiresAt: string) { return status === "pending" && Date.parse(expiresAt) <= Date.now() ? "expired" : status; }
function requestFailure(cause: unknown, fallback: string): RequestFailure { return { message: cause instanceof Error ? cause.message : fallback, ...(cause instanceof ApiError && cause.requestId ? { requestId: cause.requestId } : {}) }; }
/** A red toast for a failed team action, keeping the request ID support may ask for. */
function notifyTeamFailure(cause: unknown, fallback: string, retry?: () => void) {
  notify.failure(cause, fallback, { retry, ...(cause instanceof ApiError && cause.requestId ? { description: `Request ID: ${cause.requestId}` } : {}) });
}
function date(value: string) { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value)); }
function dateTime(value: string) { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "medium" }).format(new Date(value)); }
function InvitationCountdown({ expiresAt, onExpired }: { expiresAt: string; onExpired: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  const countdown = invitationCountdown(expiresAt, now);
  useEffect(() => {
    if (countdown.expired) { onExpired(); return; }
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [countdown.expired, expiresAt, onExpired]);
  return <span aria-live="off" className="tabular-nums">{countdown.label}</span>;
}
function Status({ status }: { status: string }) {
  const tone = status === "accepted" ? "success" : status === "pending" ? "info" : status === "expired" || status === "revoked" ? "warning" : "neutral";
  return <CustomerPortalStatusBadge tone={tone}>{status[0]?.toUpperCase()}{status.slice(1)}</CustomerPortalStatusBadge>;
}
function LoadError({ failure }: { failure: RequestFailure }) {
  return <CustomerPortalState kind="error" title="Could not load this section">{failure.message}{failure.requestId && <span className="mt-1 block text-xs">Request ID: {failure.requestId}</span>}</CustomerPortalState>;
}

export function WebsiteTeamPage() {
  const { websiteId = "" } = useParams();
  const portal = useCustomerPortal();
  const website = portal.dashboard?.websites.find((site) => site.id === websiteId);
  const ownerAccess = portal.dashboard?.websites.some((site) => site.id === websiteId && site.membershipRole === "owner") ?? false;
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [invitations, setInvitations] = useState<TeamInvitation[]>([]);
  const [capacity, setCapacity] = useState<Capacity>();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"editor" | "viewer">("editor");
  const [invitationLinks, setInvitationLinks] = useState<Record<string, { invitationUrl: string; expiresAt: string }>>({});
  const [linkErrors, setLinkErrors] = useState<Record<string, string>>({});
  const [linkBusyId, setLinkBusyId] = useState<string>();
  const [copiedLinkId, setCopiedLinkId] = useState<string>();
  const [memberLoading, setMemberLoading] = useState(true);
  const [invitationLoading, setInvitationLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [memberError, setMemberError] = useState<RequestFailure>();
  const [invitationError, setInvitationError] = useState<RequestFailure>();
  const [notice, setNotice] = useState<string>();
  const [loadedWebsiteId, setLoadedWebsiteId] = useState<string>();
  const loadVersion = useRef(0);
  const lastBackgroundRefresh = useRef(0);

  const load = useCallback(async (background = false) => {
    const version = ++loadVersion.current;
    setLoadedWebsiteId(websiteId);
    if (!background) { setMembers([]); setInvitations([]); setCapacity(undefined); setMemberLoading(true); setInvitationLoading(true); }
    setMemberError(undefined); setInvitationError(undefined);
    const teamRequest = fetchWebsiteTeam(websiteId).then((team) => {
      if (version !== loadVersion.current) return;
      setMembers(team.members); setCapacity(team.capacity); setMemberError(undefined);
    }).catch((cause: unknown) => {
      if (version === loadVersion.current) { if (!background) { setMembers([]); setCapacity(undefined); } setMemberError(requestFailure(cause, "Team members and capacity could not be loaded.")); }
    }).finally(() => { if (version === loadVersion.current) setMemberLoading(false); });
    const invitationRequest = fetchWebsiteInvitations(websiteId).then((result) => {
      if (version !== loadVersion.current) return;
      setInvitations(result.invitations); setInvitationError(undefined);
      const pendingIds = new Set(result.invitations.filter((item) => invitationStatus(item.status, item.expiresAt) === "pending").map((item) => item.id));
      setInvitationLinks((current) => Object.fromEntries(Object.entries(current).filter(([id]) => pendingIds.has(id))));
      setLinkErrors((current) => Object.fromEntries(Object.entries(current).filter(([id]) => pendingIds.has(id))));
    }).catch((cause: unknown) => {
      if (version === loadVersion.current) { if (!background) setInvitations([]); setInvitationError(requestFailure(cause, "Invitations could not be loaded.")); }
    }).finally(() => { if (version === loadVersion.current) setInvitationLoading(false); });
    await Promise.all([teamRequest, invitationRequest]);
  }, [websiteId]);

  useEffect(() => {
    if (ownerAccess) void load();
    return () => { loadVersion.current += 1; };
  }, [load, ownerAccess]);
  useEffect(() => {
    if (!ownerAccess) return;
    const refresh = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastBackgroundRefresh.current < 5000) return;
      lastBackgroundRefresh.current = Date.now(); void load(true);
    };
    const interval = window.setInterval(refresh, 60000);
    window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(interval); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [load, ownerAccess]);

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true); setNotice(undefined);
    try { await action(); setNotice(success); await load(); }
    catch (cause) { notifyTeamFailure(cause, "The team change could not be completed.", () => void run(action, success)); }
    finally { setBusy(false); }
  };
  const invite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); await sendInvitation();
  };
  const sendInvitation = async () => {
    setBusy(true); setNotice(undefined);
    try {
      const result = await createWebsiteInvitation(websiteId, { email, role });
      setEmail("");
      setNotice(result.delivery === "email_sent" ? "Invitation emailed. Use Show link in the Invitations table if you need to share it manually." : "Invitation created. Use Show link in the Invitations table to share it.");
      await load();
    } catch (cause) { notifyTeamFailure(cause, "The invitation could not be created.", () => void sendInvitation()); }
    finally { setBusy(false); }
  };
  const changeRole = (member: TeamMember, next: "editor" | "viewer") => void run(() => updateWebsiteMemberRole(websiteId, member.userId, next), `${member.displayName} is now a ${next}.`);
  const remove = (member: TeamMember) => { if (window.confirm(`Remove ${member.displayName} from this website team?`)) void run(() => removeWebsiteMember(websiteId, member.userId), `${member.displayName} was removed.`); };
  const toggleInvitationLink = async (invitation: TeamInvitation) => {
    if (invitationLinks[invitation.id]) { setInvitationLinks((current) => { const next = { ...current }; delete next[invitation.id]; return next; }); return; }
    setLinkBusyId(invitation.id); setLinkErrors((current) => { const next = { ...current }; delete next[invitation.id]; return next; });
    try { const link = await fetchWebsiteInvitationLink(websiteId, invitation.id); setInvitationLinks((current) => ({ ...current, [invitation.id]: { invitationUrl: link.invitationUrl, expiresAt: link.expiresAt } })); }
    catch (cause) { notifyTeamFailure(cause, "Invitation link could not be retrieved.", () => void toggleInvitationLink(invitation)); }
    finally { setLinkBusyId(undefined); }
  };
  const copyLink = async (id: string, url: string) => {
    setLinkErrors((current) => { const next = { ...current }; delete next[id]; return next; });
    const success = await copyTeamInvitationLink(url, (value) => navigator.clipboard.writeText(value));
    if (success) { setCopiedLinkId(id); window.setTimeout(() => setCopiedLinkId((current) => current === id ? undefined : current), 1800); }
    else setLinkErrors((current) => ({ ...current, [id]: "The link could not be copied. Select and copy it manually." }));
  };
  const invitationLinkPanel = (invitation: TeamInvitation) => {
    const link = invitationLinks[invitation.id];
    if (!link) return linkErrors[invitation.id] ? <p className="mt-2 text-sm text-destructive" role="alert">{linkErrors[invitation.id]}</p> : null;
    const status = invitationStatus(invitation.status, link.expiresAt);
    return <div className="mt-3 rounded-control border border-border bg-surface-secondary p-3" aria-label={`Invitation link for ${invitation.email}`}><div className="flex min-w-0 flex-col gap-2 sm:flex-row"><input aria-label={`Invitation link for ${invitation.email}`} className="min-h-9 min-w-0 flex-1 rounded-control border border-border-strong bg-card px-3 py-1.5 text-sm" readOnly value={link.invitationUrl}/><CustomerPortalButton disabled={status !== "pending"} onClick={() => void copyLink(invitation.id, link.invitationUrl)} type="button" variant="outline"><Copy size={15}/>{copiedLinkId === invitation.id ? "Copied" : "Copy link"}</CustomerPortalButton></div><p className="mt-2 text-xs text-muted-foreground">Expires {dateTime(link.expiresAt)} · <InvitationCountdown expiresAt={link.expiresAt} onExpired={() => void load(true)}/></p><p className="mt-1 text-xs text-muted-foreground">This link can be accepted once by an account with the invited email ({invitation.email}).</p>{linkErrors[invitation.id] && <p className="mt-2 text-sm text-destructive" role="alert">{linkErrors[invitation.id]}</p>}</div>;
  };
  const currentWebsiteLoaded = loadedWebsiteId === websiteId;
  const inviteFormDisabled = busy || memberLoading || !currentWebsiteLoaded || (capacity?.available !== null && capacity?.available !== undefined && capacity.available <= 0);
  const siteName = website ? website.businessName?.trim() || website.slug : undefined;
  const roleSelectClass = "h-9 min-w-0 rounded-control border border-border-strong bg-card px-2.5 text-sm text-foreground shadow-raised focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring disabled:opacity-60 pointer-coarse:h-11";
  const memberActions = (member: TeamMember, idPrefix: string) => member.role !== "owner" && <div className="flex flex-wrap items-center gap-2"><label className="sr-only" htmlFor={`${idPrefix}${member.userId}`}>Role for {member.displayName}</label><select className={`${roleSelectClass} w-32`} disabled={busy} id={`${idPrefix}${member.userId}`} onChange={(event) => changeRole(member, event.target.value as "editor" | "viewer")} value={member.role}><option value="editor">Editor</option><option value="viewer">Viewer</option></select><CustomerPortalButton className="min-h-8 px-3 text-[13px]" disabled={busy} onClick={() => remove(member)} type="button" variant="destructive">Remove</CustomerPortalButton></div>;
  const invitationActions = (invitation: TeamInvitation, status: string) => <div className="flex flex-wrap gap-2">{status === "pending" && <><CustomerPortalButton className="min-h-8 px-3 text-[13px]" disabled={busy || linkBusyId === invitation.id} onClick={() => void toggleInvitationLink(invitation)} type="button" variant="outline">{invitationLinks[invitation.id] ? "Hide link" : linkBusyId === invitation.id ? "Loading link" : "Show link"}</CustomerPortalButton><CustomerPortalButton className="min-h-8 px-3 text-[13px]" disabled={busy} onClick={() => void run(() => revokeWebsiteInvitation(websiteId, invitation.id), "Invitation revoked.")} type="button" variant="ghost">Revoke</CustomerPortalButton></>}{(status === "expired" || status === "revoked") && <CustomerPortalButton className="min-h-8 px-3 text-[13px]" disabled={busy || capacity?.available === 0} onClick={() => void run(() => replaceWebsiteInvitation(websiteId, invitation.id), "Replacement invitation created.")} type="button" variant="outline">Replace link</CustomerPortalButton>}</div>;
  const th = "px-4 py-2.5 text-left text-xs font-medium text-muted-foreground sm:px-5";
  const td = "px-4 py-3 align-middle sm:px-5";

  return <div className="space-y-5">
    <CustomerPortalPageHeader title="Team management" description={siteName ? <><span className="font-medium text-foreground">{siteName}</span> · Invite collaborators and manage their access to this website.</> : "Invite collaborators and manage their access to this website."} actions={<><Link className={buttonClassName({ variant: "secondary" })} to="/customer/team"><ArrowLeft aria-hidden="true" size={15}/>All teams</Link><button aria-label="Refresh team" className={buttonClassName({ variant: "secondary", className: "w-9 px-0 pointer-coarse:w-11" })} disabled={busy} onClick={() => void load()} type="button"><RefreshCw aria-hidden="true" size={15}/></button></>}/>
    {notice && <p className={alertClassName({ tone: "success" })} role="status">{notice}</p>}
    {portal.loading && !portal.dashboard ? <CustomerPortalState kind="loading" title="Checking website access"/> : !ownerAccess ? <CustomerPortalState kind="error" title="Team management is owner-only">Only the website Owner can manage members and invitations.<div><Link className={buttonClassName({ variant: "secondary", className: "mt-4" })} to="/customer/team"><ArrowLeft size={15}/>Back to Team</Link></div></CustomerPortalState> : !currentWebsiteLoaded ? <CustomerPortalState kind="loading" title="Loading website team" /> : <>
      <CustomerPortalCard padding="none">
        <CustomerPortalCardHead title="Active members" description="Owners, Editors, and Viewers with access to this website." actions={<CustomerPortalStatusBadge tone={capacity?.available === 0 ? "warning" : "neutral"}><Users aria-hidden="true" size={13}/>{memberLoading ? "Loading capacity" : memberError ? "Capacity could not be loaded" : `${capacity?.used ?? 0} of ${capacity?.limit ?? "unlimited"} reserved`}</CustomerPortalStatusBadge>}/>
        <div className="border-b border-border bg-surface-secondary px-4 py-3.5 sm:px-5">
          <h3 className="text-[13px] font-semibold text-foreground">Invite a team member</h3>
          <form className="mt-2 grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,10rem)_auto]" onSubmit={(event) => void invite(event)}>
            <label className="sr-only" htmlFor="team-email">Email address</label><input autoCapitalize="none" autoComplete="email" className="min-h-9 min-w-0 rounded-control border border-border-strong bg-card px-3 text-sm text-foreground shadow-raised outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11" id="team-email" name="email" onChange={(event) => setEmail(event.target.value)} placeholder="colleague@example.com" required spellCheck={false} type="email" value={email}/>
            <label className="sr-only" htmlFor="team-role">Role</label><CustomerSelect ariaLabel="Role" disabled={inviteFormDisabled} name="role" onValueChange={(next) => setRole(next as "editor" | "viewer")} options={[{ value: "editor", label: "Editor" }, { value: "viewer", label: "Viewer" }]} required value={role}/>
            <CustomerPortalButton disabled={inviteFormDisabled} type="submit"><MailPlus aria-hidden="true" size={15}/>Send invite</CustomerPortalButton>
          </form>
          <p className="mt-2 text-xs leading-5 text-muted-foreground">{capacity?.available === 0 ? "Your current plan or team entitlement has no remaining slots. Existing members and invitations are unchanged." : "Seats include active Editors and Viewers plus unexpired invitations. The Owner is not counted."}</p>
        </div>
        {memberLoading ? <CustomerPortalState className="m-4" kind="loading" title="Loading members"/> : memberError ? <div className="p-4"><LoadError failure={memberError}/></div> : members.length === 0 ? <CustomerPortalState className="m-4" kind="empty" title="No team members yet"/> : <>
          <div className="hidden overflow-x-auto md:block"><table className="w-full text-sm"><caption className="sr-only">Active website team members</caption><thead><tr className="border-b border-border bg-surface-secondary"><th className={th} scope="col">Member</th><th className={th} scope="col">Role</th><th className={th} scope="col">Member since</th><th className={`${th} text-right`} scope="col"><span className="sr-only">Actions</span></th></tr></thead><tbody className="divide-y divide-border">{members.map((member) => <tr key={member.userId}>
            <td className={td}><div className="flex min-w-0 items-center gap-3"><CustomerPortalAvatar name={member.displayName}/><div className="min-w-0"><p className="font-medium text-foreground">{member.displayName}</p><p className="break-all text-xs text-muted-foreground">{member.email}</p></div></div></td>
            <td className={td}><CustomerPortalStatusBadge tone={member.role === "owner" ? "accent" : "neutral"}>{member.role === "owner" ? <Crown aria-hidden="true" size={12}/> : member.role === "editor" ? <Pencil aria-hidden="true" size={12}/> : <Eye aria-hidden="true" size={12}/>}{member.role[0].toUpperCase()}{member.role.slice(1)}</CustomerPortalStatusBadge></td>
            <td className={`${td} whitespace-nowrap text-muted-foreground`}>{date(member.joinedAt)}</td>
            <td className={td}><div className="flex justify-end">{memberActions(member, "role-")}</div></td>
          </tr>)}</tbody></table></div>
          <ul className="divide-y divide-border md:hidden">{members.map((member) => <li className="px-4 py-3.5" key={member.userId}><div className="flex min-w-0 items-start gap-3"><CustomerPortalAvatar name={member.displayName}/><div className="min-w-0 flex-1"><p className="break-words font-medium text-foreground">{member.displayName}</p><p className="break-all text-xs text-muted-foreground">{member.email}</p><p className="mt-1 text-xs text-muted-foreground">Member since {date(member.joinedAt)}</p></div><CustomerPortalStatusBadge tone={member.role === "owner" ? "accent" : "neutral"}>{member.role[0].toUpperCase()}{member.role.slice(1)}</CustomerPortalStatusBadge></div>{member.role !== "owner" && <div className="mt-3 pl-11">{memberActions(member, "mobile-role-")}</div>}</li>)}</ul>
        </>}
      </CustomerPortalCard>

      <CustomerPortalCard padding="none">
        <CustomerPortalCardHead title="Invitations" description="Expired or revoked links can be replaced with a fresh seven-day invitation." actions={<button aria-label="Refresh invitations" className={buttonClassName({ variant: "secondary", size: "sm", className: "w-8 px-0 pointer-coarse:w-11" })} disabled={busy} onClick={() => void load()} type="button"><RefreshCw aria-hidden="true" size={14}/></button>}/>
        {invitationLoading ? <CustomerPortalState className="m-4" kind="loading" title="Loading invitations"/> : invitationError ? <div className="p-4"><LoadError failure={invitationError}/></div> : invitations.length === 0 ? <CustomerPortalState className="m-4" kind="empty" title="No invitations yet"/> : <>
          <div className="hidden overflow-x-auto md:block"><table className="w-full text-sm"><caption className="sr-only">Website invitations</caption><thead><tr className="border-b border-border bg-surface-secondary"><th className={th} scope="col">Email</th><th className={th} scope="col">Role</th><th className={th} scope="col">Invited</th><th className={th} scope="col">Expires</th><th className={th} scope="col">Status</th><th className={`${th} text-right`} scope="col"><span className="sr-only">Actions</span></th></tr></thead><tbody className="divide-y divide-border">{invitations.map((invitation) => {
            const status = invitationStatus(invitation.status, invitation.expiresAt);
            return <Fragment key={invitation.id}><tr><td className={`${td} break-all font-medium text-foreground`}>{invitation.email}</td><td className={`${td} capitalize`}>{invitation.role}</td><td className={`${td} whitespace-nowrap text-muted-foreground`}>{date(invitation.createdAt)}</td><td className={`${td} whitespace-nowrap text-muted-foreground`}>{date(invitation.expiresAt)}</td><td className={td}><Status status={status}/></td><td className={td}><div className="flex justify-end">{invitationActions(invitation, status)}</div></td></tr>{(invitationLinks[invitation.id] || linkErrors[invitation.id]) && <tr><td colSpan={6} className="px-4 pb-3 sm:px-5">{invitationLinkPanel(invitation)}</td></tr>}</Fragment>;
          })}</tbody></table></div>
          <ul className="divide-y divide-border md:hidden">{invitations.map((invitation) => {
            const status = invitationStatus(invitation.status, invitation.expiresAt);
            return <li className="px-4 py-3.5" key={invitation.id}><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="break-all font-medium text-foreground">{invitation.email}</p><p className="mt-0.5 text-xs capitalize text-muted-foreground">{invitation.role} · Invited {date(invitation.createdAt)} · Expires {date(invitation.expiresAt)}</p></div><Status status={status}/></div><div className="mt-3">{invitationActions(invitation, status)}</div>{invitationLinkPanel(invitation)}</li>;
          })}</ul>
        </>}
      </CustomerPortalCard>
    </>}
  </div>;
}
