import { useId, useState, type ReactNode } from "react";
import { AlertCircle, Eye, EyeOff, Info } from "lucide-react";

/** Google's standard multicolour "G" (sign-in branding guidelines). */
export function GoogleMark() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 48 48">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      <path fill="none" d="M0 0h48v48H0z" />
    </svg>
  );
}

/** "Continue with Google": a plain link to the server's sign-in route, styled to Google's guidelines. */
export function GoogleSignInButton({ href, onNavigate, busy }: { href: string; onNavigate?: () => void; busy?: boolean }) {
  return (
    <a aria-disabled={busy || undefined} className="au-google" href={href} onClick={(event) => { if (busy) { event.preventDefault(); return; } onNavigate?.(); }}>
      <GoogleMark />
      <span>{busy ? "Opening Google…" : "Continue with Google"}</span>
    </a>
  );
}

export function FormAlert({ children, tone = "error", id }: { children: ReactNode; tone?: "error" | "info"; id?: string }) {
  const Glyph = tone === "error" ? AlertCircle : Info;
  return (
    <div className={`au-alert${tone === "info" ? " au-alert-info" : ""}`} id={id} role={tone === "error" ? "alert" : "status"}>
      <Glyph aria-hidden="true" focusable="false" />
      <p>{children}</p>
    </div>
  );
}

type FieldProps = {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: ReactNode;
  labelAside?: ReactNode;
  autoComplete: string;
  maxLength: number;
  minLength?: number;
  inputRef?: (element: HTMLInputElement | null) => void;
};

function describedBy(id: string, error?: string, hint?: ReactNode) {
  return [error ? `${id}-error` : undefined, hint ? `${id}-hint` : undefined].filter(Boolean).join(" ") || undefined;
}

function FieldMessages({ id, error, hint }: { id: string; error?: string; hint?: ReactNode }) {
  return <>
    {hint && <p className="au-hint" id={`${id}-hint`}>{hint}</p>}
    {error && <p className="au-field-error" id={`${id}-error`}><AlertCircle aria-hidden="true" focusable="false" />{error}</p>}
  </>;
}

export function TextField({ type = "text", inputMode, readOnly, ...props }: FieldProps & { type?: "text" | "email"; inputMode?: "email" | "text"; readOnly?: boolean }) {
  const { id, label, value, onChange, error, hint, labelAside, autoComplete, maxLength, inputRef } = props;
  return (
    <div className="au-field">
      <div className="au-label-row"><label className="au-label" htmlFor={id}>{label}</label>{labelAside}</div>
      <input
        aria-describedby={describedBy(id, error, hint)}
        aria-invalid={error ? true : undefined}
        autoCapitalize={type === "email" ? "none" : undefined}
        autoComplete={autoComplete}
        className="au-input"
        id={id}
        inputMode={inputMode}
        maxLength={maxLength}
        name={id}
        onChange={(event) => onChange(event.target.value)}
        readOnly={readOnly}
        ref={inputRef}
        required
        spellCheck={false}
        type={type}
        value={value}
      />
      <FieldMessages error={error} hint={hint} id={id} />
    </div>
  );
}

/** A password input with a show/hide toggle that keeps focus and announces its state. */
export function PasswordField(props: FieldProps) {
  const { id, label, value, onChange, error, hint, labelAside, autoComplete, maxLength, minLength, inputRef } = props;
  const [visible, setVisible] = useState(false);
  const toggleId = useId();
  return (
    <div className="au-field">
      <div className="au-label-row"><label className="au-label" htmlFor={id}>{label}</label>{labelAside}</div>
      <div className="au-input-wrap">
        <input
          aria-describedby={describedBy(id, error, hint)}
          aria-invalid={error ? true : undefined}
          autoCapitalize="none"
          autoComplete={autoComplete}
          className="au-input"
          id={id}
          maxLength={maxLength}
          minLength={minLength}
          name={id}
          onChange={(event) => onChange(event.target.value)}
          ref={inputRef}
          required
          spellCheck={false}
          type={visible ? "text" : "password"}
          value={value}
        />
        <button
          aria-controls={id}
          aria-label={visible ? "Hide password" : "Show password"}
          aria-pressed={visible}
          className="au-reveal"
          id={toggleId}
          onClick={() => setVisible((shown) => !shown)}
          type="button"
        >
          {visible ? <EyeOff aria-hidden="true" focusable="false" /> : <Eye aria-hidden="true" focusable="false" />}
        </button>
      </div>
      <FieldMessages error={error} hint={hint} id={id} />
    </div>
  );
}

export function SubmitButton({ busy, busyLabel, children }: { busy: boolean; busyLabel: string; children: ReactNode }) {
  return (
    <button aria-disabled={busy || undefined} className="au-submit" disabled={busy} type="submit">
      {busy ? <><span aria-hidden="true" className="au-spinner" /><span>{busyLabel}</span></> : children}
    </button>
  );
}
