import type { CustomerReview } from "@habesha/contracts";
import type { ReactNode } from "react";

function Panel({title,description,children}:{title:string;description:string;children:ReactNode}) { return <section className="min-w-0 py-1" aria-labelledby="customer-review-panel-title"><div className="mb-5 border-b border-border pb-4"><h2 id="customer-review-panel-title" className="text-xl font-semibold tracking-tight">{title}</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">{description}</p></div>{children}</section>; }

export function CustomerReviewSelectionPanel({ role, reviews = [], selectedReviewIds, onSelectionChange }: {
  role: "owner" | "editor";
  reviews?: CustomerReview[];
  selectedReviewIds: string[];
  onSelectionChange: (reviewIds: string[]) => void;
}) {
  if (role === "editor") return <Panel title="Customer reviews" description="Only the website owner can manage the reviews selected for this website."><p className="rounded-lg border border-warning/30 bg-warning-soft p-4 text-sm leading-6 text-warning" role="note">Your Editor access lets you update other website content. Ask the website owner to select, deselect, or reorder Customer Reviews.</p></Panel>;
  return <Panel title="Customer reviews" description="Choose testimonials from the website owner’s account library. Save Draft to update this website; selected reviews become public only after publishing."><div className="space-y-3">{reviews.length ? reviews.map((review) => <label key={review.id} className="flex cursor-pointer items-center gap-3 rounded-xl border p-3"><input type="checkbox" checked={selectedReviewIds.includes(review.id)} onChange={(event) => { const ids=selectedReviewIds.filter((id)=>id!==review.id);if(event.target.checked)ids.push(review.id);onSelectionChange(ids); }} /><span className="min-w-0 flex-1"><span className="block font-medium">{review.customerName}</span><span className="text-sm text-muted-foreground">{"★".repeat(review.rating)} · used on {review.websites.length} websites</span></span></label>) : <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">The website owner’s review library is empty. Add testimonials in Customer Reviews first.</p>}</div></Panel>;
}
