import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import type { CafeWebsiteContentV3 } from "@habesha/contracts";
import { moveArrayItem } from "./websiteBuilderModel";

type Question = NonNullable<CafeWebsiteContentV3["faq"]>["questions"][number];
const field = "mt-1 w-full editor-field-control rounded-lg border border-input bg-background px-3 py-2.5 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring";
const secondary = "min-h-9 rounded-lg border px-3 text-sm font-medium hover:bg-muted";

export function FaqEditorPanel({ title, questions, onChange }: { title: string; questions: Question[]; onChange: (change: (draft: CafeWebsiteContentV3) => void) => void }) {
  const [draft, setDraft] = useState<Question>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [confirmId, setConfirmId] = useState<string>();
  const save = () => {
    if (!draft) return;
    const next = { question: draft.question.trim(), answer: draft.answer.trim() };
    const nextErrors = { ...(next.question ? {} : { question: "Enter a question." }), ...(next.answer ? {} : { answer: "Enter an answer." }) };
    if (Object.keys(nextErrors).length) { setErrors(nextErrors); return; }
    onChange((content) => { content.faq ??= { title, questions: [] }; const index = content.faq.questions.findIndex((entry) => entry.id === draft.id); const value = { ...draft, ...next }; if (index < 0) content.faq.questions.push(value); else content.faq.questions[index] = value; });
    setDraft(undefined); setErrors({});
  };
  const edit = (question: Question) => { setDraft(structuredClone(question)); setErrors({}); setConfirmId(undefined); };
  const add = () => { setDraft({ id: crypto.randomUUID(), question: "", answer: "" }); setErrors({}); setConfirmId(undefined); };
  const remove = () => { if (!confirmId) return; onChange((content) => { if (content.faq) content.faq.questions = content.faq.questions.filter((entry) => entry.id !== confirmId); }); setConfirmId(undefined); };
  return <div className="space-y-5">
    <div><label className="block text-sm font-medium">FAQ section title<input className={field} maxLength={120} value={title} onChange={(event) => onChange((content) => { content.faq!.title = event.target.value; const section = content.presentation.sections.find((entry) => entry.id === "faq"); if (section) section.title = event.target.value; })} /></label><p className="mt-1 text-xs text-muted-foreground">Questions appear as expandable answers on your website.</p></div>
    {questions.length === 0 && !draft && <section className="rounded-xl border border-dashed p-6 text-center"><h3 className="font-semibold">No questions yet</h3><p className="mt-1 text-sm text-muted-foreground">Add a question visitors often ask.</p><button className={secondary + " mt-3"} onClick={add} type="button"><Plus className="mr-2 inline" size={15} />Add question</button></section>}
    <div className="divide-y rounded-xl border">{questions.map((question, index) => <article className="flex flex-wrap items-center gap-2 p-3" key={question.id}><details className="min-w-0 flex-1"><summary className="cursor-pointer font-medium">{question.question || "Untitled question"}</summary><p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">{question.answer}</p></details><button aria-label="Move question up" className="rounded p-2 hover:bg-muted disabled:opacity-40" disabled={index === 0} onClick={() => onChange((content) => { content.faq!.questions = moveArrayItem(content.faq!.questions, index, index - 1); })} type="button"><ArrowUp size={15} /></button><button aria-label="Move question down" className="rounded p-2 hover:bg-muted disabled:opacity-40" disabled={index === questions.length - 1} onClick={() => onChange((content) => { content.faq!.questions = moveArrayItem(content.faq!.questions, index, index + 1); })} type="button"><ArrowDown size={15} /></button><button className={secondary} onClick={() => edit(question)} type="button">Edit</button><button className="rounded p-2 text-destructive hover:bg-muted" aria-label={`Remove ${question.question || "question"}`} onClick={() => setConfirmId(question.id)} type="button"><Trash2 size={15} /></button></article>)}</div>
    {questions.length > 0 && !draft && <button className={secondary} onClick={add} type="button"><Plus className="mr-2 inline" size={15} />Add question</button>}
    {draft && <section className="space-y-4 rounded-xl border border-primary/40 p-4" aria-label={questions.some((entry) => entry.id === draft.id) ? "Edit question" : "Add question"}><h3 className="font-semibold">{questions.some((entry) => entry.id === draft.id) ? "Edit question" : "Add question"}</h3><label className="block text-sm font-medium">Question<input autoFocus className={field} maxLength={300} value={draft.question} onChange={(event) => { setDraft({ ...draft, question: event.target.value }); setErrors({}); }} />{errors.question && <span role="alert" className="mt-1 block text-sm text-destructive">{errors.question}</span>}</label><label className="block text-sm font-medium">Answer<textarea className={field} rows={5} maxLength={2000} value={draft.answer} onChange={(event) => { setDraft({ ...draft, answer: event.target.value }); setErrors({}); }} />{errors.answer && <span role="alert" className="mt-1 block text-sm text-destructive">{errors.answer}</span>}</label><div className="flex gap-2"><button className="min-h-10 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground" onClick={save} type="button">Save question</button><button className={secondary} onClick={() => { setDraft(undefined); setErrors({}); }} type="button">Cancel</button></div></section>}
    {confirmId && <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4" role="alertdialog" aria-label="Confirm question removal"><p className="font-medium">Remove this question?</p><p className="mt-1 text-sm text-muted-foreground">The question and answer will be removed from the website draft.</p><div className="mt-3 flex gap-2"><button className="rounded-lg bg-destructive px-3 py-2 text-sm text-destructive-foreground" onClick={remove} type="button">Remove question</button><button className={secondary} onClick={() => setConfirmId(undefined)} type="button">Cancel</button></div></div>}
  </div>;
}
