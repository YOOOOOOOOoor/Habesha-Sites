import { useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check as CheckIcon, GripVertical, ImagePlus, Plus, Star, Trash2, X } from "lucide-react";
import type { PersonalWebsiteContentV1 } from "@habesha/contracts";
import { readStudioSettings, setStudioSectionHidden, writeStudioSettings } from "@/templates/studioSettings";
import { Check, Group, IconButton, Photo, Text, VisibilitySwitch, moveInArray, optionalText, studioId, useDragReorder, type StudioApi } from "./CatalogStudio";

type Content = PersonalWebsiteContentV1;
type Api = StudioApi<Content>;
type Project = NonNullable<Content["modules"]["portfolio"]>["projects"][number];
type Media = Project["image"];

const portfolioOf = (api: Api) => api.skin.id === "folio";
const visible = (content: Content, key: string) => !readStudioSettings(content).hidden.includes(key);
const media = (choice: { url: string; alt: string } | null, caption?: string): Media => choice ? { url: choice.url, alt: choice.alt, ...(caption ? { caption } : {}) } : undefined;
const personal = (draft: Content) => (draft.modules.personal ??= { version: 1 });
const projectsOf = (draft: Content) => (draft.modules.portfolio ??= { version: 1, projects: [] }).projects;
const anchors = [["#work", "Selected work"], ["#about", "About"], ["#contact", "Contact"]] as const;

export function renderPersonalView(view: string, api: Api) {
  const portfolio = portfolioOf(api);
  switch (view) {
    case "intro": case "cover": return <Intro api={api} />;
    case "projects": return <Projects api={api} />;
    case "featured": return portfolio ? <Featured api={api} /> : <><Featured api={api} /><Projects api={api} /></>;
    case "about": case "bio": return <About api={api} />;
    case "expertise": return <Expertise api={api} />;
    case "offerings": return <Offerings api={api} />;
    case "media": return <MediaWall api={api} />;
    case "words": return <Words api={api} />;
    case "contact": case "connect": return <Contact api={api} />;
    default: return <Details api={api} />;
  }
}

function ActionFields({ api, which, fallback }: { api: Api; which: "primaryAction" | "secondaryAction"; fallback: string }) {
  const { content, edit } = api;
  const action = content.hero?.[which];
  return <div className="ts-two">
    <Text label={which === "primaryAction" ? "Main button" : "Second button"} value={action?.label} max={80} onChange={(value) => edit((draft) => { draft.hero ??= {}; if (!value.trim()) delete draft.hero[which]; else draft.hero[which] = { label: value, href: draft.hero[which]?.href ?? fallback }; })} />
    {action ? <label className="ts-field"><span>It goes to</span><select value={action.href} onChange={(event) => { const href = event.target.value; edit((draft) => { if (draft.hero?.[which]) draft.hero[which]!.href = href; }); }}>{anchors.map(([href, label]) => <option key={href} value={href}>{label}</option>)}{!anchors.some(([href]) => href === action.href) && <option value={action.href}>{action.href}</option>}</select></label> : <span />}
  </div>;
}

/* ---------- introduction / cover ---------- */
function Intro({ api }: { api: Api }) {
  const { content, edit, pick, host } = api;
  const portfolio = portfolioOf(api);
  const hero = content.hero ?? {};
  const person = content.modules.personal;
  return <>
    <Group title={portfolio ? "Headline" : "Cover line"}>
      <Text label="Headline" value={hero.title} area rows={2} max={240} serif onChange={(value) => edit((draft) => { draft.hero ??= {}; draft.hero.title = optionalText(value); })} />
      <Text label={portfolio ? "Short pitch" : "Introduction"} value={hero.text} area rows={3} max={2000} onChange={(value) => edit((draft) => { draft.hero ??= {}; draft.hero.text = optionalText(value); })} />
    </Group>
    <Group title={portfolio ? "Professional facts" : "Under the headline"} hint={portfolio ? "Shown above the headline and as small callouts beside your image." : "The line above the headline."}>
      <Text label="What you do" value={person?.profession} max={200} placeholder={portfolio ? "Product designer & front-end developer" : "Photographer & writer"} onChange={(value) => edit((draft) => { personal(draft).profession = optionalText(value); })} />
      <div className="ts-two">
        <Text label="Based in" value={person?.location} max={200} onChange={(value) => edit((draft) => { personal(draft).location = optionalText(value); })} />
        <Text label="Availability" value={person?.availability} max={300} placeholder="Available for select projects" onChange={(value) => edit((draft) => { personal(draft).availability = optionalText(value); })} />
      </div>
    </Group>
    <Group title="Buttons" hint="Leave a label empty to use the template’s wording.">
      <ActionFields api={api} which="primaryAction" fallback="#work" />
      {portfolio && <ActionFields api={api} which="secondaryAction" fallback="#contact" />}
    </Group>
    <Group title={portfolio ? "Workbench image" : "Cover portrait"}>
      <Photo label={portfolio ? "Introduction image" : "Portrait"} note={portfolio ? "Set in the raised bezel beside the headline." : "The large photograph on the cover."} url={hero.image?.url} alt={hero.image?.alt} host={host}
        onPick={() => pick({ title: portfolio ? "Introduction image" : "Cover portrait", current: hero.image?.url, alt: hero.image?.alt, removable: true, apply: (choice) => edit((draft) => { draft.hero ??= {}; draft.hero.image = media(choice, draft.hero.image?.caption); }) })} />
      <Text label="Caption" value={hero.image?.caption} max={300} onChange={(value) => edit((draft) => { if (draft.hero?.image) draft.hero.image.caption = optionalText(value); })} hint={hero.image ? undefined : "Add an image first."} />
    </Group>
    {portfolio && <Group title="Pinned projects" hint="Your featured projects are pinned in a rail under the introduction.">
      <VisibilitySwitch label="Project rail" on={visible(content, "rail")} onChange={(on) => edit((draft) => setStudioSectionHidden(draft, "rail", !on))} />
    </Group>}
  </>;
}

