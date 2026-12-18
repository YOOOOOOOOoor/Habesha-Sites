import type { PersonalWebsiteContentV1 } from "@habesha/contracts";
import type { PublicRendererContext } from "../rendererRegistry";
import { PublicEntranceReveal } from "@/features/marketing/PublicEntranceReveal";
import { colorVariables } from "@/features/websites/ColorCombinationsPanel";
import { isStudioSectionHidden, pickFeatured } from "../studioSettings";
import "./personalTemplates.css";

const brandImages = {
  hero: { url: "/assets/personal-brand-hero.webp", alt: "Black and white studio portrait of a woman" },
  story: { url: "/assets/personal-brand-story.webp", alt: "Artist’s studio with a desk, chair, and large window" },
  projects: [
    { url: "/assets/personal-brand-studio-session.webp", alt: "Photographer making a portrait during a studio session" },
    { url: "/assets/personal-brand-photographer-work.webp", alt: "Photographer holding a vintage camera outdoors" },
  ],
  gallery: [
    { url: "/assets/personal-brand-gallery-reading.webp", alt: "Woman reading beside a window", caption: "A quieter kind of afternoon" },
    { url: "/assets/personal-brand-gallery-architecture.webp", alt: "Quiet white interior with a staircase and window", caption: "Light finding its way in" },
    { url: "/assets/personal-brand-gallery-photographer.webp", alt: "Woman making a photograph outdoors", caption: "Looking a little closer" },
  ],
};

type PersonalImage = { url: string; alt?: string; caption?: string };
function isTemplateImage(source?: PersonalImage) {
  return !source?.url || source.url.startsWith("/assets/personal-") || source.url.startsWith("/assets/brand-");
}

