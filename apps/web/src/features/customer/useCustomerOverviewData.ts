import { useEffect, useState } from "react";
import type { CustomerDashboard, CustomerSubscriptionSummary, CustomerWebsiteReview, WebsitePublication } from "@habesha/contracts";
import { fetchCustomerWebsiteReviews } from "./customerApi";
import { fetchWebsitePublication } from "@/features/websites/websiteApi";
import { fetchWebsiteAnalytics, type AnalyticsReport } from "./analyticsComparison";

type Website = CustomerDashboard["websites"][number];
export type Loadable<T> = { status: "loading" } | { status: "ready"; value: T } | { status: "error" } | { status: "off" };

/** Publication state (unpublished changes, pending approval) for each website, keyed by website id. */
export function useWebsitePublications(websites: Website[] | undefined, limit = 24) {
  const [publications, setPublications] = useState<Record<string, WebsitePublication>>({});
  const key = (websites ?? []).slice(0, limit).map((site) => `${site.id}:${site.revision ?? ""}:${site.updatedAt}`).join("|");
  useEffect(() => {
    const sites = (websites ?? []).slice(0, limit);
    if (!sites.length) { setPublications({}); return; }
    const controller = new AbortController();
    void Promise.allSettled(sites.map(async (site) => [site.id, await fetchWebsitePublication(site.id, controller.signal)] as const)).then((results) => {
      if (controller.signal.aborted) return;
      setPublications(Object.fromEntries(results.flatMap((result) => result.status === "fulfilled" ? [result.value] : [])));
    });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key captures every field the requests depend on
  }, [key, limit]);
  return publications;
}

/** Last-30-days analytics for owned, publicly visible websites when the plan includes visitor analytics. */
export function useOverviewAnalytics(websites: Website[] | undefined, analyticsEnabled: boolean | undefined) {
  const [state, setState] = useState<Loadable<Array<{ website: Website; report: AnalyticsReport }>>>({ status: "loading" });
  const sites = (websites ?? []).filter((site) => site.membershipRole === "owner" && site.access.website.status === "publicly_accessible").slice(0, 6);
  const key = sites.map((site) => site.id).join("|");
  useEffect(() => {
    if (analyticsEnabled === undefined) { setState({ status: "loading" }); return; }
    if (!analyticsEnabled || !sites.length) { setState({ status: "off" }); return; }
    const controller = new AbortController();
    setState({ status: "loading" });
    void Promise.allSettled(sites.map(async (website) => ({ website, report: await fetchWebsiteAnalytics(website.id, "30d", controller.signal) }))).then((results) => {
      if (controller.signal.aborted) return;
      const loaded = results.flatMap((result) => result.status === "fulfilled" && result.value.report.enabled ? [result.value] : []);
      setState(loaded.length ? { status: "ready", value: loaded } : { status: "error" });
    });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key captures the website list
  }, [key, analyticsEnabled]);
  return state;
}

/** Visitor reviews on owned websites that the Owner has not moderated yet. */
export function useUnmoderatedReviews(websites: Website[] | undefined, reviewsEnabled: boolean | undefined) {
  const [state, setState] = useState<Loadable<Array<CustomerWebsiteReview & { website: Website }>>>({ status: "loading" });
  const owned = (websites ?? []).filter((site) => site.membershipRole === "owner");
  const key = owned.map((site) => site.id).join("|");
  useEffect(() => {
    if (reviewsEnabled === undefined) { setState({ status: "loading" }); return; }
    if (!reviewsEnabled || !owned.length) { setState({ status: "off" }); return; }
    let active = true;
    void Promise.allSettled(owned.map(async (website) => (await fetchCustomerWebsiteReviews(website.id)).map((review) => ({ ...review, website })))).then((results) => {
      if (!active) return;
      if (results.every((result) => result.status === "rejected")) { setState({ status: "error" }); return; }
      const reviews = results.flatMap((result) => result.status === "fulfilled" ? result.value : []).filter((review) => review.moderatedAt === null);
      reviews.sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt));
      setState({ status: "ready", value: reviews });
    });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key captures the website list
  }, [key, reviewsEnabled]);
  return state;
}

export type SubscriptionUsage = CustomerSubscriptionSummary["usage"]["perWebsite"][number];
