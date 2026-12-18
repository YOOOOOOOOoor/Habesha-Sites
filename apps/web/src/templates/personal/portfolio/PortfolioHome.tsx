import { PublicEntranceReveal } from "@/features/marketing/PublicEntranceReveal";
import { SocialKnobs, CopyEmail } from "./PortfolioChrome";
import { externalProjectUrl, pad, portfolioImages, proficiencyLabels, proficiencyLevels, projectKicker, type PortfolioModel, type PortfolioProjectData } from "./portfolioModel";

const hideBrokenImage = (event: { currentTarget: HTMLImageElement }) => { event.currentTarget.style.display = "none"; };

/** Up to four engraved technology tags. */
function TechTags({ project, limit = 4 }: { project: PortfolioProjectData; limit?: number }) {
  const technologies = project.technologies ?? [];
  if (!technologies.length) return null;
  return <ul className="ppr-tags" aria-label="Technologies">
    {technologies.slice(0, limit).map((technology, index) => <li className="ppr-tag" key={technology + index}>{technology}</li>)}
    {technologies.length > limit && <li className="ppr-tag ppr-tag--more">+{technologies.length - limit}</li>}
  </ul>;
}

function ProjectActions({ model, project }: { model: PortfolioModel; project: PortfolioProjectData }) {
  const external = externalProjectUrl(project.href);
  return <div className="ppr-project__actions">
    <a className="ppr-raised ppr-button ppr-button--small" href={model.projectHref(project)}>View project <span aria-hidden="true">→</span><span className="ppr-sr">: {project.title}</span></a>
    {external && <a className="ppr-text-link" href={external} rel="noreferrer" target="_blank">Live site <span aria-hidden="true">↗</span><span className="ppr-sr"> for {project.title}</span></a>}
  </div>;
}

function ProjectWell({ model, project, index, className = "" }: { model: PortfolioModel; project: PortfolioProjectData; index: number; className?: string }) {
  const { src, alt } = model.projectImage(project, index);
  return <a aria-label={"View " + project.title} className={"ppr-well ppr-project__media " + className} href={model.projectHref(project)} tabIndex={-1}>
    {src ? <img alt={alt} loading="lazy" onError={hideBrokenImage} src={src} /> : <span className="ppr-well__empty">{project.title}</span>}
  </a>;
}

/** Projects 1–6 form an editorial sequence; any beyond that fall into a compact two-column index. */
function WorkSection({ model }: { model: PortfolioModel }) {
  const projects = model.showcase;
  const featured = projects.slice(0, 6);
  const rest = projects.slice(6);
  return <section className="ppr-section ppr-work" id="work" aria-labelledby="ppr-work-title">
    <div className="ppr-section__head">
      <div><p className="ppr-kicker">Selected work</p><h2 className="ppr-display ppr-h2" id="ppr-work-title">Things I’ve helped make</h2></div>
      {projects.length > 0 && <span aria-hidden="true" className="ppr-deboss ppr-work__count">{pad(projects.length)}</span>}
    </div>
    {projects.length === 0 && <p className="ppr-empty">Your next project belongs here. Add a project to introduce the work you’re proud of.</p>}
    <div className="ppr-work__sequence">
      {featured.map((project, index) => {
        const kicker = projectKicker(project);
        const variant = index === 0 ? "feature" : index % 2 === 1 ? "tall" : "mirror";
        return <article className={"ppr-project ppr-project--" + variant} key={project.id}>
          <figure className="ppr-project__figure">
            <ProjectWell index={model.projects.indexOf(project)} model={model} project={project} />
            {project.image?.caption && <figcaption className="ppr-caption">{project.image.caption}</figcaption>}
          </figure>
          <div className={"ppr-project__info" + (variant === "feature" ? " ppr-raised ppr-plate" : "")}>
            {variant !== "feature" && <span aria-hidden="true" className="ppr-deboss ppr-project__number">{pad(index + 1)}</span>}
            {kicker && <p className="ppr-kicker">{kicker}</p>}
            <h3 className="ppr-display ppr-project__title"><a href={model.projectHref(project)}>{project.title}</a></h3>
            <p className="ppr-project__description">{project.description || "A selected project. Details coming soon."}</p>
            <TechTags project={project} />
            <ProjectActions model={model} project={project} />
          </div>
        </article>;
      })}
    </div>
    {rest.length > 0 && <ul className="ppr-work__index" aria-label="More projects">
      {rest.map((project, offset) => {
        const index = offset + 6;
        return <li className="ppr-index-card" key={project.id}>
          <ProjectWell index={model.projects.indexOf(project)} model={model} project={project} />
          <div>
            {projectKicker(project) && <p className="ppr-kicker">{projectKicker(project)}</p>}
            <h3 className="ppr-display ppr-index-card__title"><a href={model.projectHref(project)}>{project.title}</a></h3>
            {project.description && <p>{project.description}</p>}
          </div>
        </li>;
      })}
    </ul>}
  </section>;
}

