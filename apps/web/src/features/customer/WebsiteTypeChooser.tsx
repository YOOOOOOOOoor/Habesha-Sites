import { useState } from "react";
import { Check, ChevronDown, Coffee, ShoppingBag, User, UtensilsCrossed, type LucideIcon } from "lucide-react";
import type { AccountCategoryKey, CustomerWebsiteTypes } from "@habesha/contracts";
import { cx } from "@/lib/cx";
import { startingMonthlyPrice, websiteTypeLabel } from "./websiteTypes";
import { guidance } from "@/content/guidance";

const typeCopy = guidance.wizard.websiteType;
const reviewCopy = guidance.wizard.review;

const icons: Record<AccountCategoryKey, LucideIcon> = { restaurant: UtensilsCrossed, "cafe-bakery": Coffee, personal: User, "e-commerce": ShoppingBag };
const blurbs: Record<AccountCategoryKey, string> = {
  restaurant: "Menus, opening hours and galleries for restaurants.",
  "cafe-bakery": "Menus, specials and galleries for cafés and bakeries.",
  personal: "Portfolios and personal brands.",
  "e-commerce": "A storefront to sell products online.",
};
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const etb = (amount: number) => `ETB ${number.format(amount)}`;

/** Cards for choosing the account's website type, with each type's starting price and its plans. */
export function WebsiteTypeChooser({ allowed, value, onChange, types, designCounts }: {
  allowed: AccountCategoryKey[];
  /** Nothing chosen yet for a new customer. */
  value: AccountCategoryKey | undefined;
  onChange: (category: AccountCategoryKey) => void;
  types: CustomerWebsiteTypes | undefined;
  designCounts: Partial<Record<AccountCategoryKey, number>>;
}) {
  const [open, setOpen] = useState<AccountCategoryKey | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  return <fieldset aria-describedby="website-type-help" className="space-y-3 sm:col-span-2">
    <legend className="text-sm font-semibold">Website type</legend>
    <p className="text-sm leading-5 text-muted-foreground" id="website-type-help">{typeCopy.intro} <strong className="font-semibold text-foreground">{typeCopy.permanent}</strong></p>
    <div>
      <button aria-controls="website-type-choose-help" aria-expanded={helpOpen} className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary" onClick={() => setHelpOpen((value) => !value)} type="button">{typeCopy.helpTitle}<ChevronDown aria-hidden="true" className={cx("transition-transform", helpOpen && "rotate-180")} size={15}/></button>
      <p className="rounded-xl bg-muted/60 px-3 py-2.5 text-sm leading-5 text-secondary-foreground" hidden={!helpOpen} id="website-type-choose-help">{typeCopy.help}</p>
    </div>
    <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Website type">
      {allowed.map((category) => {
        const Icon = icons[category];
        const selected = value === category;
        const from = startingMonthlyPrice(types, category);
        const count = designCounts[category];
        const plans = types?.types.find((type) => type.categoryKey === category)?.plans ?? [];
        return <div className={cx("min-w-0 rounded-card border bg-card transition", selected ? "border-primary ring-2 ring-primary/20" : "border-border hover:border-primary/40")} key={category}>
          <button aria-checked={selected} aria-label={`${websiteTypeLabel(category)}${from !== undefined ? `, from ETB ${number.format(from)} a month` : ""}`} className="flex w-full min-w-0 items-start gap-3 p-4 text-left" onClick={() => onChange(category)} role="radio" type="button">
            <span aria-hidden="true" className={cx("grid size-10 shrink-0 place-items-center rounded-xl", selected ? "bg-primary text-primary-foreground" : "bg-muted text-primary")}><Icon size={18}/></span>
            <span className="min-w-0 flex-1">
              <span className="flex items-center justify-between gap-2"><span className="font-semibold">{websiteTypeLabel(category)}</span>{selected && <Check aria-hidden="true" className="shrink-0 text-primary" size={17}/>}</span>
              <span className="mt-0.5 block text-sm text-muted-foreground">{blurbs[category]}</span>
              <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">{count !== undefined && <span>{count} {count === 1 ? "design" : "designs"}</span>}{from !== undefined && <span className="font-semibold text-foreground">From {etb(from)} / month</span>}</span>
            </span>
          </button>
          {plans.length > 0 && <div className="border-t border-border px-4 py-2">
            <button aria-expanded={open === category} aria-label={`See ${websiteTypeLabel(category)} plans`} className="inline-flex min-h-9 items-center gap-1 text-sm font-medium text-primary" onClick={() => setOpen(open === category ? null : category)} type="button">See plans<ChevronDown aria-hidden="true" className={cx("transition-transform", open === category && "rotate-180")} size={15}/></button>
            {open === category && <ul className="mb-2 mt-1 divide-y divide-border text-sm">{plans.map((plan) => <li className="flex flex-wrap items-baseline justify-between gap-x-3 py-2" key={plan.planKey}><span className="font-medium">{plan.planName}</span><span className="text-muted-foreground">{[plan.monthly ? `${etb(plan.monthly)} / month` : null, plan.annual ? `${etb(plan.annual)} / year` : null].filter(Boolean).join(" · ")}</span></li>)}</ul>}
          </div>}
        </div>;
      })}
    </div>
    {types && <p className="text-xs text-muted-foreground">Prices are before any limited-time offer. You choose a plan after your website is created.</p>}
  </fieldset>;
}

/** The read-only website type of an account that already has one. */
export function LockedWebsiteType({ category }: { category: AccountCategoryKey }) {
  const Icon = icons[category];
  return <div className="flex items-start gap-3 rounded-card border border-border bg-muted/40 p-4 sm:col-span-2">
    <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-primary"><Icon size={18}/></span>
    <div className="min-w-0 text-sm"><p className="font-semibold">Website type: {websiteTypeLabel(category)}</p><p className="mt-0.5 text-muted-foreground">Your account is a {websiteTypeLabel(category)} account, so this website uses {websiteTypeLabel(category)} designs and prices. To build another kind of website, create a separate account.</p></div>
  </div>;
}

/** The customer's confirmation, before the first website sets the account's type. */
export function WebsiteTypeConfirmation({ category, checked, onChange }: { category: AccountCategoryKey; checked: boolean; onChange: (checked: boolean) => void }) {
  const label = websiteTypeLabel(category);
  return <section aria-labelledby="website-type-lock-title" className={cx("mt-7 rounded-card border p-4 text-sm", checked ? "border-primary bg-primary/5" : "border-warning/40 bg-warning-soft")}>
    <h2 className="font-semibold text-foreground" id="website-type-lock-title">{reviewCopy.lockTitle(label)}</h2>
    <p className="mt-1 text-muted-foreground">{reviewCopy.lockIntro(label)}</p>
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      <div><h3 className="font-semibold text-foreground">{reviewCopy.lockedHeading}</h3><ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">{reviewCopy.locked(label).map((line) => <li key={line}>{line}</li>)}</ul></div>
      <div><h3 className="font-semibold text-foreground">{reviewCopy.notLockedHeading}</h3><ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">{reviewCopy.notLocked.map((line) => <li key={line}>{line}</li>)}</ul></div>
    </div>
    <p className="mt-3 text-muted-foreground">{reviewCopy.unsure}</p>
    <label className="mt-3 flex min-h-11 cursor-pointer items-start gap-3 border-t border-border/70 pt-3">
      <input checked={checked} className="mt-0.5 size-5 shrink-0 accent-[var(--primary)]" onChange={(event) => onChange(event.target.checked)} type="checkbox"/>
      <span className="font-medium text-foreground">{reviewCopy.checkbox(label)}</span>
    </label>
  </section>;
}
