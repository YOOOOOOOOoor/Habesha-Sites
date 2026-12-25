import { ExternalLink, Pencil, Settings } from "lucide-react";
import { Link } from "react-router";
import type { CustomerDashboard } from "@habesha/contracts";
import { CustomerPortalStatusBadge } from "@/components/CustomerPortalUI";
import { buttonClassName } from "@/components/ui/button";
import { guidance } from "@/content/guidance";
import { getPublicWebsiteUrl } from "@/features/websites/publicWebsiteUrl";
import { shortWebsiteLabels } from "./CustomerWebsiteCard";
import { WebsiteThumbnail, websiteTemplateName } from "./WebsiteThumbnail";

type CustomerWebsite = CustomerDashboard["websites"][number];

/** The card that opens the overview: one website's name, status and main actions beside a picture of its design. */
export function CustomerWebsiteHero({ website, unpublishedChanges }: { website: CustomerWebsite; unpublishedChanges?: boolean }) {
  const name = website.businessName?.trim() || website.slug;
  const status = website.access.website.status;
  const isPublic = status === "publicly_accessible";
  const canEdit = website.access.editing.available && website.membershipRole !== "viewer";
  const base = `/customer/websites/${encodeURIComponent(website.id)}`;
  const templateName = websiteTemplateName(website);
  const statusLine = isPublic ? unpublishedChanges ? "Live, with changes to publish" : "Live website" : status === "unpublished" ? "Not published yet" : "Not available to visitors";
  const screen = <><span className="site-hero-bar"><i/><i/><i/><span>/site/{website.slug}</span></span><WebsiteThumbnail website={website}/></>;
  return <section aria-label={`Website: ${name}`} className="site-hero">
    <div className="site-hero-copy">
      <CustomerPortalStatusBadge className={isPublic ? "bg-[#adf4d8]! text-[#0e4335]!" : ""} tone={status === "unpublished" ? "accent" : isPublic ? "success" : "error"}>{shortWebsiteLabels[status]}</CustomerPortalStatusBadge>
      <h2>{name}</h2>
      <p className="text-sm text-muted-foreground">{templateName ? <>{templateName} <span aria-hidden="true">·</span> </> : null}{statusLine}</p>
      <div className="mt-5 flex flex-wrap gap-2 sm:mt-6">
        {canEdit && <Link className={buttonClassName()} to={`${base}/editor`}><Pencil aria-hidden="true" size={16}/>{guidance.actions.editWebsite}</Link>}
        {isPublic ? <a aria-label={`View website: ${name} (opens public site in a new tab)`} className={buttonClassName({ variant: "secondary", className: "bg-background! border-transparent!" })} href={getPublicWebsiteUrl(website.slug)} rel="noreferrer" target="_blank"><ExternalLink aria-hidden="true" size={16}/>View website</a>
          : website.membershipRole === "owner" ? <Link className={buttonClassName({ variant: "secondary", className: "bg-background! border-transparent!" })} to={`${base}/settings`}><Settings aria-hidden="true" size={16}/>Settings</Link>
          : !canEdit && <Link className={buttonClassName({ variant: "secondary", className: "bg-background! border-transparent!" })} to={`${base}/editor`}>View website</Link>}
      </div>
    </div>
    <div aria-hidden="true" className="site-hero-screen">{screen}</div>
  </section>;
}
