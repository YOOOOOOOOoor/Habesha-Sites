import { useRef, type HTMLAttributes, type KeyboardEvent } from "react";

export interface PublicPaletteOption {
  id: string;
  label: string;
  colors: readonly string[];
}

export interface PublicPaletteSelectorProps extends Omit<HTMLAttributes<HTMLDivElement>, "onChange"> {
  options: readonly PublicPaletteOption[];
  value: string;
  onValueChange: (paletteId: string) => void;
  label?: string;
}

export function PublicPaletteSelector({
  options,
  value,
  onValueChange,
  label = "Color palette",
  className = "",
  ...props
}: PublicPaletteSelectorProps) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex: number | undefined;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (currentIndex + 1) % options.length;
    if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (currentIndex - 1 + options.length) % options.length;
    if (event.key === "Home") nextIndex = 0;
    if (event.key === "End") nextIndex = options.length - 1;
    if (nextIndex === undefined || !options[nextIndex]) return;
    event.preventDefault();
    onValueChange(options[nextIndex]!.id);
    buttonRefs.current[nextIndex]?.focus();
  };

  return (
    <div className={`grid min-w-0 gap-2 ${className}`} {...props}>
      <span className="text-xs font-semibold text-[var(--public-muted-text)]">{label}</span>
      <div aria-label={label} className="flex flex-wrap gap-2" role="radiogroup">
        {options.map((option, index) => {
          const selected = option.id === value;
          return (
            <button
              aria-checked={selected}
              aria-label={option.label}
              className={`grid size-9 place-items-center rounded-full border-2 p-0.5 transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--public-focus-ring)] ${selected ? "border-[var(--public-primary)]" : "border-[var(--public-border)] hover:border-[var(--public-primary)]"}`}
              key={option.id}
              onClick={() => onValueChange(option.id)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              ref={(element) => { buttonRefs.current[index] = element; }}
              role="radio"
              tabIndex={selected || (!options.some((entry) => entry.id === value) && index === 0) ? 0 : -1}
              title={option.label}
              type="button"
            >
              <span aria-hidden="true" className="relative flex size-full overflow-hidden rounded-full">
                {option.colors.length
                  ? option.colors.map((color, colorIndex) => <span className="min-w-0 flex-1" key={`${color}-${colorIndex}`} style={{ backgroundColor: color }} />)
                  : <span className="size-full bg-[var(--public-secondary-surface)]" />}
                {selected && <span className="absolute inset-0 m-auto size-2.5 rounded-full border border-white bg-[var(--public-primary)] shadow-sm" />}
              </span>
            </button>
          );
        })}
      </div>
      {options.find((option) => option.id === value) && <span aria-live="polite" className="sr-only">Selected palette: {options.find((option) => option.id === value)!.label}</span>}
    </div>
  );
}