function HeroSection({ model }: { model: PortfolioModel }) {
  const { content, person, profession, projects } = model;
  const hero = content.hero;
  const heroSrc = model.image(hero?.image, portfolioImages.hero);
  const location = person?.location;
  const availability = person?.availability;
  return <section className="ppr-hero" id="top" aria-labelledby="ppr-hero-title">
    <div className="ppr-hero__copy">
      <p className="ppr-kicker ppr-hero__kicker"><span aria-hidden="true" className="ppr-led" />{profession}{location ? " · " + location : ""}</p>
      <h1 className="ppr-display ppr-hero__title" id="ppr-hero-title">{hero?.title || "Hello, I’m " + content.identity.name + "."}</h1>
      <p className="ppr-lede">{hero?.text || "I bring ideas into focus and make useful things with thoughtful people."}</p>
      <div className="ppr-hero__actions">
        <a className="ppr-raised ppr-button" href={model.navHref(hero?.primaryAction?.href ?? "#work")}>{hero?.primaryAction?.label ?? "Explore my work"} <span aria-hidden="true">→</span></a>
        <a className="ppr-inset ppr-button ppr-button--inset" href={model.navHref(hero?.secondaryAction?.href ?? "#contact")}>{hero?.secondaryAction?.label ?? "Get in touch"}</a>
      </div>
      <SocialKnobs className="ppr-hero__social" social={content.social} />
    </div>
    <div className="ppr-hero__visual">
      <figure className="ppr-raised ppr-bezel">
        <div className="ppr-well ppr-hero__well">
          {heroSrc && <img alt={model.imageAlt(hero?.image, portfolioImages.hero.alt)} onError={hideBrokenImage} src={heroSrc} />}
        </div>
        {hero?.image?.caption && <figcaption className="ppr-caption">{hero.image.caption}</figcaption>}
      </figure>
      {(location || availability) && <ul className="ppr-hero__facts">
        {location && <li className="ppr-callout ppr-callout--location"><span className="ppr-callout__label">Based in</span><span>{location}</span></li>}
        {availability && <li className="ppr-callout ppr-callout--status"><span aria-hidden="true" className="ppr-led" /><span>{availability}</span></li>}
      </ul>}
    </div>
    {model.pinned.length > 0 && model.shown("rail") && model.shown("work") && <nav className="ppr-inset ppr-rail" aria-label="Selected work">
      <span className="ppr-rail__label">Selected work</span>
      <ul>
        {model.pinned.map((project) => {
          const { src } = model.projectImage(project, projects.indexOf(project));
          return <li key={project.id}><a className="ppr-rail__item" href={model.projectHref(project)}>
            <span aria-hidden="true" className="ppr-well ppr-rail__thumb">{src && <img alt="" loading="lazy" onError={hideBrokenImage} src={src} />}</span>
            <span>{project.title}</span>
          </a></li>;
        })}
      </ul>
    </nav>}
  </section>;
}

