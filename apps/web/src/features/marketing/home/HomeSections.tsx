import { useState, type ComponentType, type CSSProperties } from "react";
import { Link } from "react-router";
import type { LucideProps } from "lucide-react";
import { ArrowRight, Banknote, Briefcase, Camera, Coffee, Eye, MapPin, Monitor, MonitorSmartphone, Plus, ShieldCheck, ShoppingBag, Smartphone, Sofa, Sparkles, Store, User, Utensils } from "lucide-react";
import type { HomepageCategoryBandIcon, ResolvedHomepageContent } from "@habesha/contracts";
import { FrameShot, resolveTemplateFrame } from "./HomeHero";
import { marketingPhoto } from "./homeAssets";
import { Accented, HomeImage, HomeLink, Icon } from "./homeUi";

const BAND_ICONS: Readonly<Record<HomepageCategoryBandIcon, ComponentType<LucideProps>>> = {
  coffee: Coffee, utensils: Utensils, user: User, "shopping-bag": ShoppingBag, "monitor-smartphone": MonitorSmartphone,
  banknote: Banknote, store: Store, sparkles: Sparkles, camera: Camera, briefcase: Briefcase, sofa: Sofa, "map-pin": MapPin,
};

/** The scrolling band of business types. The second copy of the list only completes the loop. */
export function HomeCategoryBand({ band }: { band: ResolvedHomepageContent["categoryBand"] }) {
  const items = band.items.filter((item) => item.visible);
  if (items.length === 0) return null;
  const list = (copy: boolean) => <ul aria-hidden={copy || undefined}>{items.map((item) => [
    <li key={item.id}><Icon icon={BAND_ICONS[item.icon]} />{item.label}</li>,
    <li aria-hidden="true" className="lp-star" key={`${item.id}-star`}>✦</li>,
  ])}</ul>;
  return <section aria-label="What you can build" className="lp-band" id="band">
    <div className="lp-marquee">{list(false)}{list(true)}</div>
  </section>;
}

/** The features bento. Tile illustrations are decorative; their sample text is not page content. */
export function HomeFeatures({ features, visibleIds }: { features: ResolvedHomepageContent["features"]; visibleIds?: ReadonlySet<string> }) {
  const [content, local, start, preview] = features.items;
  const extra = features.extraItem;
  const previewDesktop = resolveTemplateFrame({ templateId: "restaurant-heritage", alt: "", decorative: true }, "desktop", "restaurant-heritage", visibleIds);
  const previewPhone = resolveTemplateFrame({ templateId: previewDesktop?.templateId ?? "restaurant-heritage", alt: "", decorative: true }, "mobile", "restaurant-heritage", visibleIds);
  const copy = (item: typeof content, style?: { color: string }) => item && <>
    {item.heading ? <><span className="lp-tag">{item.title}</span><h3 style={style}>{item.heading}</h3></> : <h3 style={style}>{item.title}</h3>}
    <p>{item.description}</p>
  </>;
  return <section aria-labelledby="feat-title" className="lp-features" id="features" tabIndex={-1}>
    <div className="lp-wrap">
      <div className="lp-head"><div><span className="lp-kicker">{features.kicker}</span><h2 className="lp-h-lg" id="feat-title" style={{ marginTop: 14 }}><Accented accent={features.headingAccent} text={features.heading} /></h2></div><p className="lp-lead">{features.description}</p></div>
      <div className="lp-bento">
        <article className="lp-btile lp-t-a">
          <div style={{ display: "grid", gap: 10 }}>{copy(content)}</div>
          <div aria-hidden="true" className="lp-mini-ui">
            <div className="lp-mini-tabs"><span className="lp-on">Menu</span><span>Gallery</span><span>Business info</span></div>
            <div className="lp-mini-row"><HomeImage image={{ ...features.images.contentRow1, decorative: true }} sizes="40px" /><div><b>Jebena buna</b><small>Coffee · featured</small></div><em>180 ETB</em></div>
            <div className="lp-mini-row"><HomeImage image={{ ...features.images.contentRow2, decorative: true }} sizes="40px" /><div><b>Cardamom macchiato</b><small>Coffee</small></div><em>230 ETB</em></div>
            <div className="lp-mini-gallery">{(["bakery-counter", "pastry-shelves", "artisan-bread", "baker-workspace"] as const).map((name) => <img alt="" decoding="async" height={360} key={name} loading="lazy" src={marketingPhoto(name, 480)} width={480} />)}</div>
          </div>
        </article>
        <article className="lp-btile lp-t-b" data-home-parallax-tile>
          <div className="lp-arch"><HomeImage image={features.images.arch} sizes="(max-width: 640px) 90vw, 400px" /></div>
          <div className="lp-copy">{copy(local, { color: "#F6EAD5" })}</div>
        </article>
        <article className="lp-btile lp-t-c">
          {copy(start)}
          <div aria-hidden="true" className="lp-form-mini"><div className="lp-fm-field"><span>Business name</span><b>Buna House Café<span className="lp-caret" /></b></div><div className="lp-cat-row"><span className="lp-on"><Icon icon={Coffee} />Café</span><span><Icon icon={Utensils} />Restaurant</span><span><Icon icon={User} />Personal</span></div></div>
        </article>
        {extra.visible && <article className="lp-btile lp-t-e">
          <span className="lp-tag">{extra.title}</span><h3>{extra.heading}</h3><p>{extra.description}</p>
          <div aria-hidden="true" className="lp-roles"><div className="lp-role"><span className="lp-av" style={{ background: "#4B2F21" }}>SB</span><div><b>Selam</b><small>Billing, team, publishing</small></div><em className="lp-owner">Owner</em></div><div className="lp-role"><span className="lp-av" style={{ background: "#2F5D4F" }}>MA</span><div><b>Mekdes</b><small>Menu and content</small></div><em>Editor</em></div></div>
        </article>}
        <article className="lp-btile lp-t-d">
          <div style={{ display: "grid", gap: 10 }}>{copy(preview)}</div>
          <div aria-hidden="true" className="lp-devices">
            <div className="lp-bf"><div className="lp-bf-bar"><i /><i /><i /><span className="lp-bf-url">Draft preview</span></div><div className="lp-bf-screen lp-pan" style={{ "--pan": "28s", "--pan-to": "-62%" } as CSSProperties}><FrameShot frame={previewDesktop} /></div></div>
            <div className="lp-phone"><div className="lp-phone-screen lp-pan" style={{ "--pan": "24s", "--pan-to": "-40%" } as CSSProperties}><FrameShot frame={previewPhone} /></div></div>
            <div className="lp-dev-toggle"><span className="lp-on"><Icon icon={Monitor} />Desktop</span><span><Icon icon={Smartphone} />Mobile</span></div>
          </div>
        </article>
      </div>
    </div>
  </section>;
}

