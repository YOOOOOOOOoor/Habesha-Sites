import { useEffect, useState } from "react";
import type { CustomerWebsiteTypes } from "@habesha/contracts";
import { CustomerPortalCard } from "@/components/CustomerPortalUI";
import { fetchCustomerWebsiteTypes } from "./websiteTypes";

/** Explains that each website chooses its type independently. */
export function AccountWebsiteTypeCard() {
  const [types, setTypes] = useState<CustomerWebsiteTypes | null>();
  useEffect(() => { let live = true; void fetchCustomerWebsiteTypes().then((value) => { if (live) setTypes(value); }).catch(() => { if (live) setTypes(null); }); return () => { live = false; }; }, []);
  if (types === null) return null;
  return <CustomerPortalCard aria-labelledby="website-type-heading">
    <h2 className="text-[15px] font-semibold text-foreground" id="website-type-heading">Website type</h2>
    <p className="mt-0.5 text-[13px] leading-5 text-muted-foreground" role="status">
      {!types ? "Loading…" : "Each website has its own type and design options. Select a type when you create a website. Plan checkout still uses the existing account-level pricing until per-website billing is introduced."}
    </p>
  </CustomerPortalCard>;
}
