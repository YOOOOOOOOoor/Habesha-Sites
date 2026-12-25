import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Filter, LifeBuoy, MessageCircle, RefreshCw, Search, Send, UserRound, X } from "lucide-react";
import { Link } from "react-router";
import { supportCategories } from "@/features/customer/supportApi";
import { SupportEmojiPicker } from "@/components/SupportEmojiPicker";
import { adminSupportStatusLabels, assignAdminSupportConversation, fetchAdminSupport, fetchAdminSupportAssignees, fetchAdminSupportConversation, sendAdminSupportReply, updateAdminSupportStatus, type AdminSupportConversation, type AdminSupportFilters, type AdminSupportStatus, type AdminSupportStatusCounts } from "@/features/admin/adminSupportApi";
import { buttonClassName } from "@/components/ui/button";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { cardClassName } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/panel";
import { AdminEmptyState, AdminStatusBadge } from "@/components/admin/AdminUI";
import { controlClassName } from "@/components/ui/field";
import { cx } from "@/lib/cx";

const PAGE_SIZE = 25;
const statuses: AdminSupportStatus[] = ["open", "in_progress", "waiting_for_customer", "resolved", "closed"];
const summaryStatuses = ["open", "in_progress", "waiting_for_customer", "resolved"] as const;
const statusChipClass = (active: boolean) => `inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-control border px-3 text-[13px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:h-10 ${active ? "border-transparent bg-primary text-primary-foreground" : "border-border bg-card text-secondary-foreground hover:bg-muted hover:text-foreground"}`;
function dateTime(value: string) { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)); }
function date(value: string) { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value)); }
function errorMessage(cause: unknown, fallback: string) { return cause instanceof Error && cause.message ? cause.message : fallback; }

const supportStatusTone: Record<AdminSupportStatus, BadgeTone> = { open: "warning", in_progress: "info", waiting_for_customer: "warning", resolved: "success", closed: "neutral" };

function StatusBadge({ status }: { status: AdminSupportStatus }) {
  return <AdminStatusBadge tone={supportStatusTone[status]}>{adminSupportStatusLabels[status]}</AdminStatusBadge>;
}

function ConversationListItem({ item, selected, onSelect }: { item: AdminSupportConversation; selected: boolean; onSelect(): void }) {
  const category = supportCategories.find((choice) => choice.value === item.category)?.label ?? item.category;
  const initials = item.customerName.trim().split(/\s+/u).slice(0, 2).map((part) => part[0]?.toLocaleUpperCase()).join("");
  return <button aria-current={selected ? "true" : undefined} aria-label={`${item.unreadForAdmin ? "Unread: " : ""}${item.customerName}, ${item.subject}`} className={`w-full px-4 py-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring ${selected ? "bg-muted shadow-[inset_3px_0_0_var(--brass-strong)]" : "hover:bg-surface-secondary"}`} onClick={onSelect} type="button"><div className="flex items-start gap-3">
    <span aria-hidden="true" className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full border border-border bg-muted text-xs font-bold text-secondary-foreground">{initials || <UserRound size={14}/>}</span>
    <span className="min-w-0 flex-1">
      <span className="flex items-baseline justify-between gap-2"><span className={`min-w-0 truncate text-[13px] ${item.unreadForAdmin ? "font-bold text-foreground" : "font-semibold text-secondary-foreground"}`}>{item.customerName}{item.unreadForAdmin && <span className="ml-2 inline-block align-middle rounded-full bg-brass-soft px-2 py-0.5 text-[11px] font-semibold leading-none text-brass">New</span>}</span><time className="shrink-0 text-xs text-muted-foreground">{dateTime(item.lastMessageAt)}</time></span>
      <span className={`mt-0.5 line-clamp-2 text-[13px] leading-5 ${item.unreadForAdmin ? "font-semibold text-foreground" : "text-secondary-foreground"}`}>{item.subject}</span>
      <span className="block truncate text-xs text-muted-foreground">{item.customerEmail}</span>
      <span className="mt-2 flex flex-wrap items-center gap-1.5"><StatusBadge status={item.status}/>{item.priority && <Badge tone="accent">Priority</Badge>}<Badge>{category}</Badge></span>
    </span>
  </div></button>;
}

