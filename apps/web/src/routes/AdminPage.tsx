import { Link } from "react-router";

export function AdminPage() {
  return (
    <section className="mx-auto flex min-h-screen w-full max-w-4xl flex-col px-6 py-10 sm:px-10">
      <Link className="text-sm text-muted-foreground hover:text-foreground" to="/">
        ← Habesha Sites
      </Link>
      <div className="mt-20 rounded-2xl border border-border bg-card p-8 shadow-sm sm:p-12">
        <p className="text-sm font-medium text-primary">Admin area</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Dashboard placeholder</h1>
        <p className="mt-3 max-w-xl leading-7 text-muted-foreground">
          The admin workspace will be built in a later step.
        </p>
      </div>
    </section>
  );
}
