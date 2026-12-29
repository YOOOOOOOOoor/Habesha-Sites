import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, Coffee, ShoppingBag, User, UtensilsCrossed, type LucideIcon } from "lucide-react";
import { ACCOUNT_CATEGORY_LABELS, AccountCategoryKeySchema, type AccountCategoryKey, type AdminCustomerAccountCategory } from "@habesha/contracts";
import { fetchAdminCustomerAccountCategory, resolveAdminAccountCategoryReview } from "@/features/admin/categoryPricingApi";
import { Badge } from "@/components/ui/badge";
import { buttonClassName } from "@/components/ui/button";
import { controlClassName } from "@/components/ui/field";
import { cx } from "@/lib/cx";
import { notify } from "@/lib/notify";

const icons: Record<AccountCategoryKey, LucideIcon> = { restaurant: UtensilsCrossed, "cafe-bakery": Coffee, personal: User, "e-commerce": ShoppingBag };
const sourceText = { customer_confirmed: "chosen by the customer", admin: "set by an admin", migration: "set from their existing websites" } as const;

/** The legacy account-level pricing category, retained for current checkout rules. */
export function AdminCustomerWebsiteType({ customerId, className }: { customerId: string; className?: string }) {
  const [data, setData] = useState<AdminCustomerAccountCategory>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [choice, setChoice] = useState<AccountCategoryKey | "">("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try { setData(await fetchAdminCustomerAccountCategory(customerId)); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "The website type could not be loaded."); }
  }, [customerId]);
  useEffect(() => { setData(undefined); setNotice(""); setChoice(""); setReason(""); void load(); }, [load]);

  const resolve = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!choice || !reason.trim()) return;
    setBusy(true); setNotice("");
    try {
      await resolveAdminAccountCategoryReview(customerId, { categoryKey: choice, reason: reason.trim() });
      setNotice(`Account pricing category set to ${ACCOUNT_CATEGORY_LABELS[choice]}.`);
      await load();
    } catch (cause) { notify.failure(cause, "The website type could not be set."); }
    finally { setBusy(false); }
  };

  const account = data?.accountCategory;
  const reviewKeys = account?.reviewCategories ?? [];
  const options = [...reviewKeys, ...AccountCategoryKeySchema.options.filter((key) => !reviewKeys.includes(key))];

  return <section aria-labelledby="customer-website-type" className={cx("min-w-0 rounded-card border border-border bg-card shadow-raised", className)}>
    <div className="border-b border-border px-4 py-3.5 sm:px-5"><h2 className="text-[15px] font-semibold" id="customer-website-type">Account pricing category</h2><p className="mt-0.5 text-sm text-muted-foreground">Website types and designs are selected separately for each website. This legacy category only affects current account-level checkout prices.</p></div>
    <div className="space-y-3 px-4 py-4 text-sm sm:px-5">
      {error && <p className="rounded-control border border-danger/30 bg-danger-soft p-3 text-danger" role="alert">{error} <button className="underline" onClick={() => void load()} type="button">Retry</button></p>}
      {notice && <p className="rounded-control border border-success/30 bg-success-soft p-3 text-success" role="status">{notice}</p>}
      {!data && !error && <p className="text-muted-foreground" role="status">Loading website type…</p>}
      {data && account?.categoryKey && (() => {
        const Icon = icons[account.categoryKey];
        return <div className="space-y-2">
          <p className="flex flex-wrap items-center gap-2"><Icon aria-hidden="true" className="text-brass" size={16}/><span className="font-semibold">{ACCOUNT_CATEGORY_LABELS[account.categoryKey]}</span><Badge>Account checkout pricing</Badge></p>
          <p className="text-xs text-muted-foreground">{account.chosenAt ? `Since ${new Date(account.chosenAt).toLocaleDateString()}` : "Date not recorded"}{account.source ? ` · ${sourceText[account.source]}` : ""} · read-only</p>
        </div>;
      })()}
      {data && !account && <p className="text-muted-foreground">Hasn’t chosen a website type yet. The customer chooses one when they create their first website.</p>}
      {data && account?.needsReview && <div className="space-y-3">
        <div className="flex gap-2.5 rounded-control border border-warning/30 bg-warning-soft p-3 text-warning" role="status"><AlertTriangle aria-hidden="true" className="mt-0.5 shrink-0" size={15}/><div><p className="font-semibold">Account pricing category needs review</p><p className="mt-0.5">This account already has websites of these types{data.ownedWebsiteCategories.length ? ": " : "."}{data.ownedWebsiteCategories.map((row) => `${row.categoryKey ? ACCOUNT_CATEGORY_LABELS[row.categoryKey] : "Other"} (${row.websites})`).join(", ")}. This review only sets the account-level checkout price category. Customers can continue creating websites of any supported type.</p></div></div>
        <form className="space-y-2.5" onSubmit={(event) => void resolve(event)}>
          <label className="block font-medium">Pricing category
            <select className={cx(controlClassName, "mt-1.5 block min-h-10 font-normal")} onChange={(event) => setChoice(event.target.value as AccountCategoryKey | "")} required value={choice}>
              <option value="">Choose a type</option>
              {options.map((key) => <option key={key} value={key}>{ACCOUNT_CATEGORY_LABELS[key]}{reviewKeys.includes(key) ? "" : " (no websites of this type)"}</option>)}
            </select></label>
          <label className="block font-medium">Reason<input className={cx(controlClassName, "mt-1.5 block min-h-10 font-normal")} maxLength={500} onChange={(event) => setReason(event.target.value)} placeholder="For example: agreed with the customer by phone" required value={reason}/></label>
          {choice && <p className="text-xs text-muted-foreground">Existing websites are kept. From the next payment request or renewal the customer pays {ACCOUNT_CATEGORY_LABELS[choice]} prices, and new websites must be {ACCOUNT_CATEGORY_LABELS[choice]} websites. This can’t be changed afterwards.</p>}
          <button className={buttonClassName({ className: "w-full" })} disabled={busy || !choice || !reason.trim()} type="submit">{busy ? "Saving…" : "Set pricing category"}</button>
        </form>
      </div>}
    </div>
  </section>;
}
