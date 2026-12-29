import type { ComponentType, CSSProperties } from "react";
import { Link } from "react-router";
import type { LucideProps } from "lucide-react";
import { ArrowDown, ArrowRight, ArrowUpRight, Banknote, Briefcase, Camera, Coffee, Eye, MapPin, Monitor, MonitorSmartphone, Plus, ShieldCheck, ShoppingBag, Smartphone, Sofa, Sparkles, Store, User, Utensils } from "lucide-react";
import type { HomepageCategoryBandIcon, ResolvedHomepageContent } from "@habesha/contracts";
import { useState } from "react";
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

/** The feature tiles. Tile illustrations are decorative; their sample text is not page content. */
export function HomeFeatures({ features, visibleIds }: { features: ResolvedHomepageContent["features"]; visibleIds?: ReadonlySet<string> }) {
  const [content, local, start, preview] = features.items;
  const extra = features.extraItem;
  const previewDesktop = resolveTemplateFrame({ templateId: "restaurant-heritage", alt: "", decorative: true }, "desktop", "restaurant-heritage", visibleIds);
  const previewPhone = resolveTemplateFrame({ templateId: previewDesktop?.templateId ?? "restaurant-heritage", alt: "", decorative: true }, "mobile", "restaurant-heritage", visibleIds);
  const copy = (item: typeof content) => item && <>
    {item.heading ? <><span className="lp-tag">{item.title}</span><h3>{item.heading}</h3></> : <h3>{item.title}</h3>}
    <p>{item.description}</p>
  </>;
  return <section aria-labelledby="feat-title" className="lp-wrap lp-sec lp-features" id="features" tabIndex={-1}>
      <div className="lp-head"><div><h2 id="feat-title"><Accented accent={features.headingAccent} text={features.heading} /></h2></div><p className="lp-lead">{features.description}</p></div>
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
          <div className="lp-copy">{copy(local)}</div>
        </article>
        <article className="lp-btile lp-t-c">
          {copy(start)}
          <div aria-hidden="true" className="lp-form-mini"><div className="lp-fm-field"><span>Business name</span><b>Buna House Café<span className="lp-caret" /></b></div><div className="lp-cat-row"><span className="lp-on"><Icon icon={Coffee} />Café</span><span><Icon icon={Utensils} />Restaurant</span><span><Icon icon={User} />Personal</span></div></div>
        </article>
        {extra.visible && <article className="lp-btile lp-t-e">
          <span className="lp-tag">{extra.title}</span><h3>{extra.heading}</h3><p>{extra.description}</p>
          <div aria-hidden="true" className="lp-roles"><div className="lp-role"><span className="lp-av" style={{ background: "var(--sun)" }}>SB</span><div><b>Selam</b><small>Billing, team, publishing</small></div><em className="lp-owner">Owner</em></div><div className="lp-role"><span className="lp-av" style={{ background: "var(--paper)", color: "var(--ink)" }}>MA</span><div><b>Mekdes</b><small>Menu and content</small></div><em>Editor</em></div></div>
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
  </section>;
}

const TRUST_ICONS = [Banknote, Eye, ShieldCheck] as const;
/** A rounded photo panel with three reassurance cards. */
export function HomeTrust({ trust }: { trust: ResolvedHomepageContent["trust"] }) {
  return <section aria-labelledby="trust-title" className="lp-wrap lp-sec lp-trust" data-home-reveal id="trust">
    <div className="lp-reveal">
      <HomeImage image={trust.image} sizes="100vw" />
      <div className="lp-reveal-copy"><h2 id="trust-title"><Accented accent={trust.headingAccent} text={trust.heading} /></h2></div>
      <div className="lp-trust-cards">
        {trust.cards.map((card, index) => <div className="lp-tc" key={`${card.title}-${index}`} style={{ "--k": index } as CSSProperties}><span aria-hidden="true" className="lp-ic"><Icon icon={TRUST_ICONS[index] ?? ShieldCheck} /></span><h3>{card.title}</h3><p>{card.text}</p></div>)}
      </div>
    </div>
  </section>;
}

export function HomeFaq({ faq, showSupportLink }: { faq: ResolvedHomepageContent["faq"]; showSupportLink: boolean }) {
  const items = faq.items.filter((item) => item.enabled);
  // "Support" in the intro links to the customer support page, as before.
  const supportIndex = faq.intro.lastIndexOf("Support");
  const intro = showSupportLink && supportIndex >= 0
    ? <>{faq.intro.slice(0, supportIndex)}<Link to="/customer/support">Support</Link>{faq.intro.slice(supportIndex + "Support".length)}</>
    : faq.intro;
  return <section aria-labelledby="faq-title" className="lp-wrap lp-sec" id="faq" tabIndex={-1}>
    <div className="lp-faq-grid">
      <div className="lp-faq-aside"><h2 id="faq-title"><Accented accent={faq.headingAccent} text={faq.heading} /></h2><p className="lp-lead">{intro}</p></div>
      <div className="lp-faq-list">
        {items.map((item, index) => <FaqQuestion answer={item.answer} id={item.id} initialOpen={index === 0} key={item.id} question={item.question}/>)}
      </div>
    </div>
  </section>;
}

function FaqQuestion({ id, question, answer, initialOpen }: { id: string; question: string; answer: string; initialOpen: boolean }) {
  const [open, setOpen] = useState(initialOpen);
  return <div className="lp-faq-item" data-open={open} id={`faq-${id}`}>
    <h3><button aria-controls={`faq-answer-${id}`} aria-expanded={open} onClick={() => setOpen((value) => !value)} type="button">{question}<span aria-hidden="true" className="lp-pm"><Icon icon={Plus}/></span></button></h3>
    <div className="lp-faq-answer" id={`faq-answer-${id}`} inert={!open}><div><p>{answer}</p></div></div>
  </div>;
}

/** Contact details, shown only when at least one is set. It sits between FAQ and the call to action. */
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
  return <section aria-labelledby="contact-title" className="lp-wrap lp-sec" id="contact" tabIndex={-1}>
    <div className="lp-contact-grid">
      <div><h2 id="contact-title">{contact.heading}</h2><p className="lp-lead">{contact.description}</p></div>
      <div className="lp-contact-list">{rows}</div>
    </div>
  </section>;
}

