import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router";
import { ArrowLeft, Copy, Crown, Eye, MailPlus, Pencil, RefreshCw, Users } from "lucide-react";
import type { TeamInvitation, TeamMember } from "@habesha/contracts";
import { ApiError } from "@/lib/apiClient";
import { createWebsiteInvitation, fetchWebsiteInvitationLink, fetchWebsiteInvitations, fetchWebsiteTeam, removeWebsiteMember, replaceWebsiteInvitation, revokeWebsiteInvitation, updateWebsiteMemberRole } from "@/features/customer/teamApi";
import { copyTeamInvitationLink, invitationCountdown } from "@/features/customer/teamInvitationPresentation";
import { CustomerPortalButton, CustomerPortalPageHeader, CustomerPortalState, CustomerPortalStatusBadge, CustomerPortalTable } from "@/components/CustomerPortalUI";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { CustomerSelect } from "@/components/CustomerSelect";

type Capacity = { limit: number | null; members: number; pendingInvitations: number; used: number; available: number | null };
type RequestFailure = { message: string; requestId?: string };
function invitationStatus(status: TeamInvitation["status"], expiresAt: string) { return status === "pending" && Date.parse(expiresAt) <= Date.now() ? "expired" : status; }
function requestFailure(cause: unknown, fallback: string): RequestFailure { return { message: cause instanceof Error ? cause.message : fallback, ...(cause instanceof ApiError && cause.requestId ? { requestId: cause.requestId } : {}) }; }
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
  const [error, setError] = useState<RequestFailure>();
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
    setError(undefined); setMemberError(undefined); setInvitationError(undefined);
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
    setBusy(true); setError(undefined); setNotice(undefined);
    try { await action(); setNotice(success); await load(); }
    catch (cause) { setError(requestFailure(cause, "The team change could not be completed.")); }
    finally { setBusy(false); }
  };
  const invite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); setError(undefined); setNotice(undefined);
    try {
      const result = await createWebsiteInvitation(websiteId, { email, role });
      setEmail("");
      setNotice(result.delivery === "email_sent" ? "Invitation emailed. Use Show link in the Invitations table if you need to share it manually." : "Invitation created. Use Show link in the Invitations table to share it.");
      await load();
    } catch (cause) { setError(requestFailure(cause, "The invitation could not be created.")); }
    finally { setBusy(false); }
  };
  const changeRole = (member: TeamMember, next: "editor" | "viewer") => void run(() => updateWebsiteMemberRole(websiteId, member.userId, next), `${member.displayName} is now a ${next}.`);
  const remove = (member: TeamMember) => { if (window.confirm(`Remove ${member.displayName} from this website team?`)) void run(() => removeWebsiteMember(websiteId, member.userId), `${member.displayName} was removed.`); };
  const toggleInvitationLink = async (invitation: TeamInvitation) => {
    if (invitationLinks[invitation.id]) { setInvitationLinks((current) => { const next = { ...current }; delete next[invitation.id]; return next; }); return; }
    setLinkBusyId(invitation.id); setLinkErrors((current) => { const next = { ...current }; delete next[invitation.id]; return next; });
    try { const link = await fetchWebsiteInvitationLink(websiteId, invitation.id); setInvitationLinks((current) => ({ ...current, [invitation.id]: { invitationUrl: link.invitationUrl, expiresAt: link.expiresAt } })); }
    catch (cause) { setLinkErrors((current) => ({ ...current, [invitation.id]: cause instanceof Error ? cause.message : "Invitation link could not be retrieved." })); }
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
    return <div className="mt-3 rounded-lg border border-border bg-muted p-3" aria-label={`Invitation link for ${invitation.email}`}><div className="flex min-w-0 flex-col gap-2 sm:flex-row"><input aria-label={`Invitation link for ${invitation.email}`} className="min-h-10 min-w-0 flex-1 rounded-lg border border-border bg-card px-3 py-2 text-sm" readOnly value={link.invitationUrl}/><CustomerPortalButton disabled={status !== "pending"} onClick={() => void copyLink(invitation.id, link.invitationUrl)} type="button" variant="outline"><Copy size={15}/>{copiedLinkId === invitation.id ? "Copied" : "Copy link"}</CustomerPortalButton></div><p className="mt-2 text-xs text-muted-foreground">Expires {dateTime(link.expiresAt)} · <InvitationCountdown expiresAt={link.expiresAt} onExpired={() => void load(true)}/></p><p className="mt-1 text-xs text-muted-foreground">This link can be accepted once by an account with the invited email ({invitation.email}).</p>{linkErrors[invitation.id] && <p className="mt-2 text-sm text-destructive" role="alert">{linkErrors[invitation.id]}</p>}</div>;
  };
  const currentWebsiteLoaded = loadedWebsiteId === websiteId;
  const inviteFormDisabled = busy || memberLoading || !currentWebsiteLoaded || (capacity?.available !== null && capacity?.available !== undefined && capacity.available <= 0);

  return <div className="space-y-6">
    <CustomerPortalPageHeader eyebrow="Website team" title="Team management" description="Invite collaborators and manage their access to this website." actions={<><Link className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-muted" to="/customer/dashboard"><ArrowLeft size={15}/>Overview</Link><button aria-label="Refresh team" className="inline-flex size-10 items-center justify-center rounded-lg border border-border text-foreground hover:bg-muted disabled:opacity-50" disabled={busy} onClick={() => void load()} type="button"><RefreshCw size={16}/></button></>}/>
    {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-100">{error.message}{error.requestId && <span className="mt-1 block text-xs">Request ID: {error.requestId}</span>}</div>}
    {notice && <p className="rounded-xl border border-primary/25 bg-primary/10 p-4 text-sm text-foreground" role="status">{notice}</p>}
    {portal.loading && !portal.dashboard ? <CustomerPortalState kind="loading" title="Checking website access"/> : !ownerAccess ? <CustomerPortalState kind="error" title="Team management is owner-only">Only the website Owner can manage members and invitations.<div><Link className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 text-sm font-semibold text-foreground hover:bg-muted" to="/customer/team"><ArrowLeft size={15}/>Back to Team</Link></div></CustomerPortalState> : !currentWebsiteLoaded ? <CustomerPortalState kind="loading" title="Loading website team" /> : <>
      <section className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-border bg-card p-5 sm:p-6"><div><p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Team capacity</p><p className="mt-2 text-xl font-semibold">{memberLoading ? "Loading capacity" : memberError ? "Capacity could not be loaded" : `${capacity?.used ?? 0} of ${capacity?.limit ?? "unlimited"} reserved`}</p><p className="mt-1 text-sm text-muted-foreground">Includes active Editors and Viewers plus unexpired invitations. The Owner is not counted.</p></div><span className="flex size-10 items-center justify-center rounded-lg bg-muted text-primary"><Users aria-hidden="true" size={19}/></span></section>

      <section className="rounded-xl border border-border bg-card p-5 sm:p-6"><h2 className="text-lg font-semibold">Invite a team member</h2><form className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(9rem,11rem)_auto]" onSubmit={(event) => void invite(event)}>
        <label className="sr-only" htmlFor="team-email">Email address</label><input autoCapitalize="none" autoComplete="email" className="min-h-11 min-w-0 rounded-lg border border-border bg-background px-4 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background" id="team-email" name="email" onChange={(event) => setEmail(event.target.value)} placeholder="colleague@example.com" required spellCheck={false} type="email" value={email}/>
        <label className="sr-only" htmlFor="team-role">Role</label><CustomerSelect ariaLabel="Role" className="min-h-11" disabled={inviteFormDisabled} name="role" onValueChange={(next) => setRole(next as "editor" | "viewer")} options={[{ value: "editor", label: "Editor" }, { value: "viewer", label: "Viewer" }]} required value={role}/>
        <CustomerPortalButton disabled={inviteFormDisabled} type="submit"><MailPlus size={16}/>Send invite</CustomerPortalButton>
      </form>
      {capacity?.available === 0 && <p className="mt-3 text-sm text-muted-foreground">Your current plan or team entitlement has no remaining slots. Existing members and invitations are unchanged.</p>}
      </section>

      <section className="space-y-3"><div><h2 className="text-xl font-semibold">Active members</h2><p className="mt-1 text-sm text-muted-foreground">Owners, Editors, and Viewers with access to this website.</p></div>
        {memberLoading ? <CustomerPortalState kind="loading" title="Loading members"/> : memberError ? <LoadError failure={memberError}/> : members.length === 0 ? <CustomerPortalState kind="empty" title="No team members yet"/> : <>
          <div className="hidden xl:block"><CustomerPortalTable caption="Active website team members"><thead><tr><th scope="col">Name and email</th><th scope="col">Role</th><th scope="col">Member since</th><th scope="col">Actions</th></tr></thead><tbody>{members.map((member) => <tr key={member.userId}>
            <td><span className="font-semibold">{member.displayName}</span><span className="mt-1 block break-all text-xs text-muted-foreground">{member.email}</span></td><td><CustomerPortalStatusBadge tone={member.role === "owner" ? "accent" : "neutral"}>{member.role[0].toUpperCase()}{member.role.slice(1)}</CustomerPortalStatusBadge></td><td>{date(member.joinedAt)}</td>
            <td>{member.role !== "owner" && <div className="flex flex-wrap items-center gap-2"><label className="sr-only" htmlFor={`role-${member.userId}`}>Role for {member.displayName}</label><select className="min-h-9 rounded-lg border border-border bg-card px-2 text-sm" disabled={busy} id={`role-${member.userId}`} onChange={(event) => changeRole(member, event.target.value as "editor" | "viewer")} value={member.role}><option value="editor">Editor</option><option value="viewer">Viewer</option></select><CustomerPortalButton disabled={busy} onClick={() => remove(member)} type="button" variant="destructive">Remove</CustomerPortalButton></div>}</td>
          </tr>)}</tbody></CustomerPortalTable></div>
          <ul className="space-y-3 xl:hidden">{members.map((member) => <li className="rounded-xl border border-border bg-card p-4" key={member.userId}><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="break-words font-semibold">{member.displayName}</p><p className="mt-1 break-all text-sm text-muted-foreground">{member.email}</p></div><CustomerPortalStatusBadge tone={member.role === "owner" ? "accent" : "neutral"}>{member.role}</CustomerPortalStatusBadge></div><p className="mt-3 text-xs text-muted-foreground">Member since {date(member.joinedAt)}</p>{member.role !== "owner" && <div className="mt-3 flex flex-wrap gap-2"><label className="sr-only" htmlFor={`mobile-role-${member.userId}`}>Role for {member.displayName}</label><select className="min-h-10 flex-1 rounded-lg border border-border bg-card px-3 text-sm" disabled={busy} id={`mobile-role-${member.userId}`} onChange={(event) => changeRole(member, event.target.value as "editor" | "viewer")} value={member.role}><option value="editor">Editor</option><option value="viewer">Viewer</option></select><CustomerPortalButton disabled={busy} onClick={() => remove(member)} type="button" variant="destructive">Remove</CustomerPortalButton></div>}</li>)}</ul>
        </>}
      </section>

      <section className="space-y-3"><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-xl font-semibold">Invitations</h2><p className="mt-1 text-sm text-muted-foreground">Expired or revoked links can be replaced with a fresh seven-day invitation.</p></div><button aria-label="Refresh invitations" className="inline-flex size-10 items-center justify-center rounded-lg border border-border text-primary hover:bg-muted disabled:opacity-50" disabled={busy} onClick={() => void load()} type="button"><RefreshCw size={16}/></button></div>
        {invitationLoading ? <CustomerPortalState kind="loading" title="Loading invitations"/> : invitationError ? <LoadError failure={invitationError}/> : invitations.length === 0 ? <CustomerPortalState kind="empty" title="No invitations yet"/> : <>
          <div className="hidden xl:block"><CustomerPortalTable caption="Website invitations"><thead><tr><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Invited</th><th scope="col">Expires</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead><tbody>{invitations.map((invitation) => {
            const status = invitationStatus(invitation.status, invitation.expiresAt);
            return <Fragment key={invitation.id}><tr><td className="break-all">{invitation.email}</td><td className="capitalize">{invitation.role}</td><td>{date(invitation.createdAt)}</td><td>{date(invitation.expiresAt)}</td><td><Status status={status}/></td><td><div className="flex flex-wrap gap-2">{status === "pending" && <><CustomerPortalButton disabled={busy || linkBusyId === invitation.id} onClick={() => void toggleInvitationLink(invitation)} type="button" variant="outline">{invitationLinks[invitation.id] ? "Hide link" : linkBusyId === invitation.id ? "Loading link" : "Show link"}</CustomerPortalButton><CustomerPortalButton disabled={busy} onClick={() => void run(() => revokeWebsiteInvitation(websiteId, invitation.id), "Invitation revoked.")} type="button" variant="outline">Revoke</CustomerPortalButton></>}{(status === "expired" || status === "revoked") && <CustomerPortalButton disabled={busy || capacity?.available === 0} onClick={() => void run(() => replaceWebsiteInvitation(websiteId, invitation.id), "Replacement invitation created.")} type="button" variant="outline">Replace link</CustomerPortalButton>}</div></td></tr>{(invitationLinks[invitation.id] || linkErrors[invitation.id]) && <tr><td colSpan={6} className="!py-0">{invitationLinkPanel(invitation)}</td></tr>}</Fragment>;
          })}</tbody></CustomerPortalTable></div>
          <ul className="space-y-3 xl:hidden">{invitations.map((invitation) => {
            const status = invitationStatus(invitation.status, invitation.expiresAt);
            return <li className="rounded-xl border border-border bg-card p-4" key={invitation.id}><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0"><p className="break-all font-semibold">{invitation.email}</p><p className="mt-1 text-sm capitalize text-muted-foreground">{invitation.role}</p></div><Status status={status}/></div><dl className="mt-3 grid grid-cols-2 gap-2 text-xs"><div><dt className="text-muted-foreground">Invited</dt><dd className="mt-1">{date(invitation.createdAt)}</dd></div><div><dt className="text-muted-foreground">Expires</dt><dd className="mt-1">{date(invitation.expiresAt)}</dd></div></dl><div className="mt-3 flex flex-wrap gap-2">{status === "pending" && <><CustomerPortalButton disabled={busy || linkBusyId === invitation.id} onClick={() => void toggleInvitationLink(invitation)} type="button" variant="outline">{invitationLinks[invitation.id] ? "Hide link" : linkBusyId === invitation.id ? "Loading link" : "Show link"}</CustomerPortalButton><CustomerPortalButton disabled={busy} onClick={() => void run(() => revokeWebsiteInvitation(websiteId, invitation.id), "Invitation revoked.")} type="button" variant="outline">Revoke</CustomerPortalButton></>}{(status === "expired" || status === "revoked") && <CustomerPortalButton disabled={busy || capacity?.available === 0} onClick={() => void run(() => replaceWebsiteInvitation(websiteId, invitation.id), "Replacement invitation created.")} type="button" variant="outline">Replace link</CustomerPortalButton>}</div>{invitationLinkPanel(invitation)}</li>;
          })}</ul>
        </>}
      </section>
    </>}
  </div>;
}
