import { useEffect, useState } from "react";
import type { CustomerWebsiteTypes } from "@habesha/contracts";
import { CustomerPortalCard } from "@/components/CustomerPortalUI";
import { fetchCustomerWebsiteTypes, websiteTypeLabel } from "./websiteTypes";

/** The account's website type, shown read-only in account settings. */
export function AccountWebsiteTypeCard() {
  const [types, setTypes] = useState<CustomerWebsiteTypes | null>();
  useEffect(() => { let live = true; void fetchCustomerWebsiteTypes().then((value) => { if (live) setTypes(value); }).catch(() => { if (live) setTypes(null); }); return () => { live = false; }; }, []);
  if (types === null) return null;
  const account = types?.accountCategory;
  return <CustomerPortalCard aria-labelledby="website-type-heading">
    <h2 className="text-[15px] font-semibold text-foreground" id="website-type-heading">Website type</h2>
    <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground" role="status">
      {!types ? "Loading…"
        : account?.categoryKey ? `${websiteTypeLabel(account.categoryKey)} account. All your websites use ${websiteTypeLabel(account.categoryKey)} designs and prices. This can’t be changed; to build another kind of website, create a separate account.`
        : account?.needsReview ? "Your websites are of more than one type. Our team will confirm your account’s website type with you."
        : "You’ll choose your website type when you create your first website."}
    </p>
  </CustomerPortalCard>;
}
