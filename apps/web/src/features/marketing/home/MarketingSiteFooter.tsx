import { Link } from "react-router";
import { Coffee } from "lucide-react";
import type { ResolvedHomepageContent } from "@habesha/contracts";
import type { MarketingAccountStatus } from "./MarketingSiteHeader";
import { HomeLink, Icon, sectionHref } from "./homeUi";

/** The dark site footer: brand and description, the content's links, account links, help, and the large wordmark. */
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
          <a className="lp-logo" href={onHomepage ? "#top" : "/"} style={{ color: "#F3EEE6" }}><span className="lp-logo-mark"><Icon className="lp-i-18" icon={Coffee} /></span>Ethio Sites</a>
          <p className="lp-foot-about">{footer.description}</p>
        </div>
        {footer.links.length > 0 && <nav aria-label="Product"><h2 className="lp-foot-h">Product</h2>{footer.links.map((link) => <HomeLink destination={link.destination} key={`${link.label}-${link.destination}`} onHomepage={onHomepage}>{link.label}</HomeLink>)}</nav>}
        <nav aria-label="Your website"><h2 className="lp-foot-h">Your website</h2>
          {visibility.steps && <a href={sectionHref("#how-it-works", onHomepage)}>How it works</a>}
          {/* The header carries the one Dashboard link; account links wait for the session check. */}
          {accountStatus === "unauthenticated" && <><Link to="/customer/register">Create an account</Link><Link to="/customer/login">Sign in</Link></>}
        </nav>
        <nav aria-label="Help"><h2 className="lp-foot-h">Help</h2>
          {visibility.faq && <a href={sectionHref("#faq", onHomepage)}>FAQ</a>}
          <Link to="/customer/support">Support</Link>
          {contact.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
        </nav>
      </div>
      <div className="lp-foot-big"><span aria-hidden="true" className="lp-word">Ethio <span className="lp-serif">Sites</span></span><span style={{ fontSize: 13, color: "#8F897E" }}>{copyright}</span></div>
    </div>
  </footer>;
}
