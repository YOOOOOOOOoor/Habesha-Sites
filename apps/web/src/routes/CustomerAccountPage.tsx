import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { ApiError, apiClient } from "@/lib/apiClient";
import { updateCustomerAccount } from "@/features/customer/customerApi";
import { useCustomerAuth } from "@/app/providers/CustomerAuthContext";
import { CustomerPortalButton, CustomerPortalCard, CustomerPortalCardHead, CustomerPortalPageHeader } from "@/components/CustomerPortalUI";
import { buttonClassName } from "@/components/ui/button";
import { CustomerSignOutDialog } from "@/components/CustomerSignOutDialog";
import { AccountWebsiteTypeCard } from "@/features/customer/AccountWebsiteTypeCard";

export function CustomerAccountPage() {
  const customerAuth = useCustomerAuth();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState(customerAuth.customer?.displayName ?? "");
  const [busy, setBusy] = useState(false);
  const [signOutOpen, setSignOutOpen] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [error, setError] = useState<string>();

  useEffect(() => { setDisplayName(customerAuth.customer?.displayName ?? ""); }, [customerAuth.customer?.displayName]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true); setError(undefined); setNotice(undefined);
    try {
      const customer = await updateCustomerAccount({ displayName: displayName.trim() });
      customerAuth.updateIdentity(customer);
      setNotice("Your account details have been saved.");
    } catch (cause) { setError(cause instanceof ApiError ? cause.message : "Your account details could not be saved. Try again."); }
    finally { setBusy(false); }
  };

  const logout = async () => {
    setBusy(true); setError(undefined);
    try {
      await apiClient.post("/customer/logout");
      customerAuth.clearSession();
      navigate("/customer/login", { replace: true });
      return true;
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Sign out could not be completed. Please try again.");
      return false;
    } finally { setBusy(false); }
  };

  return <div className="mx-auto max-w-5xl space-y-6">
    <CustomerPortalPageHeader title="Account settings" description="Manage your profile information and account security."/>
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
    <div className="min-w-0 space-y-4">
    <CustomerPortalCard aria-labelledby="personal-information-heading" padding="none">
      <CustomerPortalCardHead title="Personal information" titleId="personal-information-heading" description="Your display name is shown in your customer account."/>
      <form className="grid gap-4 p-4 sm:grid-cols-2 sm:p-5" onSubmit={(event) => void save(event)}>
        <label className="grid content-start gap-1.5 text-[13px] font-medium text-foreground" htmlFor="account-display-name">Display name<input autoComplete="name" className="min-h-10 rounded-control border border-border-strong bg-card px-3 text-sm font-normal text-foreground shadow-raised outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 pointer-coarse:min-h-11" id="account-display-name" maxLength={120} minLength={1} onChange={(event) => setDisplayName(event.target.value)} required value={displayName}/></label>
        <label className="grid content-start gap-1.5 text-[13px] font-medium text-foreground" htmlFor="account-email">Email address<input aria-describedby="email-help" className="min-h-10 rounded-control border border-border-strong bg-surface-secondary px-3 text-sm font-normal text-foreground outline-none transition-colors focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 pointer-coarse:min-h-11" id="account-email" readOnly value={customerAuth.customer?.email ?? ""}/><span className="text-xs font-normal text-muted-foreground" id="email-help">Email changes require verification and are not available yet.</span></label>
        {notice && <p className="text-sm text-success sm:col-span-2" role="status">{notice}</p>}
        {error && <p className="rounded-control border border-danger/30 bg-danger-soft p-3 text-sm text-danger sm:col-span-2" role="alert">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4 sm:col-span-2"><CustomerPortalButton disabled={busy || displayName.trim() === customerAuth.customer?.displayName} type="submit">{busy ? "Saving…" : "Save changes"}</CustomerPortalButton><CustomerPortalButton disabled={busy || displayName === (customerAuth.customer?.displayName ?? "")} onClick={() => { setDisplayName(customerAuth.customer?.displayName ?? ""); setError(undefined); setNotice(undefined); }} type="button" variant="outline">Cancel</CustomerPortalButton></div>
      </form>
    </CustomerPortalCard>
    <CustomerPortalCard aria-labelledby="security-heading">
      <div className="flex flex-wrap items-center justify-between gap-3"><div className="min-w-0"><h2 className="text-[15px] font-semibold text-foreground" id="security-heading">Security</h2><p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">Use password recovery to securely choose a new password.</p></div><Link className={buttonClassName({ variant: "secondary" })} to="/customer/forgot-password">Reset your password</Link></div>
    </CustomerPortalCard>
    <AccountWebsiteTypeCard/>
    </div>
    <CustomerPortalCard aria-labelledby="account-actions-heading">
      <h2 className="text-[15px] font-semibold text-foreground" id="account-actions-heading">Account actions</h2><p className="mt-0.5 text-[13px] leading-5 text-muted-foreground">Sign out of your Ethio Sites account on this device.</p><CustomerPortalButton className="mt-4 w-full" disabled={busy} onClick={() => { setError(undefined); setSignOutOpen(true); }} type="button" variant="outline">Sign out</CustomerPortalButton>
    </CustomerPortalCard>
    </div>
    {signOutOpen && <CustomerSignOutDialog busy={busy} error={error} onCancel={() => { if (!busy) setSignOutOpen(false); }} onConfirm={async () => { if (await logout()) setSignOutOpen(false); }}/>}
  </div>;
}
