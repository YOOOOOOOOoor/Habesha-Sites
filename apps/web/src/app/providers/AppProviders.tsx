import type { PropsWithChildren } from "react";
import { AppToaster } from "@/lib/notify";
import { AuthProvider } from "./AuthProvider";
import { CustomerAuthProvider } from "./CustomerAuthProvider";
import { ThemeProvider } from "./ThemeProvider";

export function AppProviders({ children }: PropsWithChildren) {
  return (
    <ThemeProvider><AuthProvider>
      <CustomerAuthProvider>
        {children}
        <AppToaster />
      </CustomerAuthProvider>
    </AuthProvider></ThemeProvider>
  );
}
