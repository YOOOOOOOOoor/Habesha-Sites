import { Link, useParams } from "react-router";
import type { PublicWebsiteData } from "@/templates/cafe/publicWebsiteData";

interface PublicWebsitePageProps {
  websiteData?: PublicWebsiteData;
}

export function PublicWebsitePage({ websiteData }: PublicWebsitePageProps) {
  const { slug } = useParams();

  if (!websiteData) {
    return (
      <section className="mx-auto flex min-h-screen w-full max-w-4xl flex-col px-6 py-10 sm:px-10">
        <Link className="text-sm text-muted-foreground hover:text-foreground" to="/">
          ← Habesha Sites
        </Link>
        <div className="mt-20 rounded-2xl border border-border bg-card p-8 shadow-sm sm:p-12">
          <p className="text-sm font-medium text-primary">Public website route</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">Website placeholder</h1>
          <p className="mt-3 leading-7 text-muted-foreground">
            The website at <code className="rounded bg-muted px-1.5 py-0.5">/site/{slug}</code>{" "}
            will be rendered from its published content later.
          </p>
        </div>
      </section>
    );
  }

  return (
    <>
      <title>{websiteData.seo.title}</title>
      <meta name="description" content={websiteData.seo.description} />
      {websiteData.seo.canonicalUrl ? (
        <link rel="canonical" href={websiteData.seo.canonicalUrl} />
      ) : null}
      <meta property="og:title" content={websiteData.seo.title} />
      <meta property="og:description" content={websiteData.seo.description} />
      {websiteData.seo.openGraphImageUrl ? (
        <meta property="og:image" content={websiteData.seo.openGraphImageUrl} />
      ) : null}
      <section className="mx-auto flex min-h-screen w-full max-w-4xl flex-col px-6 py-10 sm:px-10">
        <Link className="text-sm text-muted-foreground hover:text-foreground" to="/">
          ← Habesha Sites
        </Link>
        <article className="mt-20 rounded-2xl border border-border bg-card p-8 shadow-sm sm:p-12">
          <p className="text-sm font-medium text-primary">Public website placeholder</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight">{websiteData.businessName}</h1>
          <p className="mt-3 leading-7 text-muted-foreground">{websiteData.description}</p>
        </article>
      </section>
    </>
  );
}
