import { Link } from "react-router";

export function NotFoundPage() {
  return (
    <section className="mx-auto flex min-h-screen w-full max-w-4xl flex-col px-6 py-10 sm:px-10">
      <h1 className="mt-24 text-3xl font-semibold">Page not found</h1>
      <Link className="mt-4 text-primary hover:underline" to="/">
        Return home
      </Link>
    </section>
  );
}
