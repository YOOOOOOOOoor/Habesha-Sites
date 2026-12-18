import type { ReactNode } from "react";
import { SiteLink, type SableStoneKit } from "./sableStoneKit";
import { ContactLines, HoursCard, MapsLink } from "./SableStoneHome";

type PageEntry = SableStoneKit["content"]["pages"][number] | undefined;

function PageIntro({ kicker, title, text, children }: { kicker: string; title: string; text?: string; children?: ReactNode }) {
  return <section className="ss-page-intro" aria-labelledby="ss-page-title">
    <div className="ss-wrap">
      <p className="ss-hand">{kicker}</p>
      <h1 id="ss-page-title">{title}</h1>
      {text && <p className="ss-page-intro-text">{text}</p>}
      {children}
    </div>
  </section>;
}

export function SableStoneAbout({ kit, page }: { kit: SableStoneKit; page: PageEntry }) {
  const intro = kit.content.introduction;
  const used = new Set([intro?.image?.url].filter(Boolean));
  const extras = (kit.content.gallery ?? []).filter((entry) => entry.url && !used.has(entry.url)).slice(0, 2);
  return <main className="ss-about" id="main-content">
    <PageIntro kicker={kit.text("about.kicker", "A little about us")} title={page?.title ?? "An open door, a thoughtful table."} />
    <section className="ss-intro ss-about-story" aria-label={intro?.title ?? page?.title ?? "Our story"}>
      <div className="ss-wrap ss-intro-grid">
        {intro?.image?.url && <div className={`ss-trio ss-trio--${extras.length}`}>
          <span className="ss-trio-main">{kit.image(intro.image.url, { alt: intro.image.alt })}</span>
          {extras.map((entry, index) => <span key={`${entry.url}-${index}`} className={`ss-trio-extra ss-trio-extra--${index}`}>{kit.image(entry.url, { alt: entry.alt })}</span>)}
        </div>}
        <div className="ss-intro-copy">
          {intro?.title && <h2>{intro.title}</h2>}
          {(page?.content || intro?.body) && <p className="ss-lede ss-lede--strong">{page?.content ?? intro?.body}</p>}
          {page?.content && intro?.body && <p className="ss-lede">{intro.body}</p>}
          <p className="ss-lede">{kit.text("about.body", "We work closely with the people who grow, catch, and make what comes to our kitchen. The result is a dining room shaped by the season and the people around the table.")}</p>
          <SiteLink kit={kit} to="/menu" className="ss-pill ss-pill--primary">{kit.text("about.link", "Explore the menu")} <span aria-hidden="true">→</span></SiteLink>
        </div>
      </div>
    </section>
    <section className="ss-quote-band ss-patterned" aria-label={kit.text("about.quoteLabel", "In our words")}>
      <div className="ss-wrap">
        <span className="ss-quote-band-mark" aria-hidden="true">“</span>
        <blockquote><p>{kit.text("about.quote", "The best evenings never need to be hurried.")}</p></blockquote>
      </div>
    </section>
  </main>;
}

export function SableStoneGallery({ kit, page }: { kit: SableStoneKit; page: PageEntry }) {
  const captions = kit.text("gallery.captions", "At the table|From the pass|A place to gather|In season").split("|");
  const images = (kit.content.gallery ?? []).filter((entry) => entry.url);
  return <main className="ss-gallery-page" id="main-content">
    <PageIntro kicker={kit.text("gallery.kicker", "The room, the table, the season")} title={page?.title ?? "A few moments with us."} text={page?.content} />
    <section className="ss-gallery-wall" aria-label={page?.title ?? "Gallery"}>
      <div className="ss-wrap">
        {images.length
          ? <div className="ss-masonry">{images.map((entry, index) => <figure key={`${entry.url}-${index}`} className={`ss-masonry-item ss-masonry-item--${index % 3}`}>
            {kit.image(entry.url, { alt: entry.alt })}
            <figcaption>{entry.caption ?? captions[index % Math.max(captions.length, 1)]}</figcaption>
          </figure>)}</div>
          : <p className="ss-empty">{kit.text("gallery.empty", "Photos of the room are coming soon.")}</p>}
      </div>
    </section>
  </main>;
}

export function SableStoneTeam({ kit, page }: { kit: SableStoneKit; page: PageEntry }) {
  const members = kit.content.modules.team?.members ?? [];
  return <main className="ss-team" id="main-content">
    <PageIntro kicker={kit.text("team.kicker", "The people behind the evening")} title={page?.title ?? "A good room takes a good team."} text={page?.content} />
    <section className="ss-team-section" aria-label={page?.title ?? "Our team"}>
      <div className="ss-wrap">
        {members.length
          ? <div className="ss-team-grid">{members.map((member) => <article className="ss-team-card" key={member.id}>
            <span className="ss-team-portrait">{kit.image(member.image?.url, { alt: member.image?.alt })}</span>
            {member.role && <p className="ss-eyebrow">{member.role}</p>}
            <h2>{member.name}</h2>
            {member.biography && <p className="ss-team-bio">{member.biography}</p>}
          </article>)}</div>
          : <p className="ss-empty">{kit.text("team.empty", "Our team will be introduced here soon.")}</p>}
      </div>
    </section>
  </main>;
}

export function SableStoneContact({ kit, page }: { kit: SableStoneKit; page: PageEntry }) {
  const image = kit.content.introduction?.image ?? kit.content.hero?.image;
  return <main className="ss-contact" id="main-content">
    <PageIntro kicker={kit.text("contact.kicker", "Find your way to us")} title={page?.title ?? "We’ll keep a place for you."} text={page?.content} />
    <section className="ss-visit ss-contact-visit" aria-label={kit.text("contact.detailsLabel", "Address, phone and opening hours")}>
      <div className="ss-wrap ss-visit-grid">
        <div className="ss-visit-copy">
          <ContactLines kit={kit} />
          <div className="ss-actions"><MapsLink kit={kit} /></div>
          {image?.url && <span className="ss-contact-photo">{kit.image(image.url, { alt: image.alt })}</span>}
        </div>
        <HoursCard kit={kit} level={2} />
      </div>
    </section>
  </main>;
}
