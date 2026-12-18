import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, MessageCircle, Plus, RefreshCw, Send, X } from "lucide-react";
import { useNavigate, useParams } from "react-router";
import { useCustomerPortal } from "@/app/providers/CustomerPortalContext";
import { canReplyToSupport, createCustomerSupportRequest, fetchCustomerSupport, fetchCustomerSupportConversation, prepareSupportMessage, replyToCustomerSupport, supportCategories, supportStatusPresentation, type SupportCategory, type SupportConversation } from "@/features/customer/supportApi";
import { CustomerPortalButton, CustomerPortalPageHeader, CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";
import { SupportEmojiPicker } from "@/components/SupportEmojiPicker";
import { CustomerSelect } from "@/components/CustomerSelect";
import { alertClassName } from "@/components/ui/alert";
import { buttonClassName } from "@/components/ui/button";

const PAGE_SIZE = 25;
function dateTime(value: string) { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)); }
function date(value: string) { return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value)); }
function messageOf(cause: unknown, fallback: string) { return cause instanceof Error && cause.message ? cause.message : fallback; }

function StatusBadge({ status }: { status: SupportConversation["status"] }) {
  const presentation = supportStatusPresentation[status];
  const tone = status === "open" ? "info" : status === "in_progress" ? "accent" : status === "waiting_for_customer" ? "warning" : status === "resolved" ? "success" : "neutral";
  return <CustomerPortalStatusBadge className="text-xs" dot tone={tone}>{presentation.label}</CustomerPortalStatusBadge>;
}

