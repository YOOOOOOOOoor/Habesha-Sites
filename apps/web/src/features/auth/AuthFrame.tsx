import type { ReactNode } from "react";
import { Link } from "react-router";
import { CircleCheck } from "lucide-react";
import { BrandPetals } from "@/components/PortalHeaderFrame";
import { ThemeToggle } from "@/components/ThemeToggle";
import { templateScreenshot } from "@/features/marketing/home/homeAssets";
import "@/styles/authPages.css";

export function AuthLogo() {
  return <Link aria-label="Habesha Sites home" className="au-logo" to="/"><BrandPetals className="au-petals" />Habesha Sites</Link>;
}

/** The picture beside the form: a headline, a photo and a phone showing a real template. */
export function AuthAside({ title = "Your business.", line = "Your way.", templateId = "cafe-heritage" }: { title?: string; line?: string; templateId?: string }) {
  const phone = templateScreenshot(templateId, "mobile") ?? templateScreenshot("cafe-heritage", "mobile");
  return (
    <aside aria-label="About Habesha Sites" className="au-aside">
      <div aria-hidden="true" className="au-aside-photo"><img alt="" decoding="async" src="/assets/brand/buna.jpg" /></div>
      <p className="au-aside-title">{title}<span>{line}</span></p>
      {phone && <div aria-hidden="true" className="au-aside-phone"><img alt="" decoding="async" height={phone.height} src={phone.src} width={phone.width} /></div>}
      <p className="au-tag"><CircleCheck aria-hidden="true" focusable="false" />Desktop &amp; mobile</p>
    </aside>
  );
}

/** The shared frame of the account pages: brand and theme on top, the form panel, and the picture beside it. */
export function AuthFrame({ action, aside, labelledBy, children }: { action?: ReactNode; aside?: ReactNode; labelledBy: string; children: ReactNode }) {
  return (
    <div className="au-page">
      <header className="au-top">
        <AuthLogo />
        <div className="au-actions">{action}<ThemeToggle className="au-theme" /></div>
      </header>
      <div className="au-split">
        <section aria-labelledby={labelledBy} className="au-panel"><div className="au-wrap">{children}</div></section>
        {aside ?? <AuthAside />}
      </div>
      <footer className="au-foot"><span>© {new Date().getFullYear()} Habesha Sites</span><Link className="au-link" to="/">Back to home</Link></footer>
    </div>
  );
}
