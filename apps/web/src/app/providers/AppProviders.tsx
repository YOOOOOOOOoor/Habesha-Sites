import type { PropsWithChildren } from "react";
import { Toaster } from "sonner";
import { AuthProvider } from "./AuthProvider";
import { CustomerAuthProvider } from "./CustomerAuthProvider";
import { ThemeProvider } from "./ThemeProvider";

export function AppProviders({ children }: PropsWithChildren) {
  return (
    <ThemeProvider><AuthProvider>
      <CustomerAuthProvider>
        {children}
        <Toaster position="top-right" richColors />
      </CustomerAuthProvider>
    </AuthProvider></ThemeProvider>
  );
}