export function AdminSupportPage() {
  const [items, setItems] = useState<AdminSupportConversation[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [selected, setSelected] = useState<AdminSupportConversation>();
  const [assignees, setAssignees] = useState<{ id: string; name: string }[]>([]);
  const [assigneesError, setAssigneesError] = useState("");
  const [status, setStatus] = useState("");
  const [category, setCategory] = useState("");
  const [priority, setPriority] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [searchDraft, setSearchDraft] = useState("");
  const [search, setSearch] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [offset, setOffset] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [statusCounts, setStatusCounts] = useState<AdminSupportStatusCounts>();
  const [listLoading, setListLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [detailError, setDetailError] = useState("");
  const [actionError, setActionError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [replyBody, setReplyBody] = useState("");
  const replyInput = useRef<HTMLTextAreaElement>(null);
  const insertReplyEmoji = (emoji: string) => { const input = replyInput.current; if (!input) return; const start = input.selectionStart; const end = input.selectionEnd; setReplyBody(`${replyBody.slice(0, start)}${emoji}${replyBody.slice(end)}`); requestAnimationFrame(() => { input.focus(); input.setSelectionRange(start + emoji.length, start + emoji.length); }); };
  const [replying, setReplying] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [listVersion, setListVersion] = useState(0);
  const [detailVersion, setDetailVersion] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => { setSearch(searchDraft.trim()); setOffset(0); }, 250);
    return () => window.clearTimeout(timer);
  }, [searchDraft]);

  useEffect(() => {
    let active = true;
    setListLoading(true); setListError(""); setStatusCounts(undefined);
    const filters: AdminSupportFilters = {
      ...(status ? { status: status as AdminSupportStatus } : {}),
      ...(category ? { category } : {}),
      ...(priority !== "" ? { priority: priority === "true" } : {}),
      ...(customerId.trim() ? { customerId: customerId.trim() } : {}),
      ...(search ? { search } : {}), limit: PAGE_SIZE, offset,
    };
    void fetchAdminSupport(filters).then((result) => { if (active) { setItems(result.conversations); setHasNext(result.hasNext); setStatusCounts(result.statusCounts); } })
      .catch((cause: unknown) => { if (active) setListError(errorMessage(cause, "The support inbox could not be loaded.")); })
      .finally(() => { if (active) setListLoading(false); });
    return () => { active = false; };
  }, [status, category, priority, customerId, search, offset, listVersion]);
  useEffect(() => { let active = true; void fetchAdminSupportAssignees().then((value) => { if (active) { setAssignees(value); setAssigneesError(""); } }).catch((cause: unknown) => { if (active) setAssigneesError(errorMessage(cause, "Administrator assignments could not be loaded.")); }); return () => { active = false; }; }, []);
  useEffect(() => {
    if (!selectedId) { setSelected(undefined); setDetailError(""); return; }
    let active = true; setSelected(undefined); setDetailLoading(true); setDetailError("");
    void fetchAdminSupportConversation(selectedId).then((conversation) => { if (active) { setSelected(conversation); window.dispatchEvent(new Event("admin-support-read")); } }).catch((cause: unknown) => { if (active) setDetailError(errorMessage(cause, "The conversation could not be opened.")); }).finally(() => { if (active) setDetailLoading(false); });
    return () => { active = false; };
  }, [selectedId, detailVersion]);

  const countLabel = (value: number | undefined) => listError && !statusCounts ? "—" : listLoading && !statusCounts ? "…" : value ?? 0;
  // The active queue (no status filter) lists open, in-progress and waiting conversations unless a search or customer filter widens it to every status.
  const activeQueueCount = search || customerId.trim() ? undefined : countLabel(statusCounts ? statusCounts.open + statusCounts.in_progress + statusCounts.waiting_for_customer : undefined);
  const statusChips = <div aria-label="Support status summaries and filters" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:px-0" role="group"><button aria-pressed={!status} className={statusChipClass(!status)} onClick={() => { setStatus(""); resetPage(); }} type="button">Active queue{activeQueueCount !== undefined && <span className={`tabular-nums ${!status ? "text-primary-foreground/70" : "text-brass"}`}>{activeQueueCount}</span>}</button>{statuses.map((value) => { const count = (summaryStatuses as readonly string[]).includes(value) ? countLabel(statusCounts?.[value as typeof summaryStatuses[number]]) : undefined; return <button aria-pressed={status === value} className={statusChipClass(status === value)} key={value} onClick={() => { setStatus(status === value ? "" : value); resetPage(); }} type="button">{adminSupportStatusLabels[value]}{count !== undefined && <span className={`tabular-nums ${status === value ? "text-primary-foreground/70" : "text-brass"}`}>{count}</span>}</button>; })}</div>;
  const activeFilterCount = Number(Boolean(category)) + Number(priority !== "") + Number(Boolean(customerId.trim()));
  const selectedCategory = useMemo(() => supportCategories.find((choice) => choice.value === selected?.category)?.label ?? selected?.category, [selected?.category]);
  const refreshAll = () => { setListVersion((value) => value + 1); if (selectedId) setDetailVersion((value) => value + 1); };
  const resetPage = () => setOffset(0);
  const openConversation = (id: string) => { setActionError(""); setSuccessMessage(""); setSelectedId(id); setDetailError(""); };
  const closeDetail = () => { setSelectedId(""); setSelected(undefined); setActionError(""); setSuccessMessage(""); };

  const submitReply = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || selected.status === "closed" || replying) return;
    const body = replyBody.trim();
    if (!body) { setActionError("Write a reply before sending."); return; }
    if (body.length > 10000) { setActionError("Replies must be 10,000 characters or fewer."); return; }
    setReplying(true); setActionError(""); setSuccessMessage("");
    try { await sendAdminSupportReply(selected.id, body, crypto.randomUUID()); setReplyBody(""); setSuccessMessage("Your reply has been sent."); setDetailVersion((value) => value + 1); setListVersion((value) => value + 1); }
    catch (cause) { setActionError(errorMessage(cause, "The reply could not be sent.")); }
    finally { setReplying(false); }
  };

  const changeStatus = async (nextStatus: AdminSupportStatus) => {
    if (!selected || busyAction || (selected.status === "closed" && nextStatus !== "closed")) return;
    if (nextStatus === selected.status) return;
    setBusyAction(true); setActionError(""); setSuccessMessage("");
    try { await updateAdminSupportStatus(selected.id, nextStatus); setSuccessMessage(`Request status changed to ${adminSupportStatusLabels[nextStatus]}.`); setDetailVersion((value) => value + 1); setListVersion((value) => value + 1); }
    catch (cause) { setActionError(errorMessage(cause, "The status change was not accepted.")); }
    finally { setBusyAction(false); }
  };

  const assignTo = async (adminId: string) => {
    if (!selected || busyAction) return;
    setBusyAction(true); setActionError(""); setSuccessMessage("");
    try { await assignAdminSupportConversation(selected.id, adminId || null); setSuccessMessage(adminId ? "Conversation assignment updated." : "Conversation is now unassigned."); setDetailVersion((value) => value + 1); }
    catch (cause) { setActionError(errorMessage(cause, "Assignment could not be changed.")); }
    finally { setBusyAction(false); }
  };

  const requestList = <section aria-label="Support conversations" className={`${selectedId ? "hidden lg:flex" : "flex"} min-h-0 flex-col overflow-hidden lg:border-r lg:border-border`}>
    <header className="border-b border-border p-4"><div className="flex items-center justify-between gap-2"><div><h2 className="text-[15px] font-semibold">Conversations</h2><p className="mt-1 text-xs text-muted-foreground">Priority requests are first; unresolved requests are oldest first.</p></div><button aria-label="Refresh conversations" className="inline-flex size-9 items-center justify-center rounded-control text-secondary-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" onClick={refreshAll} type="button"><RefreshCw aria-hidden="true" size={15}/></button></div>
      <label className="mt-4 flex min-h-10 items-center gap-2.5 rounded-control border border-input bg-card px-3 text-muted-foreground transition-colors focus-within:border-ring focus-within:outline-3 focus-within:outline-ring/25 pointer-coarse:min-h-11"><Search aria-hidden="true" size={15}/><input aria-label="Search customer name, email, or subject" className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground" onChange={(event) => setSearchDraft(event.target.value)} placeholder="Search customer, email, or subject" value={searchDraft}/>{searchDraft && <button aria-label="Clear search" className="text-muted-foreground hover:text-foreground" onClick={() => setSearchDraft("")} type="button"><X size={14}/></button>}</label>
      <details className="mt-2" open={filtersOpen} onToggle={(event) => setFiltersOpen(event.currentTarget.open)}><summary className="flex min-h-9 w-fit cursor-pointer list-none items-center gap-2 rounded-control border border-border bg-background px-3 text-xs font-semibold text-secondary-foreground transition hover:border-primary/40 hover:bg-muted"><Filter aria-hidden="true" size={14}/>More filters{activeFilterCount > 0 && <span className="flex size-5 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground">{activeFilterCount}</span>}</summary><div className="mt-2 grid w-full gap-3 rounded-control border border-border bg-background p-4 shadow-raised"><label className="text-xs font-semibold text-secondary-foreground">Category<select className={cx(controlClassName, "mt-1 block min-h-9 px-2 text-xs font-normal")} onChange={(event) => { setCategory(event.target.value); resetPage(); }} value={category}><option value="">All categories</option>{supportCategories.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}</select></label><label className="text-xs font-semibold text-secondary-foreground">Priority<select className={cx(controlClassName, "mt-1 block min-h-9 px-2 text-xs font-normal")} onChange={(event) => { setPriority(event.target.value); resetPage(); }} value={priority}><option value="">All requests</option><option value="true">Priority support</option><option value="false">Standard support</option></select></label><label className="text-xs font-semibold text-secondary-foreground">Customer ID (exact)<input className={cx(controlClassName, "mt-1 block min-h-9 px-2 text-xs font-normal")} onChange={(event) => { setCustomerId(event.target.value); resetPage(); }} placeholder="Customer UUID" value={customerId}/></label>{activeFilterCount > 0 && <button className="text-left text-xs font-semibold text-brass underline" onClick={() => { setCategory(""); setPriority(""); setCustomerId(""); resetPage(); }} type="button">Clear filters</button>}</div></details>
    </header>
    {listError ? <div className="m-4 rounded-control border border-danger/30 bg-danger-soft p-4 text-xs text-danger" role="alert"><p>{listError}</p><button className={buttonClassName({ variant: "destructive", size: "sm", className: "mt-3" })} onClick={() => setListVersion((value) => value + 1)} type="button">Retry</button></div> : listLoading ? <div className="flex flex-1 items-center justify-center gap-2 text-xs text-muted-foreground" role="status"><span className="size-4 animate-spin rounded-full border-2 border-muted border-t-primary"/>Loading conversations…</div> : items.length ? <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">{items.map((item) => <li key={item.id}><ConversationListItem item={item} selected={selectedId === item.id} onSelect={() => openConversation(item.id)}/></li>)}</ul> : <AdminEmptyState className="flex-1 content-center" icon={<MessageCircle size={18}/>} title="No conversations found" description="Try another search or adjust your filters."/>}
    <footer className="mt-auto flex shrink-0 items-center justify-between border-t border-border bg-surface-secondary px-4 py-2.5"><span className="text-xs text-muted-foreground">Page {Math.floor(offset / PAGE_SIZE) + 1} · {items.length} shown</span><div className="flex gap-2"><button aria-label="Previous conversations" className={buttonClassName({ variant: "secondary", size: "sm" })} disabled={offset === 0 || listLoading} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} type="button">Previous</button><button aria-label="Next conversations" className={buttonClassName({ variant: "secondary", size: "sm" })} disabled={!hasNext || listLoading} onClick={() => setOffset(offset + PAGE_SIZE)} type="button">Next</button></div></footer>
  </section>;

  const detailPanel = <section aria-label="Conversation details" className={`${selectedId ? "flex" : "hidden lg:flex"} min-h-0 flex-col overflow-hidden`}>
    {!selectedId ? <div className="grid flex-1 content-center justify-items-center gap-2 px-6 text-center"><span aria-hidden="true" className="mb-1.5 grid size-11 place-items-center rounded-control border border-border bg-muted text-secondary-foreground"><LifeBuoy size={20}/></span><h2 className="text-base font-semibold">Select a conversation</h2><p className="max-w-sm text-sm leading-6 text-muted-foreground">Choose a request to review its history, reply to the customer, or update its assignment and status.</p></div> : detailLoading ? <p className="m-auto text-sm text-muted-foreground" role="status">Loading conversation…</p> : detailError ? <div className="m-auto max-w-sm px-6 text-center" role="alert"><h2 className="font-semibold">Conversation unavailable</h2><p className="mt-2 text-sm text-muted-foreground">{detailError}</p><button className={buttonClassName({ className: "mt-4" })} onClick={() => setDetailVersion((value) => value + 1)} type="button">Try again</button></div> : selected && <>
      <header className="shrink-0 border-b border-border px-4 py-4 sm:px-6"><div className="flex items-start gap-3"><button aria-label="Back to conversation list" className="mt-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-control border border-border text-secondary-foreground hover:bg-muted lg:hidden" onClick={closeDetail} type="button"><ArrowLeft size={16}/></button><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="min-w-0 break-words text-base font-semibold leading-6 tracking-[-0.01em] text-foreground sm:text-lg">{selected.subject}</h2><StatusBadge status={selected.status}/>{selected.priority && <Badge tone="accent">Priority support</Badge>}</div><p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground"><span>{selectedCategory}</span><span aria-hidden="true">&middot;</span><span>{selected.websiteSlug ? `/site/${selected.websiteSlug}` : "Account request"}</span><span aria-hidden="true">&middot;</span><span>Created {date(selected.createdAt)}</span></p></div></div>
        <div className="mt-4 grid min-w-0 gap-4 border-t border-border pt-4 sm:grid-cols-2"><div className="min-w-0"><p className="text-xs font-medium text-muted-foreground">Customer</p><p className="mt-1 truncate text-sm font-semibold text-foreground">{selected.customerName}</p><p className="truncate text-xs text-muted-foreground">{selected.customerEmail}</p><p className="mt-1 truncate font-mono text-xs text-muted-foreground">{selected.customerId}</p></div><label className="block min-w-0 text-xs font-medium text-muted-foreground">Assigned administrator<select aria-label="Assigned administrator" className={cx(controlClassName, "mt-1.5 block h-9 min-h-9 py-1.5 font-medium normal-case tracking-normal pointer-coarse:min-h-11")} disabled={busyAction || Boolean(assigneesError)} onChange={(event) => void assignTo(event.target.value)} value={selected.assignedAdminId ?? ""}><option value="">Unassigned</option>{assignees.map((admin) => <option key={admin.id} value={admin.id}>{admin.name}</option>)}</select>{assigneesError && <span className="mt-1 block text-xs font-normal normal-case tracking-normal text-danger">{assigneesError}</span>}</label></div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3"><p className="min-w-0 text-xs text-muted-foreground">Last activity {dateTime(selected.lastMessageAt)} <span aria-hidden="true">&middot;</span> Updated {dateTime(selected.updatedAt)}</p><label className="flex shrink-0 items-center gap-2 text-xs font-semibold text-muted-foreground">Status<select aria-label="Conversation status" className={cx(controlClassName, "min-h-9 w-auto text-xs font-semibold disabled:bg-muted")} disabled={busyAction || selected.status === "closed"} onChange={(event) => void changeStatus(event.target.value as AdminSupportStatus)} value={selected.status}>{statuses.map((value) => <option key={value} value={value}>{adminSupportStatusLabels[value]}</option>)}</select></label></div>
      </header>
      {(actionError || successMessage) && <div className="px-4 pt-3 sm:px-6">{actionError && <p className="rounded-control border border-danger/30 bg-danger-soft px-3 py-2 text-xs text-danger" role="alert">{actionError}</p>}{successMessage && <p className="rounded-control border border-success/30 bg-success-soft px-3 py-2 text-xs text-success" role="status">{successMessage}</p>}</div>}
      <div aria-label="Conversation messages" aria-live="polite" className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain bg-surface-secondary px-4 py-5 sm:px-6">{selected.messages?.length ? selected.messages.map((message) => {
        const fromAdmin = message.senderType === "admin";
        return <article className={`flex ${fromAdmin ? "justify-end" : "justify-start"}`} key={message.id}><div className={`max-w-[min(88%,680px)] rounded-card border px-4 py-3 ${fromAdmin ? "rounded-tr-md border-brass/20 bg-brass-soft" : "rounded-tl-md border-border bg-card"}`}><div className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${fromAdmin ? "text-brass" : "text-secondary-foreground"}`}><span className="inline-flex items-center gap-1.5 text-xs font-semibold"><UserRound aria-hidden="true" size={12}/>{fromAdmin ? "Support team" : selected.customerName}</span><time className="text-xs text-muted-foreground">{dateTime(message.createdAt)}</time></div><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-foreground">{message.body}</p></div></article>;
      }) : <div className="flex h-full min-h-40 items-center justify-center text-center"><p className="text-sm text-muted-foreground">No messages are recorded for this conversation.</p></div>}</div>
      <footer className="shrink-0 border-t border-border bg-card p-4 sm:px-6">{selected.status === "closed" ? <p className="rounded-control bg-muted px-4 py-3 text-sm text-muted-foreground">This conversation is closed. Its history remains available, but it cannot receive further replies or status changes.</p> : <form className="space-y-3" onSubmit={(event) => void submitReply(event)}><label className="sr-only" htmlFor="admin-support-reply">Reply to customer</label><textarea ref={replyInput} className={cx(controlClassName, "min-h-24 resize-y py-3 font-normal leading-6")} disabled={replying} id="admin-support-reply" maxLength={10000} onChange={(event) => setReplyBody(event.target.value)} placeholder="Write a reply to the customer…" value={replyBody}/><div className="flex flex-wrap items-center justify-between gap-2"><p className="text-xs text-muted-foreground">Replies are sent as the authenticated administrator.</p><div className="flex items-center gap-2"><SupportEmojiPicker disabled={replying} onSelect={insertReplyEmoji}/><button className={buttonClassName({ size: "sm" })} disabled={replying || !replyBody.trim()} type="submit"><Send aria-hidden="true" size={14}/>{replying ? "Sending…" : "Send reply"}</button></div></div></form>}</footer>
    </>}
  </section>;

  return <div className="min-w-0 space-y-6 overflow-x-hidden">
    <PageHeader eyebrow="Customer care operations" title="Support Inbox" description="Manage customer support conversations, coordinate assignments, and keep replies moving." actions={<Link className={buttonClassName({ variant: "secondary" })} to="/admin/activity">Activity logs <ArrowRight aria-hidden="true" size={14}/></Link>}/>
    {statusChips}
    {actionError && !selectedId && <p className="rounded-control border border-danger/30 bg-danger-soft px-4 py-3 text-xs text-danger" role="alert">{actionError}</p>}
    <div className={cardClassName({ padding: "none", className: "grid h-[75vh] min-h-[520px] min-w-0 overflow-hidden lg:h-[min(72vh,800px)] lg:min-h-[560px] lg:grid-cols-[minmax(320px,36%)_minmax(0,1fr)]" })}>{requestList}{detailPanel}</div>
  </div>;
}