export function HomeCta({ hero, cta, isShown }: { hero: ResolvedHomepageContent["hero"]; cta: ResolvedHomepageContent["cta"]; isShown: (destination: string) => boolean }) {
  return <section aria-labelledby="cta-title" className="lp-wrap lp-sec" data-home-cta id="cta">
    <div className="lp-cta">
      <div>
        <h2 id="cta-title"><Accented accent={cta.headingAccent} text={hero.ctaHeading} /></h2>
        <p className="lp-lead">{hero.ctaDescription}</p>
        <div className="lp-hero-cta">
          {isShown(hero.ctaDestination) && <HomeLink className="lp-btn lp-btn-sun" destination={hero.ctaDestination}>{hero.ctaButtonLabel}<span aria-hidden="true" className="lp-btn-dot"><Icon icon={ArrowUpRight} /></span></HomeLink>}
          {isShown(cta.secondaryDestination) && <HomeLink className="lp-btn lp-btn-text" destination={cta.secondaryDestination}>{cta.secondaryLabel}<Icon icon={cta.secondaryDestination.startsWith("#") ? ArrowDown : ArrowUpRight} /></HomeLink>}
        </div>
      </div>
      <div aria-hidden="true" className="lp-collage">
        <figure className="lp-c1"><HomeImage image={{ ...cta.images.large, decorative: true }} sizes="(max-width: 1080px) 40vw, 240px" /></figure>
        <figure className="lp-c2"><HomeImage image={{ ...cta.images.top, decorative: true }} sizes="(max-width: 1080px) 36vw, 200px" /></figure>
        <figure className="lp-c3"><HomeImage image={{ ...cta.images.bottom, decorative: true }} sizes="160px" /></figure>
      </div>
    </div>
  </section>;
}
