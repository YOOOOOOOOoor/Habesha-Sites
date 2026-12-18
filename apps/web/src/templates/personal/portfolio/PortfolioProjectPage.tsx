import { useCallback, useEffect, useRef, useState } from "react";
import type { SharedMediaReference } from "@habesha/contracts";
import { PublicEntranceReveal } from "@/features/marketing/PublicEntranceReveal";
import type { PortfolioProjectSelection } from "../portfolioProjectRoutes";
import { displayHost, externalProjectUrl, pad, paragraphs, type PortfolioModel } from "./portfolioModel";

const hideBrokenImage = (event: { currentTarget: HTMLImageElement }) => { event.currentTarget.style.display = "none"; };

/** A native <dialog> image viewer: arrow keys move, Esc and the close button dismiss, focus returns to the opener. */
function GalleryViewer({ images, index, resolve, onChange, onClose }: { images: SharedMediaReference[]; index: number; resolve(source: SharedMediaReference): string | undefined; onChange(index: number): void; onClose(): void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open && typeof dialog.showModal === "function") dialog.showModal();
  }, []);
  const step = useCallback((offset: number) => onChange((index + offset + images.length) % images.length), [images.length, index, onChange]);
  const current = images[index]!;
  return <dialog aria-label="Project image viewer" className="ppr-viewer" onCancel={(event) => { event.preventDefault(); onClose(); }} onClick={(event) => { if (event.target === event.currentTarget) onClose(); }} onKeyDown={(event) => {
    if (event.key === "ArrowRight") { event.preventDefault(); step(1); }
    if (event.key === "ArrowLeft") { event.preventDefault(); step(-1); }
  }} ref={dialogRef}>
    <figure className="ppr-viewer__figure">
      <img alt={current.alt ?? ""} src={resolve(current)} />
      <figcaption>{current.caption ?? current.alt ?? ""}<span className="ppr-viewer__count">{index + 1} / {images.length}</span></figcaption>
    </figure>
    <div className="ppr-viewer__controls">
      {images.length > 1 && <button aria-label="Previous image" className="ppr-knob" onClick={() => step(-1)} type="button"><span aria-hidden="true">←</span></button>}
      <button aria-label="Close image viewer" className="ppr-knob" onClick={onClose} type="button" autoFocus><span aria-hidden="true">✕</span></button>
      {images.length > 1 && <button aria-label="Next image" className="ppr-knob" onClick={() => step(1)} type="button"><span aria-hidden="true">→</span></button>}
    </div>
  </dialog>;
}

function ProjectGallery({ model, images }: { model: PortfolioModel; images: SharedMediaReference[] }) {
  const [open, setOpen] = useState<number>();
  const trackRef = useRef<HTMLUListElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const close = useCallback(() => { setOpen(undefined); openerRef.current?.focus(); }, []);
  const scrollBy = (direction: number) => {
    const track = trackRef.current;
    if (!track) return;
    const item = track.querySelector<HTMLElement>("li");
    track.scrollBy({ left: direction * (item?.offsetWidth ?? track.clientWidth * 0.8), behavior: "smooth" });
  };
  const resolve = (source: SharedMediaReference) => model.image(source);
  return <section className="ppr-section ppr-gallery" aria-labelledby="ppr-gallery-title">
    <div className="ppr-gallery__head">
      <h2 className="ppr-kicker" id="ppr-gallery-title">Gallery</h2>
      {images.length > 1 && <div className="ppr-gallery__nav">
        <button aria-label="Scroll gallery back" className="ppr-knob" onClick={() => scrollBy(-1)} type="button"><span aria-hidden="true">←</span></button>
        <button aria-label="Scroll gallery forward" className="ppr-knob" onClick={() => scrollBy(1)} type="button"><span aria-hidden="true">→</span></button>
      </div>}
    </div>
    <ul className={"ppr-gallery__grid ppr-gallery__grid--" + Math.min(images.length, 4)} ref={trackRef}>
      {images.map((item, index) => <li key={item.url + index}>
        <figure>
          <button aria-label={"Open image " + (index + 1) + (item.alt ? ": " + item.alt : "")} className="ppr-well ppr-gallery__well" onClick={(event) => { openerRef.current = event.currentTarget; setOpen(index); }} type="button">
            <img alt={item.alt ?? ""} loading="lazy" onError={hideBrokenImage} src={resolve(item)} />
          </button>
          {item.caption && <figcaption className="ppr-caption">{item.caption}</figcaption>}
        </figure>
      </li>)}
    </ul>
    {open !== undefined && <GalleryViewer images={images} index={open} onChange={setOpen} onClose={close} resolve={resolve} />}
  </section>;
}

