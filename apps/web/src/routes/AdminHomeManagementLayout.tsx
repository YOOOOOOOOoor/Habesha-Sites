import { Outlet } from "react-router";

export function AdminHomeManagementLayout() {
  return <div aria-label="Home Page workspace" className="space-y-6" role="region">
    <header><p className="text-sm font-semibold text-primary">Management workspace</p><h1 className="mt-1 text-3xl font-semibold tracking-tight">Home Page</h1><p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Manage homepage content and platform settings. Plan configuration is managed under Subscriptions.</p></header>
    <Outlet />
  </div>;
}
