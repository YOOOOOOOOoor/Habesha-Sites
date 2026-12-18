import { SiteLink, type SableStoneKit } from "./sableStoneKit";

export function SableStoneFooter({ kit }: { kit: SableStoneKit }) {
  const { contact, identity } = kit.content;
  return <footer className="ss-footer">
    <div className="ss-gingham" aria-hidden="true" />
    <div className="ss-footer-band">
      <p className="ss-footer-wordmark" aria-hidden="true">{identity.name}</p>
      <div className="ss-wrap ss-footer-grid">
        <div className="ss-footer-brand">
          <SiteLink kit={kit} to="/" className="ss-footer-name">{identity.name}</SiteLink>
          <p>{kit.copy?.footerDescription ?? "Good food, generous company, and time well spent."}</p>
        </div>
        {kit.pages.length > 0 && <nav className="ss-footer-nav" aria-label="Footer navigation">
          {kit.pages.map((item) => <SiteLink key={item.path} kit={kit} to={item.path}>{item.label}</SiteLink>)}
        </nav>}
        {(contact?.address || contact?.phone || contact?.email) && <address className="ss-footer-contact">
          {contact?.address && <span>{contact.address}</span>}
          {contact?.phone && <a href={`tel:${contact.phone.replace(/\s+/gu, "")}`}>{contact.phone}</a>}
          {contact?.email && <a href={`mailto:${contact.email}`}>{contact.email}</a>}
        </address>}
      </div>
      <div className="ss-wrap ss-footer-base"><small>{kit.copyright}</small></div>
    </div>
  </footer>;
}
