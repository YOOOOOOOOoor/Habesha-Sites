import type { PersonalWebsiteContentV1 } from "@habesha/contracts";
import type { PublicRendererContext } from "../rendererRegistry";
import { PublicEntranceReveal } from "@/features/marketing/PublicEntranceReveal";
import { colorVariables } from "@/features/websites/ColorCombinationsPanel";
import "./personalTemplates.css";

const portfolioImages = {
  hero: { url: "/assets/personal-portfolio-hero.webp", alt: "Laptop showing a code editor on a developer’s desk" },
  about: { url: "/assets/personal-portfolio-about.webp", alt: "Minimal interior workspace with a desk and laptop" },
  projects: [
    { url: "/assets/personal-portfolio-field-notes.webp", alt: "Laptop, notebook, and keyboard arranged on a clean desk" },
    { url: "/assets/personal-portfolio-brightpath.webp", alt: "Photo editing workspace with a laptop, tablet, and mouse" },
    { url: "/assets/personal-portfolio-civic-map.webp", alt: "Minimal modern home office with a laptop and wooden desk" },
  ],
};

type PersonalImage = { url: string; alt?: string };
function isTemplateImage(source?: PersonalImage) {
  return !source?.url || source.url.startsWith("/assets/personal-") || source.url.startsWith("/assets/portfolio-");
}

