export function MotionPreferenceField({ checked, onChange }: { checked: boolean; onChange(value: boolean): void }) {
  return <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-card p-4">
    <input checked={checked} className="mt-1 size-4 shrink-0 accent-primary" onChange={(event) => onChange(event.target.checked)} type="checkbox" />
    <span className="grid gap-1">
      <span className="text-sm font-medium">Turn off animations</span>
      <span className="text-xs leading-5 text-muted-foreground">Disable scroll animations, entrance effects, and other motion effects on your website.</span>
    </span>
  </label>;
}