/* ---------- projects ---------- */
function Projects({ api }: { api: Api }) {
  const { content, edit, host, open, setOpen } = api;
  const portfolio = portfolioOf(api);
  const projects = content.modules.portfolio?.projects ?? [];
  const featured = readStudioSettings(content).featured;
  const drag = useDragReorder((from, to) => edit((draft) => { moveInArray(projectsOf(draft), from, to); }));
  const noun = portfolio ? "project" : "story";
  return <>
    <VisibilitySwitch label={portfolio ? "Selected work" : "Featured work"} on={visible(content, "work")} onChange={(on) => edit((draft) => setStudioSectionHidden(draft, "work", !on))} />
    <Group title={portfolio ? "All projects" : "All stories & collaborations"} hint={`Drag by the handle or use the arrows to set the order. Open a ${noun} to edit it.`} className="cs-list">
      {projects.length === 0 && <p className="ts-empty">No {noun === "project" ? "projects" : "stories"} yet.</p>}
      <ol className="ts-rows">{projects.map((project, index) => {
        const isOpen = open === project.id;
        const star = featured.includes(project.id);
        return <li key={project.id} className={`ts-row-wrap${isOpen ? " is-open" : ""}`}>
          <div className={`ts-row${drag.over === index ? " is-over" : ""}${star ? " is-featured" : ""}`} {...drag.props(index)}>
            <span className="ts-grip" title="Drag to reorder" aria-hidden="true"><GripVertical size={16} /></span>
            <button type="button" className="ts-row-main" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? undefined : project.id)}>
              <span className="ts-row-thumb">{project.image?.url ? <img src={host.media.resolve(project.image.url)} alt="" /> : <span>{project.title.charAt(0) || "?"}</span>}</span>
              <span className="ts-row-txt"><b>{project.title || "Untitled"}</b><small>{[project.category, project.year].filter(Boolean).join(" · ") || project.description || "No description yet"}</small></span>
              {star && <Star size={15} className="ts-row-star" aria-label="Featured" />}
            </button>
            <span className="ts-tools ts-row-tools">
              <IconButton label={`Move ${project.title} up`} disabled={index === 0} onClick={() => edit((draft) => { moveInArray(projectsOf(draft), index, index - 1); })}><ArrowUp size={14} aria-hidden="true" /></IconButton>
              <IconButton label={`Move ${project.title} down`} disabled={index === projects.length - 1} onClick={() => edit((draft) => { moveInArray(projectsOf(draft), index, index + 1); })}><ArrowDown size={14} aria-hidden="true" /></IconButton>
            </span>
          </div>
          {isOpen && <ProjectCard api={api} index={index} />}
        </li>;
      })}</ol>
      <button type="button" className="ts-add" disabled={projects.length >= 200} onClick={() => { const id = studioId(noun); edit((draft) => { projectsOf(draft).push({ id, title: portfolio ? "New project" : "New story" }); }); setOpen(id); }}><Plus size={16} aria-hidden="true" />Add a {noun}</button>
    </Group>
  </>;
}