export function PersonalPortfolioRenderer({ context }: { context: PublicRendererContext }) {
  const content = context.content as PersonalWebsiteContentV1;
  const modules = content.modules;
  const person = modules.personal;
  const appearance = person?.appearance?.palette;
  const paletteStyle = appearance ? colorVariables(appearance, "--pp") : undefined;
  const projects = modules.portfolio?.projects ?? [];
  const skills = modules.skills?.items ?? [];
  const experience = modules.experience?.items ?? [];
  const education = modules.education?.items ?? [];
  const email = content.contact?.email;
  const imageAlt = (source: PersonalImage | undefined, fallback: string) => source && !isTemplateImage(source) ? source.alt || fallback : fallback;
  const image = (source?: PersonalImage, fallback?: { url: string; alt: string }) => {
    const selected = source && !isTemplateImage(source) ? source : fallback;
    return selected ? context.media.resolve(selected) : undefined;
  };
  const siteBase = (() => {
    const path = new URL(context.navigation.path, "https://habesha.invalid").pathname;
    return path.split("/").slice(0, 3).join("/");
  })();
  const navHref = (href: string) => href.startsWith("#") ? siteBase + href : href === "/" ? siteBase : href.startsWith("/#") ? siteBase + href.slice(1) : href.startsWith("/") ? siteBase + href : /^(?:https?:|mailto:|tel:|\/\/)/iu.test(href) ? href : siteBase + "/" + href.replace(/^\.\//u, "");

  if (context.personalPage && context.personalPage.path !== "/") {
    return <main className="personal-portfolio public-marketing" style={paletteStyle} data-template-renderer="personal-portfolio" data-disable-animations={content.settings?.disableAnimations ? "true" : undefined} data-personal-page={context.personalPage.path}>
      <header className="pp-nav"><a className="pp-wordmark" href={siteBase}>{content.identity.logo?.url && <img className="pp-logo-image" alt={content.identity.logo.alt ?? content.identity.name} src={context.media.resolve(content.identity.logo)} />}{content.identity.name}</a><nav aria-label="Main navigation">{content.navigation.map((item, index) => <a href={navHref(item.href)} key={item.href + index}>{item.label}</a>)}</nav><a className="pp-nav-cta" href={navHref("/#contact")}>Let’s talk <span aria-hidden="true">↗</span></a></header>
      <PublicEntranceReveal><article className="pp-custom-page"><p className="pp-kicker">{person?.profession ?? content.identity.tagline ?? "Selected writing"}</p><h1>{context.personalPage.title}</h1>{context.personalPage.image?.url && <figure><img alt={context.personalPage.image.alt ?? ""} onError={(event) => { event.currentTarget.style.display = "none"; }} src={image(context.personalPage.image)} />{context.personalPage.image.caption && <figcaption>{context.personalPage.image.caption}</figcaption>}</figure>}<div className="pp-custom-page__body">{context.personalPage.content || "This page is ready for your story."}</div></article></PublicEntranceReveal>
      <footer className="pp-footer"><span>{content.identity.name}</span><span>{person?.profession ?? content.identity.tagline ?? "Independent professional"}</span><SocialLinks social={content.social} /><a href={siteBase + "#top"}>Back to top ↑</a></footer>
    </main>;
  }

  return <main className="personal-portfolio public-marketing" style={paletteStyle} data-template-renderer="personal-portfolio" data-disable-animations={content.settings?.disableAnimations ? "true" : undefined}>
    <header className="pp-nav">
      <a className="pp-wordmark" href="#top">{content.identity.logo?.url ? <img className="pp-logo-image" alt={content.identity.logo.alt ?? content.identity.name} src={context.media.resolve(content.identity.logo)} /> : <span className="pp-mark" aria-hidden="true">✳</span>}{content.identity.name}</a>
      <nav aria-label="Main navigation">{content.navigation.map((item, index) => <a href={navHref(item.href)} key={item.href + index}>{item.label}</a>)}</nav>
      <a className="pp-nav-cta" href="#contact">Let’s talk <span aria-hidden="true">↗</span></a>
    </header>

    <section className="pp-hero" id="top">
      <PublicEntranceReveal className="pp-reveal"><div className="pp-hero-copy">
        <p className="pp-kicker"><span className="pp-status-dot" aria-hidden="true" />{person?.profession ?? content.identity.tagline ?? "Independent professional"}{person?.location ? " · " + person.location : ""}</p>
        <h1>{content.hero?.title || "Hello, I’m " + content.identity.name + "."}</h1>
        <p className="pp-lede">{content.hero?.text || "I bring ideas into focus and make useful things with thoughtful people."}</p>
        <div className="pp-actions"><a className="pp-button" href={content.hero?.primaryAction?.href ?? "#work"}>{content.hero?.primaryAction?.label ?? "Explore my work"} <span aria-hidden="true">↗</span></a><a className="pp-text-link" href={content.hero?.secondaryAction?.href ?? "#contact"}>{content.hero?.secondaryAction?.label ?? "Get in touch"}</a></div>
        <SocialLinks social={content.social} className="pp-hero-social" />
      </div></PublicEntranceReveal>
      <PublicEntranceReveal className="pp-reveal pp-reveal--image"><div className="pp-hero-art">
        <img alt={imageAlt(content.hero?.image, portfolioImages.hero.alt)} onError={(event) => { event.currentTarget.style.display = "none"; }} src={image(content.hero?.image, portfolioImages.hero)} />
        <span className="pp-art-label"><i aria-hidden="true">✳</i>{content.hero?.image?.caption ?? "Selected work · 2022—25"}</span><span className="pp-art-index">01 / 04</span>
      </div></PublicEntranceReveal>
      <span className="pp-side-note">DESIGN / BUILD / MAKE</span>
    </section>

    <section className="pp-bento" aria-label="Portfolio">
      <PublicEntranceReveal className="pp-reveal pp-reveal--bento"><article className="pp-card pp-about-card" id="about">
        <div className="pp-card-top"><p className="pp-kicker">01 / A little context</p><span className="pp-card-symbol" aria-hidden="true">↗</span></div>
        <h2>{content.introduction?.title || "Curious by nature. Thoughtful by design."}</h2>
        <p>{content.introduction?.body || person?.story || "I work with people who care about making things clearer, more useful, and more human."}</p>
        {person?.availability && <span className="pp-availability"><i aria-hidden="true" />{person.availability}</span>}
        <img className="pp-about-image" alt={imageAlt(content.introduction?.image, portfolioImages.about.alt)} loading="lazy" onError={(event) => { event.currentTarget.style.display = "none"; }} src={image(content.introduction?.image, portfolioImages.about)} />
        {content.introduction?.image?.caption && <p className="pp-image-caption">{content.introduction.image.caption}</p>}
      </article></PublicEntranceReveal>

      <PublicEntranceReveal className="pp-reveal pp-reveal--bento"><article className="pp-card pp-skills-card">
        <div className="pp-card-top"><p className="pp-kicker">02 / The toolkit</p><span className="pp-card-symbol" aria-hidden="true">⌘</span></div>
        <h2>Skills & tools</h2>
        {skills.length ? <ul className="pp-skills">{skills.map((skill) => <li key={skill.name}><span>{skill.name}</span><small>{skill.proficiency ?? ""}</small></li>)}</ul> : <p className="pp-empty-inline">Add skills and tools to show how you work.</p>}
        {skills.length > 0 && <div className="pp-tool-chips">{skills.flatMap((skill) => skill.tools ?? []).slice(0, 5).map((tool, index) => <span key={tool + index}>{tool}</span>)}</div>}
      </article></PublicEntranceReveal>

      <PublicEntranceReveal className="pp-reveal pp-reveal--bento pp-reveal--wide"><section className="pp-card pp-projects-card" id="work">
        <div className="pp-section-heading"><div><p className="pp-kicker">03 / Selected work</p><h2>Things I’ve helped make<span>{String(projects.length).padStart(2, "0")}</span></h2></div><a className="pp-inline-link" href="#contact">Have a project? <span aria-hidden="true">↗</span></a></div>
        {projects.length ? <div className="pp-project-grid">{projects.map((project, index) => {
          const fallback = portfolioImages.projects[index];
          const source = image(project.image, fallback);
          return <article className={"pp-project pp-project--" + Math.min(index + 1, 3)} key={project.id}>
            <a aria-label={"View " + project.title} className="pp-project-image" href={project.href ?? "#contact"}>
              {source ? <img onError={(event) => { event.currentTarget.style.display = "none"; }} alt={imageAlt(project.image, fallback?.alt || project.title)} loading="lazy" src={source} /> : <div className="pp-image-empty">{project.title}</div>}
              <span aria-hidden="true">↗</span>
            </a>
            {project.image?.caption && <p className="pp-image-caption">{project.image.caption}</p>}
            <div className="pp-project-meta"><div><p className="pp-kicker">PROJECT / {String(index + 1).padStart(2, "0")}</p><h3>{project.title}</h3></div><p>{project.description || "A selected project. Details coming soon."}</p></div>
          </article>;
        })}</div> : <p className="pp-empty">Your next project belongs here. Add a project to introduce the work you’re proud of.</p>}
      </section></PublicEntranceReveal>

      {experience.length > 0 && <PublicEntranceReveal className="pp-reveal pp-reveal--bento"><section className="pp-card pp-experience-card" id="experience">
        <div className="pp-card-top"><p className="pp-kicker">04 / The path so far</p><span className="pp-card-symbol" aria-hidden="true">↗</span></div><h2>Experience</h2>
        <ul className="pp-timeline">{experience.map((role) => <li key={role.id}>{role.image?.url && <figure className="pp-role-figure"><img className="pp-role-image" alt={role.image.alt ?? (role.role + " at " + role.organization)} loading="lazy" src={context.media.resolve(role.image)} />{role.image.caption && <figcaption>{role.image.caption}</figcaption>}</figure>}<span>{role.startDate ?? ""}{role.endDate ? " — " + role.endDate : role.startDate ? " — Now" : ""}</span><strong>{role.role}</strong><p>{role.organization}{role.location ? " · " + role.location : ""}</p>{role.description && <p>{role.description}</p>}</li>)}</ul>
      </section></PublicEntranceReveal>}

      {education.length > 0 && <PublicEntranceReveal className="pp-reveal pp-reveal--bento"><section className="pp-card pp-education-card">
        <div className="pp-card-top"><p className="pp-kicker">05 / Learning</p><span className="pp-card-symbol" aria-hidden="true">✳</span></div><h2>Education</h2>
        <ul className="pp-timeline">{education.map((item) => <li key={item.id}><span>{item.startDate ?? ""}{item.endDate ? " — " + item.endDate : ""}</span><strong>{item.qualification}</strong><p>{item.institution}{item.field ? " · " + item.field : ""}</p>{item.description && <p>{item.description}</p>}</li>)}</ul>
      </section></PublicEntranceReveal>}

      <PublicEntranceReveal className="pp-reveal pp-reveal--bento pp-reveal--wide"><section className="pp-contact" id="contact">
        <div><p className="pp-kicker">06 / Let’s make something useful</p><h2>Have a good one in mind?</h2><p>Thoughtful projects start with a conversation.</p></div>
        <div className="pp-contact-details">
          {email ? <a href={"mailto:" + email}>{email}<span aria-hidden="true">↗</span></a> : <p>Add an email address to make it easy for people to reach you.</p>}
          {content.contact?.phone && <a href={"tel:" + content.contact.phone}>{content.contact.phone}<span aria-hidden="true">↗</span></a>}
          {content.contact?.address && <p>{content.contact.address}</p>}
          {content.contact?.hours?.map((item, index) => <p key={"hours-" + index}>{item.label}: {item.value}</p>)}
          <SocialLinks social={content.social} className="pp-contact-social" />
        </div>
      </section></PublicEntranceReveal>
    </section>
    <footer className="pp-footer"><span>{content.identity.name}</span><span>{person?.profession ?? content.identity.tagline ?? "Independent professional"}</span><a href="#top">Back to top ↑</a></footer>
  </main>;
}

function SocialLinks({ social, className = "" }: { social?: PersonalWebsiteContentV1["social"]; className?: string }) {
  const entries = Object.entries(social ?? {});
  if (!entries.length) return null;
  return <div className={"pp-social-links " + className} aria-label="Social links">{entries.map(([network, href]) => <a href={href} key={network} rel="noreferrer" target="_blank">{network}<span aria-hidden="true">↗</span></a>)}</div>;
}