function AboutSection({ model }: { model: PortfolioModel }) {
  const { content, person, testimonials } = model;
  const intro = content.introduction;
  const body = intro?.body || person?.story || "I work with people who care about making things clearer, more useful, and more human.";
  const story = person?.story && person.story.trim() !== body.trim() ? person.story : undefined;
  const aboutSrc = model.image(intro?.image, portfolioImages.about);
  return <section className="ppr-section ppr-about" id="about" aria-labelledby="ppr-about-title">
    <div className="ppr-about__visual">
      <figure className="ppr-about__figure">
        <div className="ppr-well ppr-about__well">{aboutSrc && <img alt={model.imageAlt(intro?.image, portfolioImages.about.alt)} loading="lazy" onError={hideBrokenImage} src={aboutSrc} />}</div>
        {intro?.image?.caption && <figcaption className="ppr-caption">{intro.image.caption}</figcaption>}
      </figure>
      {person?.availability && <p className="ppr-raised ppr-plate ppr-about__status"><span aria-hidden="true" className="ppr-led" />{person.availability}</p>}
    </div>
    <div className="ppr-about__copy">
      <p className="ppr-kicker">About</p>
      <h2 className="ppr-display ppr-h2" id="ppr-about-title">{intro?.title || "Curious by nature. Thoughtful by design."}</h2>
      <p className="ppr-about__body">{body}</p>
      {story && <p className="ppr-about__story">{story}</p>}
      {testimonials.slice(0, 2).map((item) => <figure className="ppr-inset ppr-quote" key={item.id}>
        <blockquote className="ppr-display">“{item.quote}”</blockquote>
        <figcaption>{item.author}{item.attribution ? " · " + item.attribution : ""}</figcaption>
      </figure>)}
    </div>
  </section>;
}

function SkillsSection({ model }: { model: PortfolioModel }) {
  const { skills } = model;
  const grouped = skills.length > 6;
  const groups = grouped
    ? (["expert", "advanced", "working", "familiar", undefined] as const).map((level) => ({ level, items: skills.filter((skill) => skill.proficiency === level) })).filter((group) => group.items.length)
    : [{ level: undefined, items: skills }];
  return <section className="ppr-section ppr-skills" id="skills" aria-labelledby="ppr-skills-title">
    <p className="ppr-kicker">Skills and expertise</p>
    <h2 className="ppr-display ppr-h3" id="ppr-skills-title">The toolkit</h2>
    {skills.length === 0 ? <p className="ppr-empty">Add skills and tools to show how you work.</p> : <div className="ppr-inset ppr-channel">
      {groups.map((group, groupIndex) => <div className="ppr-skill-group" key={group.level ?? "other-" + groupIndex}>
        {grouped && <p className="ppr-skill-group__label">{group.level ? proficiencyLabels[group.level] : "Also"}</p>}
        <ul>
          {group.items.map((skill, index) => {
            const level = skill.proficiency ? proficiencyLevels[skill.proficiency] : 0;
            return <li className="ppr-skill" key={skill.name + index}>
              <span className="ppr-skill__name">{skill.name}</span>
              {level > 0 && <span className="ppr-detents" role="img" aria-label={proficiencyLabels[skill.proficiency!]}>
                {[1, 2, 3, 4].map((step) => <i aria-hidden="true" className={step <= level ? "is-on" : undefined} key={step} />)}
              </span>}
              {(skill.tools?.length ?? 0) > 0 && <ul className="ppr-tags" aria-label={skill.name + " tools"}>{skill.tools!.map((tool, toolIndex) => <li className="ppr-tag" key={tool + toolIndex}>{tool}</li>)}</ul>}
              {skill.proficiency && <span aria-hidden="true" className="ppr-skill__level">{proficiencyLabels[skill.proficiency]}</span>}
            </li>;
          })}
        </ul>
      </div>)}
    </div>}
  </section>;
}