const TRUST_ICONS = [Banknote, Eye, ShieldCheck] as const;
/** A full-bleed photo that opens up as it scrolls in, with three reassurance cards. */
export function HomeTrust({ trust }: { trust: ResolvedHomepageContent["trust"] }) {
  return <section aria-labelledby="trust-title" className="lp-trust" data-home-reveal id="trust">
    <div className="lp-reveal">
      <HomeImage image={trust.image} sizes="100vw" />
      <div className="lp-reveal-copy lp-on-dark"><span className="lp-kicker">{trust.kicker}</span><h2 className="lp-h-lg" id="trust-title" style={{ marginTop: 14 }}><Accented accent={trust.headingAccent} text={trust.heading} /></h2></div>
      <div className="lp-trust-cards">
        {trust.cards.map((card, index) => <div className="lp-tc" key={`${card.title}-${index}`} style={{ "--k": index } as CSSProperties}><span aria-hidden="true" className="lp-ic"><Icon icon={TRUST_ICONS[index] ?? ShieldCheck} /></span><h3>{card.title}</h3><p>{card.text}</p></div>)}
      </div>
    </div>
  </section>;
}

export function toggleFaqItem(openItems: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(openItems);
  if (next.has(id)) next.delete(id); else next.add(id);
  return next;
}

export function HomeFaq({ faq, showSupportLink }: { faq: ResolvedHomepageContent["faq"]; showSupportLink: boolean }) {
  const items = faq.items.filter((item) => item.enabled);
  const [openItems, setOpenItems] = useState<Set<string>>(() => new Set(items.slice(0, 1).map((item) => item.id)));
  // "Support" in the intro links to the customer support page, as before.
  const supportIndex = faq.intro.lastIndexOf("Support");
  const intro = showSupportLink && supportIndex >= 0
    ? <>{faq.intro.slice(0, supportIndex)}<Link to="/customer/support">Support</Link>{faq.intro.slice(supportIndex + "Support".length)}</>
    : faq.intro;
  return <section aria-labelledby="faq-title" className="lp-faq-sec" id="faq" tabIndex={-1}>
    <div className="lp-wrap lp-faq-grid">
      <div className="lp-faq-aside"><span className="lp-kicker">{faq.kicker}</span><h2 className="lp-h-lg" id="faq-title"><Accented accent={faq.headingAccent} text={faq.heading} /></h2><p className="lp-lead" style={{ fontSize: 16 }}>{intro}</p></div>
      <div className="lp-faq-list">
        {items.map((item) => {
          const open = openItems.has(item.id);
          const triggerId = `faq-${item.id}-trigger`;
          const answerId = `faq-${item.id}-answer`;
          return <div className="lp-faq-item" data-open={open ? "true" : "false"} key={item.id}>
            <button aria-controls={answerId} aria-expanded={open} className="lp-faq-question" id={triggerId} onClick={() => setOpenItems((current) => toggleFaqItem(current, item.id))} type="button"><span className="lp-faq-question-text">{item.question}</span><span aria-hidden="true" className="lp-pm"><Icon icon={Plus} /></span></button>
            <div aria-hidden={!open} className="lp-faq-answer" id={answerId} inert={!open} role="region" aria-labelledby={triggerId}><div className="lp-faq-answer-inner"><p>{item.answer}</p></div></div>
          </div>;
        })}
      </div>
    </div>
  </section>;
}