function ProjectCard({ api, index }: { api: Api; index: number }) {
  const { content, edit, pick, host, setOpen } = api;
  const portfolio = portfolioOf(api);
  const project = content.modules.portfolio!.projects[index]!;
  const featured = readStudioSettings(content).featured.includes(project.id);
  const set = (mutate: (target: Project) => void) => edit((draft) => { mutate(projectsOf(draft)[index]!); });
  const categories = [...new Set((content.modules.portfolio?.projects ?? []).map((entry) => entry.category).filter((entry): entry is string => Boolean(entry)))];
  const gallery = project.gallery ?? [];
  return <div className="ts-tag cs-project" aria-label={`Edit ${project.title}`}>
    <div className="ts-tag-grid">
      <div className="ts-tag-photo">
        <button type="button" className="ts-tag-plate" onClick={() => pick({ title: `Cover image for ${project.title}`, current: project.image?.url, alt: project.image?.alt, removable: true, apply: (choice) => set((target) => { target.image = media(choice, target.image?.caption); }) })} aria-label={`${project.image?.url ? "Replace" : "Add"} the cover image of ${project.title}`}>
          {project.image?.url ? <img src={host.media.resolve(project.image.url)} alt="" /> : <span className="ts-empty-photo"><ImagePlus size={22} aria-hidden="true" /></span>}
        </button>
        {project.image?.url && <button type="button" className="ts-btn ts-btn--sm ts-btn--quiet" onClick={() => set((target) => { delete target.image; })}>Remove image</button>}
      </div>
      <div className="ts-tag-fields">
        <Text label="Title" value={project.title} max={160} serif required onChange={(value) => set((target) => { target.title = value; })} />
        <Text label="Summary" value={project.description} area rows={3} max={2000} onChange={(value) => set((target) => { target.description = optionalText(value); })} />
        {portfolio && <div className="ts-two">
          <label className="ts-field"><span>Category</span><input list={`cs-categories-${project.id}`} value={project.category ?? ""} maxLength={80} placeholder="Product design" onChange={(event) => { const value = event.target.value; set((target) => { target.category = optionalText(value); }); }} /><datalist id={`cs-categories-${project.id}`}>{categories.map((entry) => <option key={entry} value={entry} />)}</datalist></label>
          <Text label="Year" value={project.year} max={40} placeholder="2025" onChange={(value) => set((target) => { target.year = optionalText(value); })} />
        </div>}
        <Text label={portfolio ? "Link (live site or repository)" : "Link (article, shop or post)"} type="url" value={project.href} max={2048} placeholder="https://…" onChange={(value) => set((target) => { target.href = optionalText(value.trim()); })} />
        <Check label={<><Star size={14} aria-hidden="true" />Feature this {portfolio ? "project" : "story"}</>} checked={featured} onChange={(on) => edit((draft) => writeStudioSettings(draft, (settings) => { settings.featured = on ? [...settings.featured, project.id] : settings.featured.filter((entry) => entry !== project.id); }))} />
      </div>
    </div>
    {portfolio && <div className="cs-casestudy">
      <h3>Case study page</h3>
      <div className="ts-two">
        <Text label="Your role" value={project.role} max={160} onChange={(value) => set((target) => { target.role = optionalText(value); })} />
        <Text label="Tools & technologies" value={(project.technologies ?? []).join(", ")} max={600} hint="Separate with commas." onChange={(value) => set((target) => { const list = value.split(",").map((entry) => entry.trim()).filter(Boolean).slice(0, 30).map((entry) => entry.slice(0, 60)); target.technologies = list.length ? list : undefined; })} />
      </div>
      <Text label="Overview" value={project.body} area rows={4} max={10000} onChange={(value) => set((target) => { target.body = optionalText(value); })} />
      <div className="ts-two">
        <Text label="The challenge" value={project.challenge} area rows={3} max={5000} onChange={(value) => set((target) => { target.challenge = optionalText(value); })} />
        <Text label="The approach" value={project.solution} area rows={3} max={5000} onChange={(value) => set((target) => { target.solution = optionalText(value); })} />
      </div>
      <div className="ts-field"><span>Project images</span>
        <div className="cs-thumbs">{gallery.map((image, imageIndex) => <span key={`${image.url}-${imageIndex}`} className="cs-thumb">
          <img src={host.media.resolve(image.url)} alt="" />
          <IconButton danger label={`Remove project image ${imageIndex + 1}`} onClick={() => set((target) => { target.gallery!.splice(imageIndex, 1); if (!target.gallery!.length) delete target.gallery; })}><X size={13} aria-hidden="true" /></IconButton>
        </span>)}
          {gallery.length < 24 && <button type="button" className="cs-thumb cs-thumb--add" onClick={() => pick({ title: `Add an image to ${project.title}`, apply: (choice) => { if (choice) set((target) => { (target.gallery ??= []).push({ url: choice.url, alt: choice.alt }); }); } })}><Plus size={18} aria-hidden="true" /><span className="ts-sr">Add a project image</span></button>}
        </div>
        <small>Shown on the project’s own page.</small>
      </div>
    </div>}
    <footer className="ts-tag-foot">
      <button type="button" className="ts-btn ts-btn--danger" onClick={() => { if (window.confirm(`Delete “${project.title}”?`)) { edit((draft) => { projectsOf(draft).splice(index, 1); writeStudioSettings(draft, (settings) => { settings.featured = settings.featured.filter((entry) => entry !== project.id); }); }); setOpen(undefined); } }}><Trash2 size={14} aria-hidden="true" />Delete</button>
      <span className="ts-gap" />
      <button type="button" className="ts-btn ts-btn--dark" onClick={() => setOpen(undefined)}><CheckIcon size={14} aria-hidden="true" />Done</button>
    </footer>
  </div>;
}