function ExperienceSection({ model }: { model: PortfolioModel }) {
  const { experience, education } = model;
  if (!experience.length && !education.length) return null;
  return <section className="ppr-section ppr-experience" id="experience" aria-labelledby="ppr-experience-title">
    <p className="ppr-kicker">Experience</p>
    <h2 className="ppr-display ppr-h3" id="ppr-experience-title">The path so far</h2>
    <ol className="ppr-groove">
      {experience.map((role) => {
        const current = Boolean(role.startDate) && !role.endDate;
        return <li className={"ppr-groove__item" + (current ? " is-current" : "")} key={role.id}>
          <span aria-hidden="true" className="ppr-knob ppr-groove__knob">{current && <span className="ppr-led ppr-led--warm" />}</span>
          <p className="ppr-groove__date">{role.startDate ?? ""}{role.endDate ? " — " + role.endDate : role.startDate ? " — Now" : ""}</p>
          <h3 className="ppr-groove__title">{role.role}</h3>
          <p className="ppr-groove__meta">{role.href ? <a href={role.href} rel="noreferrer" target="_blank">{role.organization}</a> : role.organization}{role.location ? " · " + role.location : ""}</p>
          {role.description && <p className="ppr-groove__text">{role.description}</p>}
          {role.image?.url && <figure className="ppr-groove__figure"><div className="ppr-well"><img alt={role.image.alt ?? role.role + " at " + role.organization} loading="lazy" src={model.image(role.image) ?? role.image.url} /></div>{role.image.caption && <figcaption className="ppr-caption">{role.image.caption}</figcaption>}</figure>}
        </li>;
      })}
      {education.map((item) => <li className="ppr-groove__item is-muted" key={item.id}>
        <span aria-hidden="true" className="ppr-knob ppr-groove__knob" />
        <p className="ppr-groove__date">{[item.startDate, item.endDate].filter(Boolean).join(" — ")}{(item.startDate || item.endDate) ? " · " : ""}Education</p>
        <h3 className="ppr-groove__title">{item.qualification}</h3>
        <p className="ppr-groove__meta">{item.institution}{item.field ? " · " + item.field : ""}</p>
        {item.description && <p className="ppr-groove__text">{item.description}</p>}
      </li>)}
    </ol>
  </section>;
}

function ContactSection({ model }: { model: PortfolioModel }) {
  const contact = model.content.contact;
  return <section className="ppr-section ppr-raised ppr-contact" id="contact" aria-labelledby="ppr-contact-title">
    <div className="ppr-contact__copy">
      <p className="ppr-kicker">Contact</p>
      <h2 className="ppr-display ppr-h2" id="ppr-contact-title">Have a good one in mind?</h2>
      <p className="ppr-lede">Thoughtful projects start with a conversation.</p>
    </div>
    <div className="ppr-contact__details">
      {contact?.email ? <CopyEmail email={contact.email} /> : <p className="ppr-empty">Add an email address to make it easy for people to reach you.</p>}
      {contact?.phone && <a className="ppr-field" href={"tel:" + contact.phone}><span className="ppr-field__label">Phone</span>{contact.phone}</a>}
      {contact?.address && <p className="ppr-field"><span className="ppr-field__label">Address</span>{contact.address}</p>}
      {(contact?.hours?.length ?? 0) > 0 && <dl className="ppr-field ppr-hours">{contact!.hours!.map((item, index) => <div key={"hours-" + index}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>}
      <SocialKnobs className="ppr-contact__social" social={model.content.social} />
    </div>
  </section>;
}

export function PortfolioHome({ model }: { model: PortfolioModel }) {
  const showSkills = (model.skills.length > 0 || model.preview) && model.shown("skills");
  const showExperience = model.shown("experience");
  const showSkillsColumn = showSkills || (showExperience && (model.experience.length > 0 || model.education.length > 0));
  return <>
    <PublicEntranceReveal className="ppr-reveal"><HeroSection model={model} /></PublicEntranceReveal>
    {model.shown("work") && <PublicEntranceReveal className="ppr-reveal"><WorkSection model={model} /></PublicEntranceReveal>}
    {model.shown("about") && <PublicEntranceReveal className="ppr-reveal"><AboutSection model={model} /></PublicEntranceReveal>}
    {showSkillsColumn && <PublicEntranceReveal className="ppr-reveal"><div className="ppr-split">
      {showSkills && <SkillsSection model={model} />}
      {showExperience && <ExperienceSection model={model} />}
    </div></PublicEntranceReveal>}
    <PublicEntranceReveal className="ppr-reveal"><ContactSection model={model} /></PublicEntranceReveal>
  </>;
}
