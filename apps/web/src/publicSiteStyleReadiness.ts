export const PUBLIC_SITE_STYLE_FALLBACK_MS = 2_000;

export interface StylesheetLoadTarget {
  addEventListener(type: "load" | "error", listener: () => void): void;
  removeEventListener(type: "load" | "error", listener: () => void): void;
}

interface PublicStyleReadinessOptions {
  stylesheets: readonly StylesheetLoadTarget[];
  isReady: () => boolean;
  reveal: () => void;
  schedule?: (callback: () => void, delayMs: number) => unknown;
  cancel?: (handle: unknown) => void;
}

/** Reveal a published site on its app stylesheets' load, error, or hard timeout. */
export function revealWhenPublicStylesReady(options: PublicStyleReadinessOptions): () => void {
  const schedule = options.schedule ?? ((callback, delayMs) => window.setTimeout(callback, delayMs));
  const cancel = options.cancel ?? ((handle) => window.clearTimeout(handle as number));
  let complete = false;
  let timeout: unknown;
  const cleanup = () => {
    for (const stylesheet of options.stylesheets) {
      stylesheet.removeEventListener("load", onLoad);
      stylesheet.removeEventListener("error", onError);
    }
    if (timeout !== undefined) cancel(timeout);
    timeout = undefined;
  };
  const finish = () => {
    if (complete) return;
    complete = true;
    cleanup();
    options.reveal();
  };
  const ready = () => {
    try { return options.isReady(); }
    catch { return false; }
  };
  const onLoad = () => { if (ready()) finish(); };
  const onError = () => finish();

  if (ready()) {
    finish();
    return cleanup;
  }

  timeout = schedule(finish, PUBLIC_SITE_STYLE_FALLBACK_MS);
  for (const stylesheet of options.stylesheets) {
    stylesheet.addEventListener("load", onLoad);
    stylesheet.addEventListener("error", onError);
  }
  return () => {
    if (complete) return;
    complete = true;
    cleanup();
  };
}