/* ---------- featured ---------- */
function Featured({ api }: { api: Api }) {
  const { content, edit, host, go, setOpen } = api;
  const portfolio = portfolioOf(api);
  const projects = content.modules.portfolio?.projects ?? [];
  const featured = readStudioSettings(content).featured.map((id) => projects.find((project) => project.id === id)).filter((project): project is Project => Boolean(project));
  return <>
    <Group title="Featured order" hint={featured.length ? (portfolio ? "Featured projects lead Selected work; the first three are pinned beside your introduction." : "Featured stories open the Selected work section, in this order.") : "Nothing featured yet, so projects are shown in the order of your list."} className="cs-featured">
      {featured.length === 0 ? <p className="ts-empty">Choose below.</p> : <ol className="ts-slots">{featured.map((project, n) => <li key={project.id} className="ts-slot">
        <span className="ts-slot-no">{String(n + 1).padStart(2, "0")}</span>
        <span className="ts-slot-thumb">{project.image?.url ? <img src={host.media.resolve(project.image.url)} alt="" /> : <span>{project.title.charAt(0)}</span>}</span>
        <span className="ts-slot-txt"><b>{project.title}</b><small>{project.category ?? project.description ?? ""}</small>{portfolio && <button type="button" className="ts-textlink" onClick={() => { go("projects"); setOpen(project.id); }}>Edit project</button>}</span>
        <span className="ts-tools">
          <IconButton label="Show earlier" disabled={n === 0} onClick={() => edit((draft) => writeStudioSettings(draft, (settings) => { moveInArray(settings.featured, settings.featured.indexOf(project.id), settings.featured.indexOf(featured[n - 1]!.id)); }))}><ArrowUp size={14} aria-hidden="true" /></IconButton>
          <IconButton label="Show later" disabled={n === featured.length - 1} onClick={() => edit((draft) => writeStudioSettings(draft, (settings) => { moveInArray(settings.featured, settings.featured.indexOf(project.id), settings.featured.indexOf(featured[n + 1]!.id)); }))}><ArrowDown size={14} aria-hidden="true" /></IconButton>
          <IconButton label={`Stop featuring ${project.title}`} onClick={() => edit((draft) => writeStudioSettings(draft, (settings) => { settings.featured = settings.featured.filter((id) => id !== project.id); }))}><X size={14} aria-hidden="true" /></IconButton>
        </span>
      </li>)}</ol>}
    </Group>
    <Group title="Choose" hint="Click to feature; click again to remove.">
      {projects.length === 0 ? <p className="ts-empty">Add {portfolio ? "projects" : "stories"} first.</p> : <div className="ts-chips">{projects.map((project) => { const on = featured.some((entry) => entry.id === project.id); return <button type="button" key={project.id} className="ts-chip" aria-pressed={on} onClick={() => edit((draft) => writeStudioSettings(draft, (settings) => { settings.featured = on ? settings.featured.filter((id) => id !== project.id) : [...settings.featured, project.id]; }))}>
        <span className="ts-chip-thumb">{project.image?.url ? <img src={host.media.resolve(project.image.url)} alt="" /> : project.title.charAt(0)}</span><span className="ts-chip-txt">{project.title}<small>{project.category ?? "Project"}</small></span>{on && <Star size={14} aria-hidden="true" />}
      </button>; })}</div>}
    </Group>
  </>;
}

/* ---------- about / bio ---------- */
function About({ api }: { api: Api }) {
  const { content, edit, pick, host } = api;
  const portfolio = portfolioOf(api);
  const intro = content.introduction ?? {};
  return <>
    <VisibilitySwitch label={portfolio ? "About" : "Bio"} on={visible(content, "about")} onChange={(on) => edit((draft) => setStudioSectionHidden(draft, "about", !on))} />
    <Group title={portfolio ? "How you work" : "The person behind the work"}>
      <Text label="Heading" value={intro.title} max={200} serif onChange={(value) => edit((draft) => { draft.introduction ??= {}; draft.introduction.title = optionalText(value); })} />
      <Text label="Introduction" value={intro.body} area rows={5} max={5000} onChange={(value) => edit((draft) => { draft.introduction ??= {}; draft.introduction.body = optionalText(value); })} />
      <Text label="Your story" value={content.modules.personal?.story} area rows={5} max={10000} hint={portfolio ? "A second paragraph under the introduction." : "Used when the introduction is empty."} onChange={(value) => edit((draft) => { personal(draft).story = optionalText(value); })} />
      {!portfolio && <div className="ts-two">
        <Text label="What you do" value={content.modules.personal?.profession} max={200} onChange={(value) => edit((draft) => { personal(draft).profession = optionalText(value); })} />
        <Text label="Availability" value={content.modules.personal?.availability} max={300} onChange={(value) => edit((draft) => { personal(draft).availability = optionalText(value); })} />
      </div>}
    </Group>
    <Group title={portfolio ? "About image" : "Studio photograph"}>
      <Photo label={portfolio ? "Workspace image" : "Bio photograph"} url={intro.image?.url} alt={intro.image?.alt} host={host} onPick={() => pick({ title: "About image", current: intro.image?.url, alt: intro.image?.alt, removable: true, apply: (choice) => edit((draft) => { draft.introduction ??= {}; draft.introduction.image = media(choice, draft.introduction.image?.caption); }) })} />
      <Text label="Caption" value={intro.image?.caption} max={300} onChange={(value) => edit((draft) => { if (draft.introduction?.image) draft.introduction.image.caption = optionalText(value); })} />
    </Group>
    {portfolio && <Testimonials api={api} hint="The first two appear beside your story." />}
  </>;
}

