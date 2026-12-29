import { ArrowUpRight, Clock, Lock, MapPin, Phone, Store, Check } from "lucide-react";
import { memo, useEffect, useMemo, useRef, type CSSProperties } from "react";
import type { ResolvedHomepageContent } from "@habesha/contracts";
import { FrameShot, resolveTemplateFrame } from "./HomeHero";
import { Accented, HomeImage, Icon } from "./homeUi";
import { useStorySteps } from "./useStorySteps";

/**
 * "How it works": the steps, and a demo stage that grows a plain listing into a published website. One
 * scroll, swipe or arrow key moves one step and plays that step's animation (useStorySteps); past the
 * last step, or back before the first, the page scrolls on. On phones the visual sits on top with the
 * active step's text below it and a progress control. With reduced motion every change is instant.
 */
export function HomeStory({ steps, visibleIds }: { steps: ResolvedHomepageContent["steps"]; visibleIds?: ReadonlySet<string> }) {
  const phone = useMemo(() => resolveTemplateFrame(steps.demo.step4.phone, "mobile", "cafe-heritage", visibleIds), [steps.demo.step4.phone, visibleIds]);
  const sectionRef = useRef<HTMLElement>(null);
  const [step, goTo] = useStorySteps(sectionRef, steps.items.length);
  // will-change only while a step change plays, so the page keeps few layers the rest of the time. A DOM
  // attribute, not React state, so it costs no extra render.
  const firstStep = useRef(true);
  useEffect(() => {
    const section = sectionRef.current;
    if (firstStep.current || !section) { firstStep.current = false; return; }
    section.dataset.animating = "";
    const timer = window.setTimeout(() => { delete section.dataset.animating; }, 1200);
    return () => window.clearTimeout(timer);
  }, [step]);
  // Decode the stage's pictures before the section arrives, so no step waits on an image.
  useEffect(() => {
    const section = sectionRef.current;
    if (!section || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      section.querySelectorAll<HTMLImageElement>(".lp-stage img").forEach((image) => { image.loading = "eager"; void image.decode?.().catch(() => undefined); });
    }, { rootMargin: "900px 0px" });
    observer.observe(section);
    return () => observer.disconnect();
  }, []);
  const active = steps.items[Math.min(step, steps.items.length - 1)];
  return <section aria-labelledby="story-title" className="lp-story" data-home-story data-step={step} id="how-it-works" ref={sectionRef} tabIndex={-1}>
    <div className="lp-story-pin">
      <div className="lp-wrap lp-story-grid">
        <div className="lp-story-copy">
          <h2 id="story-title"><Accented accent={steps.headingAccent} text={steps.heading} /></h2>
          <div aria-hidden="true" className="lp-journey"><span>0{step + 1} / 0{steps.items.length}</span><i style={{ "--part": (step + 1) / steps.items.length } as CSSProperties} /></div>
          <ol className="lp-steps" data-home-steps>
            {steps.items.map((item, index) => <li data-state={index === step ? "active" : index < step ? "done" : undefined} key={`${item.number}-${index}`}>
              <button aria-current={index === step ? "step" : undefined} onClick={() => goTo(index)} type="button"><span className="lp-n">{index < step ? <Icon icon={Check} /> : item.number}</span><span className="lp-t">{item.title}</span><span className="lp-d">{item.description}</span><Icon className="lp-step-go" icon={ArrowUpRight} /><span aria-hidden="true" className="lp-bar"><i /></span></button>
            </li>)}
          </ol>
        </div>

        <StoryStage demo={steps.demo} phone={phone} />
        {/* Phones: the active step's text under the visual. The list above carries it for screen readers. */}
        {active && <div aria-hidden="true" className="lp-story-caption" key={step}><span className="lp-cap-n">Step {step + 1} of {steps.items.length}</span><h3>{active.title}</h3><p>{active.description}</p></div>}
      </div>
    </div>
  </section>;
}

/**
 * The demo stage. It doesn't depend on the step (CSS reads data-step on the section), so it is memoized:
 * a step change re-renders only the step list and caption, not the pictures.
 */
