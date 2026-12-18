import { useEffect, useRef, useState } from "react";
import { Smile } from "lucide-react";

const emojis = ["😀", "😊", "😂", "😍", "🥰", "🙏", "👍", "👎", "❤️", "🎉", "✨", "🤔", "😢", "😅", "☕", "🍰", "✅", "🙌"];

export function SupportEmojiPicker({ onSelect, disabled = false }: { onSelect: (emoji: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", dismiss); document.removeEventListener("keydown", escape); };
  }, [open]);
  return <div className="relative" ref={root}>
    <button aria-expanded={open} aria-label="Choose emoji" className="inline-flex size-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50" disabled={disabled} onClick={() => setOpen((value) => !value)} type="button"><Smile aria-hidden="true" size={17}/></button>
    {open && <div aria-label="Emoji picker" className="absolute bottom-11 left-0 z-30 grid w-[min(280px,calc(100vw-3rem))] grid-cols-6 gap-1 rounded-xl border border-border bg-popover p-2 text-popover-foreground shadow-overlay" role="group">{emojis.map((emoji) => <button aria-label={emoji} className="flex size-9 items-center justify-center rounded-lg text-xl hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" key={emoji} onClick={() => { onSelect(emoji); setOpen(false); }} type="button">{emoji}</button>)}</div>}
  </div>;
}
