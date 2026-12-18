import { Clock, Lock, MapPin, Phone, Store, Check } from "lucide-react";
import type { CSSProperties } from "react";
import type { ResolvedHomepageContent } from "@habesha/contracts";
import { FrameShot, resolveTemplateFrame } from "./HomeHero";
import { Accented, HomeImage, Icon } from "./homeUi";

/** Scroll position (0–1 through the section) where each step's demo stage begins. Shared with useHomeMotion. */
export const STORY_STAGES = [0, 0.24, 0.5, 0.76] as const;

/**
 * "How it works": the steps on the left, an animated demo on the right that grows a plain listing into a
 * published website as the section scrolls. With reduced motion it is a static, fully revealed layout.
 */
export function HomeStory({ steps, visibleIds }: { steps: ResolvedHomepageContent["steps"]; visibleIds?: ReadonlySet<string> }) {
  const { business, step1, step3, step4 } = steps.demo;
  const phone = resolveTemplateFrame(step4.phone, "mobile", "cafe-heritage", visibleIds);
  const scrollToStep = (index: number) => {
    const story = document.querySelector<HTMLElement>("[data-home-story]");
    if (!story) return;
    const top = story.getBoundingClientRect().top + window.scrollY;
    const span = story.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + span * (STORY_STAGES[index]! + 0.12), behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  const [lead = "", ...restOfTitle] = step3.heroTitle.split("\n");
  return <section aria-labelledby="story-title" className="lp-story" data-home-story id="how-it-works" tabIndex={-1}>
    <div className="lp-story-pin">
      <div className="lp-wrap lp-story-grid">
        <div className="lp-story-copy">
          <span className="lp-kicker">{steps.kicker}</span>
          <h2 className="lp-h-lg" id="story-title"><Accented accent={steps.headingAccent} text={steps.heading} /></h2>
          <ol className="lp-steps" data-home-steps>
            {steps.items.map((item, index) => <li data-state={index === 0 ? "active" : undefined} key={`${item.number}-${index}`}>
              <button onClick={() => scrollToStep(index)} type="button"><span className="lp-n">{item.number}</span><span className="lp-t">{item.title}</span><span className="lp-d">{item.description}</span><span aria-hidden="true" className="lp-bar"><i /></span></button>
            </li>)}
          </ol>
        </div>

        <div aria-hidden="true" className="lp-stage" data-home-stage>
          <div className="lp-bf">
            <div className="lp-bf-bar"><i /><i /><i /><span className="lp-bf-url"><Icon icon={Lock} /><span className="lp-url-draft">{step1.draftUrl}</span><span className="lp-url-live">ethiosites… /site/{business.slug}</span></span></div>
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
          <div className="lp-phone"><div className="lp-phone-screen"><FrameShot frame={phone} /></div></div>
          <span className="lp-pill-live lp-live-badge"><b><Icon icon={Check} /></b>{step4.badge}</span>
          <svg className="lp-stage-cursor" viewBox="0 0 24 24"><path d="M4 2l16 9-7 2-3 7z" fill="#131418" stroke="#fff" strokeLinejoin="round" strokeWidth="1.5" /></svg>
        </div>
      </div>
    </div>
  </section>;
}
