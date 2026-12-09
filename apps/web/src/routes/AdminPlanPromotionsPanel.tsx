import { useEffect, useState, type FormEvent } from "react";
import { CalendarClock, Clock3, Percent, Tag } from "lucide-react";
import { type PlanKey } from "@habesha/contracts";
import { createAdminPlanPromotion, deactivateAdminPlanPromotion, fetchAdminPlanPromotions, updateAdminPlanPromotion } from "@/features/customer/subscriptionApi";
import { BaseSelect } from "@/components/ui/select";

const names: Record<PlanKey,string> = { legacy_free:"Legacy plan", free:"Essential", basic:"Professional", premium:"Business Plus", test_plan:"Test Plan" };
const input="mt-1 min-h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const periodName=(period:string)=>period==="annual"?"Yearly":period==="monthly"?"Monthly":"Monthly and yearly";
function localDateTime(value:string){const date=new Date(value);return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}T${String(date.getHours()).padStart(2,"0")}:${String(date.getMinutes()).padStart(2,"0")}`;}

export function AdminPlanPromotionsPanel(){
  const [data,setData]=useState<Awaited<ReturnType<typeof fetchAdminPlanPromotions>>>();
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  const [editingId,setEditingId]=useState<string|null>(null);
  const [form,setForm]=useState({name:"",planKey:"basic" as "free"|"basic"|"premium",billingPeriod:"both" as "monthly"|"annual"|"both",percentage:"",startsAt:"",endsAt:"",reason:""});
  const load=async()=>{try{setData(await fetchAdminPlanPromotions());setError("");}catch(e){setError(e instanceof Error?e.message:"Promotions could not be loaded.");}};
  useEffect(()=>{void load();},[]);
  const resetForm=()=>{setEditingId(null);setForm(current=>({...current,name:"",percentage:"",startsAt:"",endsAt:"",reason:""}));};
  const submit=async(event:FormEvent)=>{event.preventDefault();setBusy(true);setError("");setNotice("");try{const input={...form,percentage:Number(form.percentage),startsAt:new Date(form.startsAt).toISOString(),endsAt:new Date(form.endsAt).toISOString()};if(editingId)await updateAdminPlanPromotion(editingId,input);else await createAdminPlanPromotion(input);setNotice(editingId?"Promotion updated. Previously submitted payment quotes remain unchanged.":"Promotion scheduled. It applies only during its configured window.");resetForm();await load();}catch(e){setError(e instanceof Error?e.message:"Promotion could not be saved.");}finally{setBusy(false);}};
  const edit=(item:NonNullable<typeof data>["promotions"][number])=>setFormAndId(item);
  function setFormAndId(item:NonNullable<typeof data>["promotions"][number]){setEditingId(item.id);setForm({name:item.name,planKey:item.planKey as typeof form.planKey,billingPeriod:item.billingPeriod,percentage:String(item.percentage),startsAt:localDateTime(item.startsAt),endsAt:localDateTime(item.endsAt),reason:""});}
  const deactivate=async(id:string)=>{const reason=window.prompt("Reason for deactivating this promotion:")?.trim();if(!reason)return;setBusy(true);setError("");try{await deactivateAdminPlanPromotion(id,reason);setNotice("Promotion deactivated for new checkout sessions.");await load();}catch(e){setError(e instanceof Error?e.message:"Promotion could not be deactivated.");}finally{setBusy(false);}};

  return <section className="space-y-5" aria-labelledby="promotions-heading">
    <header><p className="text-sm font-medium text-primary">Pricing tools</p><h2 id="promotions-heading" className="mt-1 text-xl font-semibold">Limited-time promotions</h2><p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">Schedule a percentage discount for a plan and billing period. Overlapping active or scheduled promotions for the same period are rejected, and discounts are saved with each payment quote.</p></header>
    {error&&<p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-100" role="alert">{error}</p>}{notice&&<p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-100" role="status">{notice}</p>}
    <form className="rounded-2xl border border-border bg-card p-5 shadow-sm" onSubmit={event=>void submit(event)}>
      <div className="flex items-center gap-2"><Tag aria-hidden="true" className="text-primary" size={17}/><h3 className="font-semibold">{editingId?"Edit promotion":"Create a promotion"}</h3></div>
      <fieldset className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><legend className="sr-only">Promotion details</legend>
        <label className="text-sm font-medium">Promotion name<input className={input} maxLength={120} required value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
        <label className="text-sm font-medium">Plan<BaseSelect className="mt-1" value={form.planKey} onValueChange={value=>setForm({...form,planKey:value as typeof form.planKey})} options={[{value:"free",label:"Essential"},{value:"basic",label:"Professional"},{value:"premium",label:"Business Plus"}]}/></label>
        <label className="text-sm font-medium">Billing period<BaseSelect className="mt-1" value={form.billingPeriod} onValueChange={value=>setForm({...form,billingPeriod:value as typeof form.billingPeriod})} options={[{value:"both",label:"Monthly and yearly"},{value:"monthly",label:"Monthly"},{value:"annual",label:"Yearly"}]}/></label>
        <label className="text-sm font-medium">Discount percentage<div className="relative"><Percent aria-hidden="true" className="absolute right-3 top-3 text-muted-foreground" size={15}/><input className={`${input} pr-9`} max="100" min="0.01" required step="0.01" type="number" value={form.percentage} onChange={e=>setForm({...form,percentage:e.target.value})}/></div></label>
      </fieldset>
      <fieldset className="mt-4 grid gap-3 rounded-xl bg-muted/30 p-4 md:grid-cols-2"><legend className="px-1 text-sm font-semibold">Schedule</legend>
        <label className="text-sm font-medium">Start date and time<input className={input} required type="datetime-local" value={form.startsAt} onChange={e=>setForm({...form,startsAt:e.target.value})}/></label>
        <label className="text-sm font-medium">End date and time<input className={input} required type="datetime-local" value={form.endsAt} onChange={e=>setForm({...form,endsAt:e.target.value})}/></label>
        <label className="text-sm font-medium md:col-span-2">Reason<input className={input} maxLength={500} required value={form.reason} onChange={e=>setForm({...form,reason:e.target.value})}/></label>
      </fieldset>
      <div className="mt-4 flex flex-wrap justify-end gap-2">{editingId&&<button className="min-h-10 rounded-lg border border-border px-4 text-sm font-medium" onClick={resetForm} type="button">Cancel edit</button>}<button className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50" disabled={busy} type="submit"><CalendarClock size={15}/>{busy?"Saving…":editingId?"Save changes":"Schedule promotion"}</button></div>
    </form>
    <section aria-labelledby="promotion-list-heading" className="space-y-3"><div className="flex items-center gap-2"><Clock3 aria-hidden="true" className="text-muted-foreground" size={16}/><h3 id="promotion-list-heading" className="font-semibold">Promotion schedule</h3></div>
      {!data&&<p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground" role="status">Loading promotions…</p>}
      {data?.promotions.length===0&&<p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">No promotions configured.</p>}
      <div className="grid gap-3 lg:grid-cols-2">{data?.promotions.map(item=><article className="rounded-2xl border border-border bg-card p-4 shadow-sm" key={item.id}>
        <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h4 className="font-semibold">{item.name}</h4><p className="mt-1 text-sm text-muted-foreground">{names[item.planKey]} · {periodName(item.billingPeriod)}</p></div><span className={`rounded-full px-2.5 py-1 text-xs font-semibold capitalize ${item.status==="active"?"bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200":item.status==="scheduled"?"bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-100":"bg-muted text-muted-foreground"}`}>{item.status}</span></div>
        <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-muted/40 p-3 text-sm"><div><p className="text-xs text-muted-foreground">Discount</p><p className="mt-0.5 font-semibold">{item.percentage}%</p></div><div><p className="text-xs text-muted-foreground">Billing period</p><p className="mt-0.5 font-medium">{periodName(item.billingPeriod)}</p></div><div><p className="text-xs text-muted-foreground">Starts</p><p className="mt-0.5">{new Date(item.startsAt).toLocaleString()}</p></div><div><p className="text-xs text-muted-foreground">Ends</p><p className="mt-0.5">{new Date(item.endsAt).toLocaleString()}</p></div></div>
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3"><p className="max-w-xl text-xs leading-5 text-muted-foreground">{item.reason}</p>{item.isActive&&<div className="flex gap-2"><button className="min-h-9 rounded-lg border border-border px-3 text-xs font-medium hover:bg-muted" disabled={busy} onClick={()=>edit(item)} type="button">Edit</button><button className="min-h-9 rounded-lg border border-border px-3 text-xs font-medium text-destructive hover:bg-muted" disabled={busy} onClick={()=>void deactivate(item.id)} type="button">Deactivate</button></div>}</div>
      </article>)}</div>
      {data?.audit.length ? <details className="rounded-xl border border-border bg-card"><summary className="cursor-pointer px-4 py-3 text-sm font-medium">Promotion history ({data.audit.length})</summary><ol className="divide-y divide-border border-t border-border px-4">{data.audit.map(event=><li className="py-3 text-sm" key={event.id}><div className="flex flex-wrap justify-between gap-2"><span className="font-medium">{data.promotions.find(item=>item.id===event.promotionId)?.name??"Promotion"} · {event.action}</span><time className="text-xs text-muted-foreground">{new Date(event.occurredAt).toLocaleString()}</time></div><p className="mt-1 text-xs text-muted-foreground">{event.reason}</p></li>)}</ol></details>:null}
    </section>
  </section>;
}