export function PersonalBrandRenderer({ context }: { context: PublicRendererContext }) {
  const content = context.content as PersonalWebsiteContentV1;
  const modules = content.modules;
  const person = modules.personal;
  const appearance = person?.appearance?.palette;
  const paletteStyle = appearance ? colorVariables(appearance, "--pb") : undefined;
  /** Sections the owner switched off in the editor; their content is kept. Featured stories lead the work grid. */
  const shown = (key: string) => !isStudioSectionHidden(content, key);
  const allWorks = modules.portfolio?.projects ?? [];
  const works = pickFeatured(content, allWorks, (work) => work.id, (items) => items);
  for (const work of allWorks) if (!works.includes(work)) works.push(work);
  const navigation = content.navigation.filter((item) => { const anchor = /#([\w-]+)$/u.exec(item.href)?.[1]; return !anchor || shown(anchor === "story" ? "about" : anchor); });
  const services = modules.services?.items ?? [];
  const testimonials = modules.testimonials?.items ?? [];
  const gallery = content.gallery?.length ? content.gallery : brandImages.gallery;
  const email = content.contact?.email;
  const imageAlt = (source: PersonalImage | undefined, fallback: string) => source && !isTemplateImage(source) ? source.alt || fallback : fallback;
  const resolve = (source?: PersonalImage, fallback?: { url: string; alt: string }) => {
    const selected = source && !isTemplateImage(source) ? source : fallback;
    return selected ? context.media.resolve(selected) : undefined;
  };
  const siteBase = (() => {
    const path = new URL(context.navigation.path, "https://habesha.invalid").pathname;
    return path.split("/").slice(0, 3).join("/");
  })();
  const navHref = (href: string) => href.startsWith("#") ? siteBase + href : href === "/" ? siteBase : href.startsWith("/#") ? siteBase + href.slice(1) : href.startsWith("/") ? siteBase + href : /^(?:https?:|mailto:|tel:|\/\/)/iu.test(href) ? href : siteBase + "/" + href.replace(/^\.\//u, "");

  if (context.personalPage && context.personalPage.path !== "/") {
    return <main className="personal-brand public-marketing" style={paletteStyle} data-template-renderer="personal-brand" data-disable-animations={content.settings?.disableAnimations ? "true" : undefined} data-personal-page={context.personalPage.path}>
      <header className="pb-nav"><a href={siteBase}>{content.identity.logo?.url && <img className="pb-logo-image" alt={content.identity.logo.alt ?? content.identity.name} src={context.media.resolve(content.identity.logo)} />}{content.identity.name}<span> / NOTES FROM A LIFE IN PROGRESS</span></a><nav aria-label="Main navigation">{navigation.map((item, index) => <a href={navHref(item.href)} key={item.href + index}>{item.label}</a>)}</nav></header>
      <PublicEntranceReveal><article className="pb-custom-page"><p className="pb-eyebrow">{person?.profession ?? content.identity.tagline ?? "A personal journal"}</p><h1>{context.personalPage.title}</h1>{context.personalPage.image?.url && <figure><img alt={context.personalPage.image.alt ?? ""} onError={(event) => { event.currentTarget.style.display = "none"; }} src={resolve(context.personalPage.image)} />{context.personalPage.image.caption && <figcaption>{context.personalPage.image.caption}</figcaption>}</figure>}<div className="pb-custom-page__body">{context.personalPage.content || "A new story begins here."}</div></article></PublicEntranceReveal>
      <footer className="pb-footer"><span>{content.identity.name}</span><span>{person?.location ?? "Independent practice"}</span><SocialLinks social={content.social} /><a href={siteBase + "#top"}>↑ Top</a></footer>
    </main>;
  }

  return <main className="personal-brand public-marketing" style={paletteStyle} data-template-renderer="personal-brand" data-disable-animations={content.settings?.disableAnimations ? "true" : undefined}>
    <header className="pb-nav"><a href="#top">{content.identity.logo?.url && <img className="pb-logo-image" alt={content.identity.logo.alt ?? content.identity.name} src={context.media.resolve(content.identity.logo)} />}{content.identity.name}<span> / NOTES FROM A LIFE IN PROGRESS</span></a><nav aria-label="Main navigation">{navigation.map((item, index) => <a href={navHref(item.href)} key={item.href + index}>{item.label}</a>)}</nav></header>

    <section className="pb-hero" id="top">
      <PublicEntranceReveal className="pb-reveal"><div className="pb-hero-copy">
        <p className="pb-eyebrow"><span className="pb-hero-star" aria-hidden="true">✳</span>{person?.profession ?? content.identity.tagline ?? "Independent creator"}{person?.location ? " · " + person.location : ""}</p>
        <h1>{content.hero?.title || "A closer look at life, by " + content.identity.name + "."}</h1>
        <p>{content.hero?.text || "Notes on the people, places, and ideas that stay with us."}</p>
        <a className="pb-link" href={content.hero?.primaryAction?.href ?? "#work"}>{content.hero?.primaryAction?.label ?? "Come take a look"} <span aria-hidden="true">↗</span></a>
        <SocialLinks social={content.social} className="pb-hero-social" />
        <span className="pb-edition">A PERSONAL JOURNAL · VOL. 01</span>
      </div></PublicEntranceReveal>
      <PublicEntranceReveal className="pb-reveal pb-reveal--portrait"><div className="pb-hero-image">
        <img onError={(event) => { event.currentTarget.style.display = "none"; }} alt={imageAlt(content.hero?.image, brandImages.hero.alt)} src={resolve(content.hero?.image, brandImages.hero)} />
        <span className="pb-image-caption">{content.hero?.image?.caption ?? person?.location ?? "A point of view, collected over time"}</span><span className="pb-photo-index">FIG. 01</span>
      </div></PublicEntranceReveal>
      <span className="pb-hero-ornament" aria-hidden="true">L.</span>
    </section>

    {shown("about") && <section className="pb-story" id="about">
      <PublicEntranceReveal className="pb-reveal"><div className="pb-story-heading" id="story"><p className="pb-eyebrow">01 / The person behind the pictures</p><h2>{content.introduction?.title || "A practice of paying attention"}</h2><span className="pb-story-scribble" aria-hidden="true">✳</span></div></PublicEntranceReveal>
      <PublicEntranceReveal className="pb-reveal"><div className="pb-story-body">
        <img onError={(event) => { event.currentTarget.style.display = "none"; }} alt={imageAlt(content.introduction?.image, brandImages.story.alt)} loading="lazy" src={resolve(content.introduction?.image, brandImages.story)} />
        {content.introduction?.image?.caption && <span className="pb-story-caption">{content.introduction.image.caption}</span>}
        <p>{content.introduction?.body || person?.story || "I make space for good conversations, slow looking, and work with a little more meaning in it."}</p>
        <span>{person?.availability ?? "Available for select collaborations"}</span>
      </div></PublicEntranceReveal>
    </section>}

    {shown("work") && <section className="pb-work" id="work">
      <PublicEntranceReveal className="pb-reveal"><div className="pb-work-head"><div><p className="pb-eyebrow">02 / Collected moments & collaborations</p><h2>Selected work<span aria-hidden="true">.</span></h2></div><a href="#contact">Work with me ↗</a></div></PublicEntranceReveal>
      {works.length ? <div className="pb-work-grid">{works.map((work, index) => {
        const fallback = brandImages.projects[index];
        const source = resolve(work.image, fallback);
        return <PublicEntranceReveal className="pb-reveal pb-reveal--work" key={work.id}><article className={"pb-work-card pb-work-card--" + Math.min(index + 1, 3)}>
          <a href={work.href ?? "#contact"} aria-label={"Read " + work.title}>
            {source ? <img onError={(event) => { event.currentTarget.style.display = "none"; }} alt={imageAlt(work.image, fallback?.alt || work.title)} loading="lazy" src={source} /> : <div className="pb-image-placeholder">{work.title}</div>}
            <span className="pb-work-arrow" aria-hidden="true">↗</span>
          </a>
          {work.image?.caption && <p className="pb-image-caption-text">{work.image.caption}</p>}
          <p className="pb-eyebrow">{work.description ? "STORY / COLLABORATION" : "SELECTED WORK"}</p><h3>{work.title}</h3><p>{work.description || "A selected collaboration. More details coming soon."}</p>
        </article></PublicEntranceReveal>;
      })}</div> : <p className="pb-empty">A collection of recent stories and collaborations will appear here.</p>}
    </section>}

    {shown("services") && <section className="pb-services" id="services">
      <PublicEntranceReveal className="pb-reveal"><div className="pb-services-heading"><p className="pb-eyebrow">03 / Ways we can work together</p><h2>Good work,<br />in good company.</h2></div></PublicEntranceReveal>
      {services.length ? <div className="pb-service-grid">{services.map((service, index) => {
        const serviceImage = service.image ? resolve(service.image) : undefined;
        return <PublicEntranceReveal className="pb-reveal pb-reveal--service" key={service.id}><article className={"pb-service-card pb-service-card--" + ((index % 2) + 1)}>
          {serviceImage && <img onError={(event) => { event.currentTarget.style.display = "none"; }} alt={service.image?.alt ?? service.name} loading="lazy" src={serviceImage} />}
          {service.image?.caption && <p className="pb-image-caption-text">{service.image.caption}</p>}
          <span className="pb-service-number">0{index + 1}</span><h3>{service.name}</h3><p>{service.description || "Get in touch to talk through a project."}</p>{service.action && <a href={service.action.href}>{service.action.label} ↗</a>}
        </article></PublicEntranceReveal>;
      })}</div> : <p className="pb-empty">Add a service to show the ways you like to work with people.</p>}
    </section>}

    {shown("journal") && <section className="pb-gallery" id="journal">
      <PublicEntranceReveal className="pb-reveal"><div className="pb-gallery-heading"><p className="pb-eyebrow">04 / A few frames in between</p><h2>Life in the<br /><em>margins.</em></h2><span aria-hidden="true">A VISUAL NOTEBOOK</span></div></PublicEntranceReveal>
      <PublicEntranceReveal className="pb-reveal pb-reveal--gallery"><div className="pb-gallery-grid">{gallery.map((item, index) => {
        const fallback = brandImages.gallery[index];
        return <figure className={"pb-gallery-frame pb-gallery-frame--" + ((index % 3) + 1)} key={item.url + index}>
          <img onError={(event) => { event.currentTarget.style.display = "none"; }} alt={imageAlt(item, fallback?.alt || "Selected editorial photograph")} loading="lazy" src={resolve(item, fallback)} />
          {item.caption && <figcaption>{item.caption}</figcaption>}
        </figure>;
      })}</div></PublicEntranceReveal>
    </section>}

    {shown("testimonials") && testimonials.length > 0 && <PublicEntranceReveal className="pb-reveal"><section className="pb-testimonials">
      <p className="pb-eyebrow">05 / Kind words from good people</p>
      {testimonials.map((item, index) => <figure key={item.id}><span className="pb-quote-mark" aria-hidden="true">“</span><blockquote>{item.quote}</blockquote><figcaption><span>0{index + 1}</span>{item.author}{item.attribution ? " · " + item.attribution : ""}</figcaption></figure>)}
    </section></PublicEntranceReveal>}

    <PublicEntranceReveal className="pb-reveal"><section className="pb-contact" id="contact">
      <div className="pb-contact-orbit" aria-hidden="true">✳</div>
      <p className="pb-eyebrow">06 / For notes, ideas, and good projects</p><h2>Let’s start<br /><em>a conversation.</em></h2>
      <div className="pb-contact-details">
        {email ? <a href={"mailto:" + email}>{email}<span aria-hidden="true">↗</span></a> : <p>Add an email address so people can reach you.</p>}
        {content.contact?.phone && <a href={"tel:" + content.contact.phone}>{content.contact.phone}<span aria-hidden="true">↗</span></a>}
        {content.contact?.address && <p>{content.contact.address}</p>}
        {content.contact?.hours?.map((item, index) => <p key={"hours-" + index}>{item.label}: {item.value}</p>)}
        <SocialLinks social={content.social} className="pb-contact-social" />
      </div>
    </section></PublicEntranceReveal>

    <footer className="pb-footer"><span>{content.identity.name}</span><span>{person?.location ?? "Independent practice"}</span><a href="#top">↑ Top</a></footer>
  </main>;
}

function SocialLinks({ social, className = "" }: { social?: PersonalWebsiteContentV1["social"]; className?: string }) {
  const entries = Object.entries(social ?? {});
  if (!entries.length) return null;
  return <div className={"pb-social-links " + className} aria-label="Social links">{entries.map(([network, href]) => <a href={href} key={network} rel="noreferrer" target="_blank">{network}<span aria-hidden="true">↗</span></a>)}</div>;
}
