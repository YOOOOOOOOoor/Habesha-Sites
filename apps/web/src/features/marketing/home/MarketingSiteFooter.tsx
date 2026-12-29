import { Link } from "react-router";
import { ArrowUp } from "lucide-react";
import type { ResolvedHomepageContent } from "@habesha/contracts";
import type { MarketingAccountStatus } from "./MarketingSiteHeader";
import { BrandPetals } from "@/components/PortalHeaderFrame";
import { HomeLink, Icon, sectionHref } from "./homeUi";

/** The site footer: brand and description, the content's links, account links and help. */
export function MarketingSiteFooter({ footer, contact, onHomepage, accountStatus, visibility }: {
  footer: ResolvedHomepageContent["footer"];
  contact: ResolvedHomepageContent["contact"];
  onHomepage: boolean;
  accountStatus: MarketingAccountStatus;
  visibility: ResolvedHomepageContent["sections"]["visibility"];
}) {
  const year = new Date().getFullYear();
  const copyright = footer.copyrightText.replaceAll("{year}", String(year));
  return <footer className="lp-site-foot">
    <div className="lp-wrap">
      <div className="lp-foot-grid">
        <div>
          <a className="lp-logo" href={onHomepage ? "#top" : "/"}><BrandPetals className="lp-petals" />Habesha Sites</a>
          <p className="lp-foot-about">{footer.description}</p>
        </div>
        {footer.links.length > 0 && <nav aria-label="Product"><h2 className="lp-foot-h">Product</h2>{footer.links.map((link) => <HomeLink destination={link.destination} key={`${link.label}-${link.destination}`} onHomepage={onHomepage}>{link.label}</HomeLink>)}</nav>}
        <nav aria-label="Your website"><h2 className="lp-foot-h">Your website</h2>
          {visibility.steps && <a href={sectionHref("#how-it-works", onHomepage)}>How it works</a>}
          {/* The header carries the one Dashboard link; account links wait for the session check. */}
          {accountStatus === "unauthenticated" && <><Link to="/register">Create an account</Link><Link to="/login">Sign in</Link></>}
        </nav>
        <nav aria-label="Help"><h2 className="lp-foot-h">Help</h2>
          {visibility.faq && <a href={sectionHref("#faq", onHomepage)}>FAQ</a>}
          <Link to="/customer/support">Support</Link>
          {contact.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
        </nav>
      </div>
      <div className="lp-foot-end"><span>{copyright}</span><a href={onHomepage ? "#top" : "#main"}>Back to top<Icon icon={ArrowUp} /></a></div>
    </div>
  </footer>;
}