export function CustomerSupportPage() {
  const { conversationId } = useParams();
  const navigate = useNavigate();
  const portal = useCustomerPortal();
  const [items, setItems] = useState<SupportConversation[]>([]);
  const [selected, setSelected] = useState<SupportConversation>();
  const [listLoading, setListLoading] = useState(true);
  const [conversationLoading, setConversationLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [conversationError, setConversationError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionSuccess, setActionSuccess] = useState("");
  const [offset, setOffset] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const [requestCategory, setRequestCategory] = useState<SupportCategory>("account");
  const [requestWebsiteId, setRequestWebsiteId] = useState("");
  const [creating, setCreating] = useState(false);
  const [replying, setReplying] = useState(false);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const createLock = useRef(false);
  const replyInput = useRef<HTMLTextAreaElement>(null);
  const insertReplyEmoji = (emoji: string) => { const input = replyInput.current; if (!input) return; const start = input.selectionStart; const end = input.selectionEnd; input.setRangeText(emoji, start, end, "end"); input.dispatchEvent(new Event("input", { bubbles: true })); input.focus(); };

  const loadList = useCallback(async () => {
    setListLoading(true); setListError("");
    try {
      const result = await fetchCustomerSupport(PAGE_SIZE, offset);
      setItems(result.conversations); setHasNext(result.hasNext);
    } catch (cause) { setListError(messageOf(cause, "Support requests could not be loaded.")); }
    finally { setListLoading(false); }
  }, [offset, refreshVersion]);

  const loadConversation = useCallback(async (id: string) => {
    setConversationLoading(true); setConversationError("");
    try { setSelected(await fetchCustomerSupportConversation(id)); }
    catch (cause) { setSelected(undefined); setConversationError(messageOf(cause, "This support conversation could not be loaded.")); }
    finally { setConversationLoading(false); }
  }, [refreshVersion]);

  useEffect(() => { void loadList(); }, [loadList]);
  useEffect(() => {
    if (!conversationId) { setSelected(undefined); setConversationError(""); return; }
    void loadConversation(conversationId);
  }, [conversationId, loadConversation]);

  const submitRequest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (createLock.current) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const subject = String(data.get("subject") ?? "").trim();
    const body = String(data.get("body") ?? "");
    const category = String(data.get("category"));
    const websiteId = String(data.get("websiteId") ?? "");
    if (subject.length < 3 || subject.length > 160) { setActionError("Subject must be between 3 and 160 characters."); return; }
    let cleanBody: string;
    try { cleanBody = prepareSupportMessage(body).body; }
    catch (cause) { setActionError(messageOf(cause, "Enter a message before submitting.")); return; }
    createLock.current = true; setCreating(true); setActionError(""); setActionSuccess("");
    try {
      const created = await createCustomerSupportRequest({ category: category as SupportCategory, subject, body: cleanBody, idempotencyKey: crypto.randomUUID(), ...(websiteId ? { websiteId } : {}) });
      setRequestOpen(false); form.reset(); setRequestCategory("account"); setRequestWebsiteId(""); setActionSuccess("Your support request has been submitted.");
      if (offset !== 0) setOffset(0);
      await loadList(); await loadConversation(created.id); navigate(`/customer/support/${encodeURIComponent(created.id)}`, { replace: true });
    } catch (cause) { setActionError(messageOf(cause, "Your support request could not be submitted.")); }
    finally { createLock.current = false; setCreating(false); }
  };

  const submitReply = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selected || !canReplyToSupport(selected.status) || replying) return;
    const form = event.currentTarget; const data = new FormData(form); const body = String(data.get("body") ?? "");
    try { prepareSupportMessage(body); } catch (cause) { setActionError(messageOf(cause, "Enter a reply before sending.")); return; }
    setReplying(true); setActionError(""); setActionSuccess("");
    try {
      await replyToCustomerSupport(selected.id, body, crypto.randomUUID());
      form.reset(); setActionSuccess("Your reply has been sent.");
      await loadConversation(selected.id); await loadList(); await portal.refreshNotifications();
    } catch (cause) { setActionError(messageOf(cause, "Your reply could not be sent.")); }
    finally { setReplying(false); }
  };

  const selectConversation = (id: string) => { setActionError(""); setActionSuccess(""); navigate(`/customer/support/${encodeURIComponent(id)}`); };
  const backToRequests = () => { navigate("/customer/support"); };
  const showInbox = !conversationId;
  const refresh = () => { setRefreshVersion((version) => version + 1); void portal.refreshNotifications(); };

  return <div className="mx-auto max-w-[1280px] space-y-5">
    <CustomerPortalPageHeader title="Support Center" description="Get help from the Ethio Sites team and track your support requests." actions={<><CustomerPortalButton onClick={() => { setActionError(""); setRequestOpen(true); }} type="button"><Plus aria-hidden="true" size={17}/>New request</CustomerPortalButton><CustomerPortalButton aria-label="Refresh support" disabled={listLoading || conversationLoading} onClick={refresh} type="button" variant="outline"><RefreshCw aria-hidden="true" size={16}/></CustomerPortalButton></>}/>
    {actionError && <p className={alertClassName({ tone: "danger" })} role="alert">{actionError}</p>}
    {actionSuccess && <p className={alertClassName({ tone: "success" })} role="status">{actionSuccess}</p>}

    <div className="grid min-h-[min(68vh,720px)] gap-4 lg:grid-cols-[minmax(280px,360px)_minmax(0,1fr)]">
      <section aria-label="Support requests" className={`${showInbox ? "flex" : "hidden lg:flex"} min-h-[420px] flex-col overflow-hidden rounded-card border border-border bg-card shadow-raised`}>
        <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3.5"><div><h2 className="text-[15px] font-semibold text-foreground">Your requests</h2><p className="mt-0.5 text-xs text-muted-foreground">Recent conversations with our team</p></div><span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold tabular-nums text-secondary-foreground">{items.length}{hasNext ? "+" : ""}</span></div>
        {listError ? <div className="m-4 rounded-control border border-danger/30 bg-danger-soft p-3 text-sm text-danger" role="alert"><p>{listError}</p><button className="mt-2 font-semibold underline" onClick={() => setRefreshVersion((v) => v + 1)} type="button">Try again</button></div> : listLoading ? <p className="p-6 text-center text-sm text-muted-foreground" role="status">Loading requests…</p> : items.length ? <ul className="min-h-0 flex-1 divide-y divide-border overflow-y-auto">{items.map((item) => {
          const active = item.id === conversationId; const category = supportCategories.find((choice) => choice.value === item.category)?.label ?? item.category;
          return <li key={item.id}><button aria-current={active ? "true" : undefined} className={`flex w-full gap-3 px-4 py-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring ${active ? "bg-brass-soft/50 text-foreground shadow-[inset_2px_0_0_var(--brass)]" : "text-foreground hover:bg-surface-secondary"}`} onClick={() => selectConversation(item.id)} type="button"><span aria-hidden="true" className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-control border border-border bg-surface-secondary text-muted-foreground"><MessageCircle size={15}/></span><div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-2"><span className="line-clamp-2 text-sm font-semibold leading-5">{item.subject}</span><StatusBadge status={item.status}/></div><p className="mt-1 text-xs text-muted-foreground">{category}{item.websiteSlug ? ` · /site/${item.websiteSlug}` : ""} · Updated {date(item.lastMessageAt)}</p><p className="mt-0.5 text-xs text-faint-foreground">Created {date(item.createdAt)}</p></div></button></li>;
        })}</ul> : <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center"><span className="flex size-11 items-center justify-center rounded-control bg-brass-soft text-brass-strong"><MessageCircle aria-hidden="true" size={20}/></span><h3 className="mt-3 text-sm font-semibold">No requests yet</h3><p className="mt-1 max-w-[230px] text-xs leading-5 text-muted-foreground">When you contact our team, your conversation will appear here.</p><button className="mt-4 text-xs font-semibold text-primary underline" onClick={() => setRequestOpen(true)} type="button">Create a request</button></div>}
        <div className="flex items-center justify-between border-t border-border px-4 py-3"><span className="text-xs text-muted-foreground">Showing {items.length} requests</span><div className="flex gap-2"><button aria-label="Previous requests" className={buttonClassName({ variant: "secondary", size: "sm" })} disabled={offset === 0 || listLoading} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} type="button">Previous</button><button aria-label="Next requests" className={buttonClassName({ variant: "secondary", size: "sm" })} disabled={!hasNext || listLoading} onClick={() => setOffset(offset + PAGE_SIZE)} type="button">Next</button></div></div>
      </section>

      <section aria-label="Support conversation" className={`${showInbox ? "hidden lg:flex" : "flex"} min-h-[420px] flex-col overflow-hidden rounded-card border border-border bg-card shadow-raised`}>
        {showInbox ? <div className="flex flex-1 flex-col items-center justify-center px-6 text-center"><span className="flex size-12 items-center justify-center rounded-card bg-brass-soft text-brass-strong"><MessageCircle aria-hidden="true" size={22}/></span><h2 className="mt-4 text-base font-semibold">Select a support request</h2><p className="mt-1 max-w-sm text-sm leading-6 text-muted-foreground">Choose a conversation from your inbox to read updates and reply to our team.</p></div> : conversationLoading ? <p className="m-auto text-sm text-muted-foreground" role="status">Loading conversation…</p> : conversationError ? <div className="m-auto max-w-sm px-6 text-center" role="alert"><h2 className="font-semibold">Conversation unavailable</h2><p className="mt-2 text-sm text-muted-foreground">{conversationError}</p><button className={buttonClassName({ className: "mt-4" })} onClick={() => conversationId && void loadConversation(conversationId)} type="button">Try again</button></div> : selected && <>
          <header className="flex items-start gap-3 border-b border-border px-4 py-4 sm:px-6"><button aria-label="Back to support requests" className="mt-0.5 inline-flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-control border border-border-strong bg-card px-2 text-muted-foreground shadow-raised hover:bg-surface-secondary pointer-coarse:min-h-11 lg:hidden" onClick={backToRequests} type="button"><ArrowLeft aria-hidden="true" size={16}/><span className="text-xs font-semibold">Requests</span></button><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="text-[15px] font-semibold text-foreground">{selected.subject}</h2><StatusBadge status={selected.status}/></div><p className="mt-1 text-xs text-muted-foreground">{supportCategories.find((choice) => choice.value === selected.category)?.label ?? selected.category}{selected.websiteSlug ? ` · /site/${selected.websiteSlug}` : ""} · Created {date(selected.createdAt)}</p></div></header>
          <div aria-label="Conversation messages" aria-live="polite" className="flex-1 space-y-4 overflow-y-auto bg-surface-secondary px-4 py-5 sm:px-6">{selected.messages?.length ? selected.messages.map((message) => {
            const fromSupport = message.senderType === "admin";
            return <article className={`flex ${fromSupport ? "justify-start" : "justify-end"}`} key={message.id}><div className={`max-w-[min(86%,680px)] rounded-card px-4 py-3 ${fromSupport ? "rounded-tl-[4px] border border-border bg-card shadow-raised" : "rounded-tr-[4px] border border-brass/30 bg-brass-soft"}`}><div className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${fromSupport ? "text-foreground" : "text-brass-strong"}`}><span className="text-xs font-semibold">{fromSupport ? "Ethio Sites Support" : "You"}</span><time className="text-xs text-muted-foreground">{dateTime(message.createdAt)}</time></div><p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-foreground">{message.body}</p></div></article>;
          }) : <div className="flex h-full min-h-40 items-center justify-center text-center"><p className="text-sm text-muted-foreground">No messages in this conversation yet.</p></div>}</div>
          <footer className="border-t border-border bg-card p-4 sm:px-6"><div aria-live="polite">{actionSuccess && <p className="mb-3 text-xs text-success" role="status">{actionSuccess}</p>}</div>{canReplyToSupport(selected.status) ? <form className="space-y-3" onSubmit={(event) => void submitReply(event)}><label className="sr-only" htmlFor="support-reply">Write a reply</label><textarea ref={replyInput} className="min-h-24 w-full resize-y rounded-control border border-border-strong bg-card px-3 py-2.5 text-sm leading-6 shadow-raised outline-none transition-colors placeholder:text-muted-foreground focus:border-ring focus:ring-2 focus:ring-ring/25" id="support-reply" maxLength={10000} name="body" placeholder="Write a message to our support team." required/><div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs text-muted-foreground">Replies reopen resolved requests. Closed requests cannot receive replies.</p><div className="flex items-center gap-2"><SupportEmojiPicker disabled={replying} onSelect={insertReplyEmoji}/><button className={buttonClassName()} disabled={replying} type="submit"><Send aria-hidden="true" size={14}/>{replying ? "Sending…" : "Send Reply"}</button></div></div></form> : <p className="rounded-control bg-muted px-3 py-2.5 text-sm text-muted-foreground">This conversation is closed and can no longer receive replies.</p>}</footer>
        </>}
      </section>
    </div>

    {requestOpen && <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/45 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !creating) setRequestOpen(false); }}><section aria-labelledby="new-support-request-title" aria-modal="true" className="max-h-[min(92dvh,760px)] w-full max-w-xl overflow-y-auto rounded-sheet border border-border bg-card p-5 shadow-overlay sm:p-7" onKeyDown={(event) => { if (event.key === "Escape" && !creating && !(event.target instanceof HTMLElement && event.target.getAttribute("aria-expanded") === "true")) { event.preventDefault(); setRequestOpen(false); } if (event.key === "Tab") { const nodes = [...event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])')]; const first = nodes[0]; const last = nodes[nodes.length - 1]; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); } } }} role="dialog" tabIndex={-1}><header className="flex items-start justify-between gap-4"><div><p className="text-[13px] font-medium text-muted-foreground">Customer care</p><h2 className="mt-0.5 text-lg font-semibold text-foreground" id="new-support-request-title">New support request</h2><p className="mt-1 text-sm text-muted-foreground">Tell us what you need help with and our team will follow up here.</p></div><button aria-label="Close request form" className="rounded-control p-2 text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" disabled={creating} onClick={() => setRequestOpen(false)} type="button"><X size={18}/></button></header>
      <form className="mt-6 space-y-4" onSubmit={(event) => void submitRequest(event)}><label className="block text-xs font-semibold text-muted-foreground">Category<CustomerSelect ariaLabel="Category" autoFocus className="mt-1.5 min-h-11" name="category" onValueChange={(value) => setRequestCategory(value as SupportCategory)} options={supportCategories} required value={requestCategory}/></label>{portal.dashboard?.websites.length ? <label className="block text-xs font-semibold text-muted-foreground">Related website (optional)<CustomerSelect ariaLabel="Related website (optional)" className="mt-1.5 min-h-11" name="websiteId" onValueChange={setRequestWebsiteId} options={[{ value: "", label: "No website selected" }, ...portal.dashboard.websites.map((site) => ({ value: site.id, label: `${site.businessName?.trim() || site.slug} · /site/${site.slug}` }))]} value={requestWebsiteId}/></label> : null}<label className="block text-xs font-semibold text-muted-foreground" htmlFor="support-request-subject">Subject<input autoComplete="off" className="mt-1.5 block min-h-11 w-full rounded-control border border-border-strong bg-card px-3 shadow-raised text-sm font-normal text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background" id="support-request-subject" maxLength={160} minLength={3} name="subject" placeholder="Briefly describe what you need" required/></label><label className="block text-xs font-semibold text-muted-foreground" htmlFor="support-request-message">Message<textarea className="mt-1.5 block min-h-36 w-full resize-y rounded-control border border-border-strong bg-card px-3 shadow-raised py-3 text-sm font-normal leading-6 text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background" id="support-request-message" maxLength={10000} name="body" placeholder="Share details that will help us assist you." required/></label>{actionError && <p className="rounded-control border border-danger/30 bg-danger-soft p-3 text-xs text-danger" role="alert">{actionError}</p>}<div className="flex justify-end gap-2 border-t border-border pt-4"><button className={buttonClassName({ variant: "secondary" })} disabled={creating} onClick={() => setRequestOpen(false)} type="button">Cancel</button><button className={buttonClassName()} disabled={creating} type="submit"><Send aria-hidden="true" size={14}/>{creating ? "Submitting…" : "Submit Request"}</button></div></form>
    </section></div>}
  </div>;
}