/** Contact details, shown only when at least one is set. Not part of the prototype; styled to sit between FAQ and the call to action. */
export function HomeContact({ contact }: { contact: ResolvedHomepageContent["contact"] }) {
  const external = { rel: "noopener noreferrer", target: "_blank" } as const;
  const rows = [
    contact.email && <a href={`mailto:${contact.email}`} key="email"><span>Email</span><strong>{contact.email}</strong><Icon icon={ArrowRight} /></a>,
    contact.phone && <a href={`tel:${contact.phone.replace(/[^+\d]/gu, "")}`} key="phone"><span>Phone</span><strong>{contact.phone}</strong><Icon icon={ArrowRight} /></a>,
    contact.whatsapp && <a href={`https://wa.me/${contact.whatsapp.replace(/\D/gu, "")}`} key="whatsapp" {...external}><span>WhatsApp</span><strong>Send a message</strong><Icon icon={ArrowRight} /></a>,
    contact.address && <div className="lp-contact-address" key="address"><span>Address</span><strong>{contact.address}</strong></div>,
    ...([["Facebook", contact.facebook], ["Instagram", contact.instagram], ["Telegram", contact.telegram], ["LinkedIn", contact.linkedin]] as const)
      .filter(([, url]) => url).map(([label, url]) => <a href={url} key={label} {...external}><span>Social</span><strong>{label}</strong><Icon icon={ArrowRight} /></a>),
    ...contact.otherLinks.filter((link) => link.url).map((link) => <a href={link.url} key={`${link.label}-${link.url}`} {...external}><span>More</span><strong>{link.label}</strong><Icon icon={ArrowRight} /></a>),
  ].filter(Boolean);
  if (rows.length === 0) return null;
  return <section aria-labelledby="contact-title" className="lp-contact" id="contact" tabIndex={-1}>
    <div className="lp-wrap lp-contact-grid">
      <div><span className="lp-kicker">Contact</span><h2 className="lp-h-lg" id="contact-title" style={{ marginTop: 14 }}>{contact.heading}</h2><p className="lp-lead" style={{ marginTop: 16 }}>{contact.description}</p></div>
      <div className="lp-contact-list">{rows}</div>
    </div>
  </section>;
}

export function HomeCta({ hero, cta, isShown }: { hero: ResolvedHomepageContent["hero"]; cta: ResolvedHomepageContent["cta"]; isShown: (destination: string) => boolean }) {
  return <section aria-labelledby="cta-title" className="lp-cta-sec" data-home-cta id="cta">
    <div className="lp-wrap"><div className="lp-cta lp-on-dark">
      <div>
        <h2 className="lp-h-lg" id="cta-title"><Accented accent={cta.headingAccent} text={hero.ctaHeading} /></h2>
        <p className="lp-lead">{hero.ctaDescription}</p>
        <div className="lp-hero-cta">
          {isShown(hero.ctaDestination) && <HomeLink className="lp-btn lp-btn-brass lp-btn-lg" destination={hero.ctaDestination}>{hero.ctaButtonLabel}<Icon className="lp-i-arrow" icon={ArrowRight} /></HomeLink>}
          {isShown(cta.secondaryDestination) && <HomeLink className="lp-btn lp-btn-ghost-dark lp-btn-lg" destination={cta.secondaryDestination}>{cta.secondaryLabel}</HomeLink>}
        </div>
      </div>
      <div aria-hidden="true" className="lp-collage">
        <figure className="lp-c1"><HomeImage image={{ ...cta.images.large, decorative: true }} sizes="(max-width: 1080px) 40vw, 240px" /></figure>
        <figure className="lp-c2"><HomeImage image={{ ...cta.images.top, decorative: true }} sizes="(max-width: 1080px) 36vw, 200px" /></figure>
        <figure className="lp-c3"><HomeImage image={{ ...cta.images.bottom, decorative: true }} sizes="160px" /></figure>
      </div>
    </div></div>
  </section>;
}