function Testimonials({ api, hint }: { api: Api; hint?: string }) {
  const { content, edit } = api;
  const items = content.modules.testimonials?.items ?? [];
  const list = (draft: Content) => (draft.modules.testimonials ??= { version: 1, items: [] }).items;
  return <Group title="Kind words" hint={hint}>
    <ol className="cs-quotes">{items.map((item, index) => <li key={item.id} className="cs-quote">
      <Text label={`Quote ${index + 1}`} value={item.quote} area rows={3} max={2000} required onChange={(value) => edit((draft) => { list(draft)[index]!.quote = value; })} />
      <div className="ts-two">
        <Text label="Name" value={item.author} max={160} required onChange={(value) => edit((draft) => { list(draft)[index]!.author = value; })} />
        <Text label="Role & organisation" value={item.attribution} max={160} onChange={(value) => edit((draft) => { list(draft)[index]!.attribution = optionalText(value); })} />
      </div>
      <span className="ts-tools cs-quote-tools">
        <IconButton label="Move up" disabled={index === 0} onClick={() => edit((draft) => { moveInArray(list(draft), index, index - 1); })}><ArrowUp size={14} aria-hidden="true" /></IconButton>
        <IconButton label="Move down" disabled={index === items.length - 1} onClick={() => edit((draft) => { moveInArray(list(draft), index, index + 1); })}><ArrowDown size={14} aria-hidden="true" /></IconButton>
        <IconButton danger label={`Remove quote ${index + 1}`} onClick={() => edit((draft) => { list(draft).splice(index, 1); })}><Trash2 size={14} aria-hidden="true" /></IconButton>
      </span>
    </li>)}</ol>
    <button type="button" className="ts-add" disabled={items.length >= 100} onClick={() => edit((draft) => { list(draft).push({ id: studioId("quote"), quote: "A pleasure to work with.", author: "A collaborator" }); })}><Plus size={16} aria-hidden="true" />Add a quote</button>
  </Group>;
}

function Words({ api }: { api: Api }) {
  const { content, edit } = api;
  return <>
    <VisibilitySwitch label="Kind words" on={visible(content, "testimonials")} onChange={(on) => edit((draft) => setStudioSectionHidden(draft, "testimonials", !on))} />
    <Testimonials api={api} />
  </>;
}

