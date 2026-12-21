/**
 * The words of app-wide feedback: toasts for saves, uploads and failures. Kept in one place so they can be
 * translated (Amharic) without touching the screens that show them.
 */
export const feedback = {
  toaster: {
    label: "Notifications",
    close: "Dismiss",
  },
  actions: {
    retry: "Try again",
    signIn: "Sign in",
  },
  errors: {
    network: "We couldn’t reach the server. Check your connection and try again.",
    server: "Something went wrong on our side. Try again in a moment.",
    session: "Your session has ended. Sign in again to continue.",
    permission: "You don’t have permission to do that.",
    tooLarge: "That file is too large. Choose a smaller one.",
    rateLimited: "Too many attempts. Wait a moment and try again.",
    notFound: "That item no longer exists. Refresh the page and try again.",
    generic: "That didn’t work. Try again.",
  },
  form: {
    /** A form with one or more mistakes: the fields themselves say what to fix. */
    fixFields: (count: number) => (count === 1 ? "One field needs your attention." : `${count} fields need your attention.`),
  },
} as const;
