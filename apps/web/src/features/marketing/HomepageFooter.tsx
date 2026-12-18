import type { MouseEvent } from "react";
import { Coffee } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router";
import type { HomepageContent } from "@habesha/contracts";
import { PublicEntranceReveal } from "@/features/marketing/PublicEntranceReveal";
import { isHomepageDestinationAvailable } from "@/features/marketing/homepageSectionNavigation";
import "@/styles/homepageFooter.css";

export function HomepageFooter({ homepage, showCustomerLinks, sectionLinksReady = true }: { homepage: HomepageContent; showCustomerLinks: boolean; sectionLinksReady?: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const handleHomepageSectionClick = (event: MouseEvent<HTMLAnchorElement>, sectionId: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (location.pathname === "/") {
      const section = document.getElementById(sectionId);
      if (section) {
        section.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
        window.requestAnimationFrame(() => section.focus({ preventScroll: true }));
      }
      return;
    }
    navigate("/", { state: { scrollToHomepageSection: sectionId }, preventScrollReset: true });
  };
  return <footer className="homepage-footer">
    <PublicEntranceReveal once className="homepage-entrance-group"><div className="homepage-footer__inner">
      <div className="homepage-footer__brand">
        <Link to="/"><span className="homepage-footer__brand-icon"><Coffee aria-hidden="true" size={16} /></span>Ethio Sites</Link>
        <p>{homepage.footer.description}</p>
        <div aria-label="Contact information" className="homepage-footer__contact">
          {homepage.contact.email && <a href={`mailto:${homepage.contact.email}`}>{homepage.contact.email}</a>}
          {homepage.contact.phone && <a href={`tel:${homepage.contact.phone.replace(/[^+\d]/gu, "")}`}>{homepage.contact.phone}</a>}
          {homepage.contact.address && <span>{homepage.contact.address}</span>}
        </div>
      </div>
      <nav className="homepage-footer__links" aria-label="Footer navigation">
        <div className="homepage-footer__group">
          <h2>Product</h2>
          <Link to="/templates">Templates</Link>
          {homepage.footer.links.filter(({ destination }) => isHomepageDestinationAvailable(destination, homepage.sections, sectionLinksReady)).map(({ label, destination }) => {
            const sectionId = destination.startsWith("#") ? destination.slice(1) : undefined;
            return sectionId
              ? <Link key={`${label}-${destination}`} onClick={(event) => handleHomepageSectionClick(event, sectionId)} to={`/${destination}`}>{label}</Link>
              : <Link key={`${label}-${destination}`} to={destination}>{label}</Link>;
          })}
        </div>
        {showCustomerLinks && <>
          <div className="homepage-footer__group">
            <h2>Get started</h2>
            <Link to="/customer/register">Create an account</Link>
            <Link to="/customer/login">Customer sign in</Link>
          </div>
          <div className="homepage-footer__group">
            <h2>Help</h2>
            <Link to="/customer/support">Support</Link>
          </div>
        </>}
      </nav>
      <p aria-hidden="true" className="homepage-footer__wordmark">Ethio <span>Websites</span></p>
      <div className="homepage-footer__copyright">{homepage.footer.copyrightText.replace("{year}", String(new Date().getFullYear()))}</div>
    </div></PublicEntranceReveal>
  </footer>;
}