export function PortfolioProjectPage({ model, selection }: { model: PortfolioModel; selection: PortfolioProjectSelection }) {
  const { project, index } = selection;
  const { projects } = model;
  const total = projects.length;
  const external = externalProjectUrl(project.href);
  const technologies = project.technologies ?? [];
  const facts = [
    project.category && { label: "Category", value: project.category },
    project.year && { label: "Year", value: project.year },
    project.role && { label: "Role", value: project.role },
    technologies.length > 0 && { label: "Stack", value: technologies.slice(0, 4).join(" · ") + (technologies.length > 4 ? " · …" : "") },
  ].filter((fact): fact is { label: string; value: string } => Boolean(fact));
  const cover = model.projectImage(project, index);
  const body = paragraphs(project.body);
  const challenge = paragraphs(project.challenge);
  const solution = paragraphs(project.solution);
  const hasStory = body.length > 0 || challenge.length > 0 || solution.length > 0;
  const gallery = project.gallery ?? [];
  const previous = total > 1 ? projects[(index - 1 + total) % total] : undefined;
  const next = total > 1 ? projects[(index + 1) % total] : undefined;
  const neighbour = (target: typeof previous, targetIndex: number, direction: "previous" | "next") => {
    if (!target) return null;
    const { src } = model.projectImage(target, targetIndex);
    return <a className={"ppr-raised ppr-neighbour ppr-neighbour--" + direction} href={model.projectHref(target)}>
      <span aria-hidden="true" className="ppr-well ppr-neighbour__thumb">{src && <img alt="" loading="lazy" onError={hideBrokenImage} src={src} />}</span>
      <span className="ppr-neighbour__text"><span className="ppr-kicker">{direction === "previous" ? "← Previous project" : "Next project →"}</span><span className="ppr-display ppr-neighbour__title">{target.title}</span></span>
    </a>;
  };
  return <article className="ppr-project-page" aria-labelledby="ppr-project-title">
    <PublicEntranceReveal className="ppr-reveal">
      <header className="ppr-project-head">
        <a aria-label="All projects" className="ppr-knob ppr-project-head__back" href={model.navHref("/#work")}><span aria-hidden="true">←</span></a>
        <div className="ppr-project-head__copy">
          <p className="ppr-kicker"><a href={model.navHref("/#work")}>All projects</a>{total > 0 ? ` · Project ${index + 1} of ${total}` : ""}</p>
          <h1 className="ppr-display ppr-project-head__title" id="ppr-project-title">{project.title}</h1>
          {project.description && <p className="ppr-lede">{project.description}</p>}
        </div>
        <span aria-hidden="true" className="ppr-deboss ppr-project-head__number">{pad(index + 1)}</span>
      </header>
      {(facts.length > 0 || external) && <div className="ppr-inset ppr-facts">
        {facts.length > 0 && <dl>{facts.map((fact) => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>}
        {external && <a className="ppr-raised ppr-button ppr-button--small" href={external} rel="noreferrer" target="_blank">Visit live site <span aria-hidden="true">↗</span></a>}
      </div>}
      {cover.src && <figure className="ppr-project-cover">
        <div className="ppr-well ppr-project-cover__well"><img alt={cover.alt} onError={hideBrokenImage} src={cover.src} /></div>
        {project.image?.caption && <figcaption className="ppr-caption">{project.image.caption}</figcaption>}
      </figure>}
    </PublicEntranceReveal>
    {(hasStory || technologies.length > 0) && <PublicEntranceReveal className="ppr-reveal"><section className={"ppr-story" + (hasStory ? "" : " ppr-story--plate-only")} aria-label="About this project">
      {(technologies.length > 0 || external) && <aside className="ppr-raised ppr-plate ppr-story__plate">
        {technologies.length > 0 && <><p className="ppr-kicker">Technologies and tools</p><ul className="ppr-tags">{technologies.map((technology, techIndex) => <li className="ppr-tag" key={technology + techIndex}>{technology}</li>)}</ul></>}
        {external && <a className="ppr-field ppr-story__link" href={external} rel="noreferrer" target="_blank">{displayHost(external)} <span aria-hidden="true">↗</span></a>}
      </aside>}
      {hasStory && <div className="ppr-story__text">
        {body.length > 0 && <div className="ppr-story__block"><h2 className="ppr-kicker">Background</h2>{body.map((paragraph, paragraphIndex) => <p className={paragraphIndex === 0 ? "ppr-story__lead" : undefined} key={paragraphIndex}>{paragraph}</p>)}</div>}
        {(challenge.length > 0 || solution.length > 0) && <div className="ppr-story__pair">
          {challenge.length > 0 && <div className="ppr-inset ppr-story__panel"><h2 className="ppr-kicker ppr-kicker--accent">Challenge</h2>{challenge.map((paragraph, paragraphIndex) => <p key={paragraphIndex}>{paragraph}</p>)}</div>}
          {solution.length > 0 && <div className="ppr-raised ppr-story__panel"><h2 className="ppr-kicker ppr-kicker--accent">Solution</h2>{solution.map((paragraph, paragraphIndex) => <p key={paragraphIndex}>{paragraph}</p>)}</div>}
        </div>}
      </div>}
    </section></PublicEntranceReveal>}
    {gallery.length > 0 && <PublicEntranceReveal className="ppr-reveal"><ProjectGallery images={gallery} model={model} /></PublicEntranceReveal>}
    {(previous || next) && <PublicEntranceReveal className="ppr-reveal"><nav className="ppr-neighbours" aria-label="More projects">
      {previous && previous !== next ? neighbour(previous, (index - 1 + total) % total, "previous") : null}
      {next && neighbour(next, (index + 1) % total, "next")}
    </nav></PublicEntranceReveal>}
  </article>;
}
