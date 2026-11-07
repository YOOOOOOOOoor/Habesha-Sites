import { ArrowRight, Coffee } from "lucide-react";
import { Link } from "react-router";

export function HomePage() {
  return (
    <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col px-6 py-8 sm:px-10">
      <header className="flex items-center gap-3">
        <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <Coffee aria-hidden="true" size={20} />
        </span>
        <span className="font-semibold tracking-tight">Habesha Sites</span>
      </header>

      <main className="flex flex-1 flex-col justify-center py-20">
        <p className="mb-5 text-sm font-medium uppercase tracking-[0.18em] text-muted-foreground">
          Made for local business
        </p>
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight sm:text-6xl">
          Your business online, simply.
        </h1>
        <p className="mt-6 max-w-xl text-lg leading-8 text-muted-foreground">
          Habesha Sites helps Ethiopian businesses create and manage a clear,
          welcoming home on the web.
        </p>
        <div className="mt-9 flex flex-wrap gap-3">
          <Link
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-medium text-primary-foreground transition hover:opacity-90"
            to="/admin"
          >
            Admin placeholder <ArrowRight aria-hidden="true" size={16} />
          </Link>
          <Link
            className="inline-flex items-center rounded-lg border border-border bg-card px-5 py-3 text-sm font-medium transition hover:bg-muted"
            to="/site/demo-cafe"
          >
            Public site example
          </Link>
        </div>
      </main>

      <footer className="border-t border-border py-5 text-sm text-muted-foreground">
        A simple starting point for a stronger online presence.
      </footer>
    </div>
  );
}