/* ---------- expertise (portfolio) ---------- */
const levels = [["", "No level"], ["familiar", "Familiar"], ["working", "Working knowledge"], ["advanced", "Advanced"], ["expert", "Expert"]] as const;
function Expertise({ api }: { api: Api }) {
  const { content, edit } = api;
  const skills = content.modules.skills?.items ?? [];
  const roles = content.modules.experience?.items ?? [];
  const schools = content.modules.education?.items ?? [];
  const skillList = (draft: Content) => (draft.modules.skills ??= { version: 1, items: [] }).items;
  const roleList = (draft: Content) => (draft.modules.experience ??= { version: 1, items: [] }).items;
  const schoolList = (draft: Content) => (draft.modules.education ??= { version: 1, items: [] }).items;
  return <>
    <VisibilitySwitch label="Toolkit" on={visible(content, "skills")} onChange={(on) => edit((draft) => setStudioSectionHidden(draft, "skills", !on))} />
    <Group title="Skills" hint="Each skill shows its level and the tools you use.">
      <ol className="cs-stack">{skills.map((skill, index) => <li key={index} className="cs-stack-row">
        <div className="cs-skill">
          <Text label="Skill" value={skill.name} max={100} required onChange={(value) => edit((draft) => { skillList(draft)[index]!.name = value; })} />
          <label className="ts-field"><span>Level</span><select value={skill.proficiency ?? ""} onChange={(event) => { const value = event.target.value as "" | "familiar" | "working" | "advanced" | "expert"; edit((draft) => { const target = skillList(draft)[index]!; if (value) target.proficiency = value; else delete target.proficiency; }); }}>{levels.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        </div>
        <Text label="Tools" value={(skill.tools ?? []).join(", ")} max={800} hint="Separate with commas." onChange={(value) => edit((draft) => { const list = value.split(",").map((entry) => entry.trim()).filter(Boolean).slice(0, 40).map((entry) => entry.slice(0, 80)); skillList(draft)[index]!.tools = list.length ? list : undefined; })} />
        <span className="ts-tools cs-quote-tools">
          <IconButton label="Move up" disabled={index === 0} onClick={() => edit((draft) => { moveInArray(skillList(draft), index, index - 1); })}><ArrowUp size={14} aria-hidden="true" /></IconButton>
          <IconButton danger label={`Remove ${skill.name}`} onClick={() => edit((draft) => { skillList(draft).splice(index, 1); })}><Trash2 size={14} aria-hidden="true" /></IconButton>
        </span>
      </li>)}</ol>
      <button type="button" className="ts-add" onClick={() => edit((draft) => { skillList(draft).push({ name: "New skill" }); })}><Plus size={16} aria-hidden="true" />Add a skill</button>
    </Group>
    <VisibilitySwitch label="Experience & education" on={visible(content, "experience")} onChange={(on) => edit((draft) => setStudioSectionHidden(draft, "experience", !on))} />
    <Group title="Experience">
      <ol className="cs-stack">{roles.map((role, index) => <li key={role.id} className="cs-stack-row">
        <div className="ts-two">
          <Text label="Role" value={role.role} max={160} required onChange={(value) => edit((draft) => { roleList(draft)[index]!.role = value; })} />
          <Text label="Organisation" value={role.organization} max={160} required onChange={(value) => edit((draft) => { roleList(draft)[index]!.organization = value; })} />
        </div>
        <div className="ts-two">
          <Text label="From" value={role.startDate} max={40} placeholder="2021" onChange={(value) => edit((draft) => { roleList(draft)[index]!.startDate = optionalText(value); })} />
          <Text label="To" value={role.endDate} max={40} placeholder="Leave empty if current" onChange={(value) => edit((draft) => { roleList(draft)[index]!.endDate = optionalText(value); })} />
        </div>
        <Text label="What you did" value={role.description} area rows={2} max={3000} onChange={(value) => edit((draft) => { roleList(draft)[index]!.description = optionalText(value); })} />
        <span className="ts-tools cs-quote-tools">
          <IconButton label="Move up" disabled={index === 0} onClick={() => edit((draft) => { moveInArray(roleList(draft), index, index - 1); })}><ArrowUp size={14} aria-hidden="true" /></IconButton>
          <IconButton danger label={`Remove ${role.role}`} onClick={() => edit((draft) => { roleList(draft).splice(index, 1); })}><Trash2 size={14} aria-hidden="true" /></IconButton>
        </span>
      </li>)}</ol>
      <button type="button" className="ts-add" onClick={() => edit((draft) => { roleList(draft).push({ id: studioId("role"), role: "Role", organization: "Organisation" }); })}><Plus size={16} aria-hidden="true" />Add a role</button>
    </Group>
    <Group title="Education">
      <ol className="cs-stack">{schools.map((school, index) => <li key={school.id} className="cs-stack-row">
        <div className="ts-two">
          <Text label="Qualification" value={school.qualification} max={160} required onChange={(value) => edit((draft) => { schoolList(draft)[index]!.qualification = value; })} />
          <Text label="Institution" value={school.institution} max={160} required onChange={(value) => edit((draft) => { schoolList(draft)[index]!.institution = value; })} />
        </div>
        <Text label="Year completed" value={school.endDate} max={40} onChange={(value) => edit((draft) => { schoolList(draft)[index]!.endDate = optionalText(value); })} />
        <span className="ts-tools cs-quote-tools">
          <IconButton danger label={`Remove ${school.qualification}`} onClick={() => edit((draft) => { schoolList(draft).splice(index, 1); })}><Trash2 size={14} aria-hidden="true" /></IconButton>
        </span>
      </li>)}</ol>
      <button type="button" className="ts-add" onClick={() => edit((draft) => { schoolList(draft).push({ id: studioId("school"), qualification: "Qualification", institution: "Institution" }); })}><Plus size={16} aria-hidden="true" />Add education</button>
    </Group>
  </>;
}

/* ---------- offerings (brand) ---------- */
function Offerings({ api }: { api: Api }) {
  const { content, edit, pick, host } = api;
  const items = content.modules.services?.items ?? [];
  const list = (draft: Content) => (draft.modules.services ??= { version: 1, items: [] }).items;
  return <>
    <VisibilitySwitch label="Offerings" on={visible(content, "services")} onChange={(on) => edit((draft) => setStudioSectionHidden(draft, "services", !on))} />
    <Group title="Offerings" hint="Commissions, collaborations, workshops — the ways people can work with you.">
      <ol className="cs-stack">{items.map((item, index) => <li key={item.id} className="cs-stack-row">
        <Text label="Name" value={item.name} max={120} serif required onChange={(value) => edit((draft) => { list(draft)[index]!.name = value; })} />
        <Text label="Description" value={item.description} area rows={3} max={1500} onChange={(value) => edit((draft) => { list(draft)[index]!.description = optionalText(value); })} />
        <div className="ts-two">
          <Text label="Button label" value={item.action?.label} max={80} placeholder="Enquire" onChange={(value) => edit((draft) => { const target = list(draft)[index]!; if (!value.trim()) delete target.action; else target.action = { label: value, href: target.action?.href ?? "#contact" }; })} />
          <Text label="Button link" value={item.action?.href} max={2048} placeholder="#contact or https://…" onChange={(value) => edit((draft) => { const target = list(draft)[index]!; if (target.action && value.trim()) target.action.href = value.trim(); })} />
        </div>
        <Photo label="Image (optional)" url={item.image?.url} alt={item.image?.alt} host={host} compact onPick={() => pick({ title: `Image for ${item.name}`, current: item.image?.url, alt: item.image?.alt, removable: true, apply: (choice) => edit((draft) => { list(draft)[index]!.image = media(choice); }) })} />
        <span className="ts-tools cs-quote-tools">
          <IconButton label="Move up" disabled={index === 0} onClick={() => edit((draft) => { moveInArray(list(draft), index, index - 1); })}><ArrowUp size={14} aria-hidden="true" /></IconButton>
          <IconButton label="Move down" disabled={index === items.length - 1} onClick={() => edit((draft) => { moveInArray(list(draft), index, index + 1); })}><ArrowDown size={14} aria-hidden="true" /></IconButton>
          <IconButton danger label={`Remove ${item.name}`} onClick={() => { if (window.confirm(`Remove “${item.name}”?`)) edit((draft) => { list(draft).splice(index, 1); }); }}><Trash2 size={14} aria-hidden="true" /></IconButton>
        </span>
      </li>)}</ol>
      <button type="button" className="ts-add" disabled={items.length >= 100} onClick={() => edit((draft) => { list(draft).push({ id: studioId("offer"), name: "New offering" }); })}><Plus size={16} aria-hidden="true" />Add an offering</button>
    </Group>
  </>;
}

/* ---------- media wall (brand) ---------- */
function MediaWall({ api }: { api: Api }) {
  const { content, edit, pick, host } = api;
  const images = content.gallery ?? [];
  const drag = useDragReorder((from, to) => edit((draft) => { moveInArray(draft.gallery ??= [], from, to); }));
  return <>
    <VisibilitySwitch label="Media" on={visible(content, "journal")} onChange={(on) => edit((draft) => setStudioSectionHidden(draft, "journal", !on))} />
    <Group title="Photographs" hint={images.length ? "Drag a photo, or use the arrows, to change the order." : "No photographs yet: the site shows the template’s sample frames until you add your own."}>
      <div className="ts-gallery cs-gallery">{images.map((image, index) => <figure key={`${image.url}-${index}`} className={`ts-gframe${drag.over === index ? " is-over" : ""}`} {...drag.props(index)}>
        <button type="button" className="ts-gimg" onClick={() => pick({ title: `Photo ${index + 1}`, current: image.url, alt: image.alt, apply: (choice) => edit((draft) => { if (choice) draft.gallery![index] = { ...draft.gallery![index]!, url: choice.url, alt: choice.alt }; }) })} aria-label={`Replace photo ${index + 1}`}><img src={host.media.resolve(image.url)} alt="" /><span className="ts-gimg-hint"><ImagePlus size={13} aria-hidden="true" />Replace</span></button>
        <input value={image.caption ?? ""} maxLength={300} placeholder="Caption" aria-label={`Caption for photo ${index + 1}`} onChange={(event) => { const value = event.target.value; edit((draft) => { draft.gallery![index]!.caption = optionalText(value); }); }} />
        <div className="ts-gtools"><span className="ts-gno">{index + 1}</span>
          <IconButton label="Move earlier" disabled={index === 0} onClick={() => edit((draft) => { moveInArray(draft.gallery!, index, index - 1); })}><ArrowLeft size={14} aria-hidden="true" /></IconButton>
          <IconButton label="Move later" disabled={index === images.length - 1} onClick={() => edit((draft) => { moveInArray(draft.gallery!, index, index + 1); })}><ArrowRight size={14} aria-hidden="true" /></IconButton>
          <span className="ts-gap" />
          <IconButton danger label={`Remove photo ${index + 1}`} onClick={() => edit((draft) => { draft.gallery!.splice(index, 1); })}><Trash2 size={14} aria-hidden="true" /></IconButton>
        </div>
      </figure>)}
        <button type="button" className="ts-gframe ts-gframe--add" onClick={() => pick({ title: "Add a photograph", apply: (choice) => { if (choice) edit((draft) => { (draft.gallery ??= []).push({ url: choice.url, alt: choice.alt }); }); } })}><Plus size={22} aria-hidden="true" /><span>Add a photo</span></button>
      </div>
    </Group>
  </>;
}

/* ---------- contact & social ---------- */
const networks = ["Instagram", "LinkedIn", "GitHub", "Behance", "Dribbble", "X", "YouTube", "TikTok", "Facebook", "Substack", "Website"];
function Contact({ api }: { api: Api }) {
  const { content, edit } = api;
  const contact = content.contact ?? {};
  const social = Object.entries(content.social ?? {});
  const setContact = (mutate: (target: NonNullable<Content["contact"]>) => void) => edit((draft) => { draft.contact ??= {}; mutate(draft.contact); });
  const rewrite = (entries: Array<[string, string]>) => edit((draft) => { const next = Object.fromEntries(entries.filter(([name]) => name.trim())); if (Object.keys(next).length) draft.social = next; else delete draft.social; });
  const unused = networks.find((name) => !social.some(([existing]) => existing.toLowerCase() === name.toLowerCase())) ?? `Link ${social.length + 1}`;
  return <>
    <Group title="Contact" hint="Shown in the contact block. An email address is the easiest way for people to reach you.">
      <Text label="Email" type="email" value={contact.email} max={254} onChange={(value) => setContact((target) => { target.email = optionalText(value.trim()); })} />
      <div className="ts-two">
        <Text label="Phone" type="tel" value={contact.phone} max={60} onChange={(value) => setContact((target) => { target.phone = optionalText(value); })} />
        <Text label="City or studio address" value={contact.address} max={1000} onChange={(value) => setContact((target) => { target.address = optionalText(value); })} />
      </div>
    </Group>
    <Group title="Social links" hint="Use the full address, starting with https://." className="cs-social">
      <ol className="cs-stack">{social.map(([name, href], index) => <li key={index} className="cs-social-row">
        <label className="ts-field"><span>Network</span><input list="cs-networks" value={name} maxLength={80} onChange={(event) => { const value = event.target.value; rewrite(social.map((entry, i) => i === index ? [value, entry[1]] : entry)); }} /></label>
        <label className="ts-field"><span>Address</span><input type="url" value={href} maxLength={2048} placeholder="https://" onChange={(event) => { const value = event.target.value; rewrite(social.map((entry, i) => i === index ? [entry[0], value] : entry)); }} /></label>
        <IconButton danger label={`Remove ${name}`} onClick={() => rewrite(social.filter((_, i) => i !== index))}><Trash2 size={14} aria-hidden="true" /></IconButton>
      </li>)}</ol>
      <datalist id="cs-networks">{networks.map((name) => <option key={name} value={name} />)}</datalist>
      <button type="button" className="ts-add" disabled={social.length >= 20} onClick={() => rewrite([...social, [unused, "https://"]])}><Plus size={16} aria-hidden="true" />Add a link</button>
    </Group>
  </>;
}

/* ---------- site details ---------- */
function Details({ api }: { api: Api }) {
  const { content, edit, pick, host } = api;
  return <>
    <Group title="Name" hint="Shown in the navigation, the footer and search results.">
      <Text label="Your name" value={content.identity.name} max={200} serif required onChange={(value) => edit((draft) => { draft.identity.name = value; })} />
      <Text label="Tagline" value={content.identity.tagline} max={300} onChange={(value) => edit((draft) => { draft.identity.tagline = optionalText(value); })} />
      <Photo label="Logo or monogram" url={content.identity.logo?.url} alt={content.identity.logo?.alt} host={host} onPick={() => pick({ title: "Logo", current: content.identity.logo?.url, alt: content.identity.logo?.alt, removable: true, apply: (choice) => edit((draft) => { draft.identity.logo = media(choice); }) })} />
    </Group>
    <Group title="Search & sharing">
      <Text label="Page title" value={content.seo.title} max={200} onChange={(value) => edit((draft) => { draft.seo.title = optionalText(value); })} />
      <Text label="Search description" value={content.seo.description} area rows={3} max={500} onChange={(value) => edit((draft) => { draft.seo.description = optionalText(value); })} />
      <Photo label="Sharing image" note="Shown when the link is shared." url={content.seo.socialImage?.url} alt={content.seo.socialImage?.alt} host={host} onPick={() => pick({ title: "Sharing image", current: content.seo.socialImage?.url, alt: content.seo.socialImage?.alt, removable: true, apply: (choice) => edit((draft) => { draft.seo.socialImage = media(choice); }) })} />
    </Group>
    <Group title="Motion">
      <Check label="Turn off animations on the website" checked={content.settings?.disableAnimations ?? false} onChange={(disableAnimations) => edit((draft) => { draft.settings = { ...draft.settings, disableAnimations }; })} />
    </Group>
    {host.siteAddress && <Group title="Website"><div className="ts-field"><span>Website address</span><a className="ts-address" href={host.siteAddress} target="_blank" rel="noreferrer">{host.siteAddress}</a></div></Group>}
  </>;
}