const StoryStage = memo(function StoryStage({ demo, phone }: { demo: ResolvedHomepageContent["steps"]["demo"]; phone: ReturnType<typeof resolveTemplateFrame> }) {
  const { business, step1, step3, step4 } = demo;
  const [lead = "", ...restOfTitle] = step3.heroTitle.split("\n");
  return <>
  <div aria-hidden="true" className="lp-stage" data-home-stage>
    <div className="lp-bf">
      <div className="lp-bf-bar"><i /><i /><i /><span className="lp-bf-url"><Icon icon={Lock} /><span className="lp-url-draft">{step1.draftUrl}</span><span className="lp-url-live">habeshasites… /site/{business.slug}</span></span></div>
      <div className="lp-bf-screen">
        <div className="lp-ms">
          <div className="lp-ms-basic"><div className="lp-listing">
            {step1.photoMissing ? <div className="lp-ph">{step1.photoPlaceholder}</div> : <HomeImage className="lp-listing-photo" image={{ ...step1.photo, decorative: true }} />}
            <h4>{business.name}</h4>
            <p><Icon icon={MapPin} />{business.location}</p>
            <p><Icon icon={Phone} />{business.phone}</p>
            <p><Icon icon={Clock} />{step1.hoursMissing}</p>
          </div></div>
          <div className="lp-ms-draft"><div className="lp-sk-nav"><span className="lp-sk" style={{ width: 60 }} /><span className="lp-grow" /><span className="lp-sk" style={{ width: 36 }} /><span className="lp-sk" style={{ width: 36 }} /><span className="lp-sk" style={{ width: 36 }} /></div>
            <div className="lp-sk-body"><div className="lp-sk-hero"><b>{business.name}</b><span className="lp-sk lp-sk-fill" style={{ width: "70%" }} /><span className="lp-sk lp-sk-fill" style={{ width: "46%" }} /></div>
              <div style={{ display: "grid", gap: 8, alignContent: "start" }}><span className="lp-field-pop"><Icon icon={Store} />{business.category}</span><span className="lp-field-pop"><Icon icon={Clock} />{business.hours}</span><span className="lp-field-pop"><Icon icon={MapPin} />{business.location}</span></div>
              <div style={{ display: "grid", gap: 8, alignContent: "start" }}><span className="lp-sk lp-sk-fill" style={{ height: 64 }} /><span className="lp-sk lp-sk-fill" style={{ width: "80%" }} /><span className="lp-sk lp-sk-fill" style={{ width: "60%" }} /></div>
            </div></div>
          <div className="lp-ms-site">
            <div className="lp-ms-nav"><span>Home</span><span>Menu</span><span>Our story</span><span className="lp-logo-b">{business.name.trim().charAt(0).toUpperCase()}</span><span>Gallery</span><span>Visit</span></div>
            <div className="lp-ms-hero"><div><h4>{lead}{restOfTitle.map((line, index) => <span key={index}><br />{line}</span>)}</h4><p>{step3.heroText}</p><span className="lp-ms-btn">{step3.button}</span></div></div>
            <div className="lp-ms-menu">
              {step3.dishes.map((dish, index) => <div className="lp-ms-card" key={`${dish.name}-${index}`} style={{ "--k": index } as CSSProperties}><HomeImage image={{ ...dish.image, decorative: true }} sizes="160px" /><div><b>{dish.name}</b><span>{dish.price}</span></div></div>)}
            </div>
          </div>
        </div>
      </div>
    </div>
    <div className="lp-phone"><div className="lp-phone-screen"><FrameShot frame={phone} lazy /></div></div>
    <span className="lp-pill-live lp-live-badge"><b><Icon icon={Check} /></b>{step4.badge}</span>
    <span className="lp-stage-cursor"><svg viewBox="0 0 24 24"><path d="M5 4l16 9-7 2-3 7z" fill="rgba(0,0,0,.22)" /><path d="M4 2l16 9-7 2-3 7z" fill="#131418" stroke="#fff" strokeLinejoin="round" strokeWidth="1.5" /></svg></span>
  </div>
  </>;
});
