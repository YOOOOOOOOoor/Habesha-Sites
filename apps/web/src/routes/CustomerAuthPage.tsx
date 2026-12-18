import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { ArrowLeft, ArrowRight } from "lucide-react";
import {
  AdminCredentialInputSchema,
  CustomerRegistrationInputSchema,
  CustomerSessionResponseDataSchema,
} from "@habesha/contracts";
import { ApiError, apiClient } from "@/lib/apiClient";
import { fetchCustomerOnboarding } from "@/features/customer/customerApi";
import { customerDestination } from "@/features/customer/customerApiResponse";
import { useCustomerAuth } from "@/app/providers/CustomerAuthProvider";
import { parsePublicTemplateSelection } from "@/templates/templatePreviewCatalog";
import { AccountCategoryKeySchema } from "@habesha/contracts";
import { PortalBrandMark } from "@/components/PortalHeaderFrame";
import { buttonClassName } from "@/components/ui/button";

export function CustomerAuthPage({ mode }: { mode: "login" | "register" }) {
  const navigate = useNavigate();
  const location = useLocation();
  const customerAuth = useCustomerAuth();
  const invitationToken = typeof location.state === "object" && location.state !== null && "invitationToken" in location.state
    && typeof location.state.invitationToken === "string" && /^[A-Za-z0-9_-]{43}$/u.test(location.state.invitationToken)
    ? location.state.invitationToken : undefined;
  const primaryOwnerInvitationToken = typeof location.state === "object" && location.state !== null && "primaryOwnerInvitationToken" in location.state
    && typeof location.state.primaryOwnerInvitationToken === "string" && /^[A-Za-z0-9_-]{43}$/u.test(location.state.primaryOwnerInvitationToken)
    ? location.state.primaryOwnerInvitationToken : undefined;
  const primaryOwnerInvitationEmail = typeof location.state === "object" && location.state !== null && "primaryOwnerInvitationEmail" in location.state
    && typeof location.state.primaryOwnerInvitationEmail === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(location.state.primaryOwnerInvitationEmail)
    ? location.state.primaryOwnerInvitationEmail : undefined;
  const registering = mode === "register";
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState(primaryOwnerInvitationEmail ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const customer = customerAuth.customer;
  const templateSelection = parsePublicTemplateSelection(location.state);
  // The website type chosen in homepage pricing; website setup still asks the customer to confirm it.
  const websiteType = AccountCategoryKeySchema.safeParse((location.state as { websiteType?: unknown } | null)?.websiteType).data;

  const continueToAccount = async () => {
    if (primaryOwnerInvitationToken) {
      navigate("/customer/owner-invitations", { replace: true, state: { primaryOwnerInvitationToken, primaryOwnerInvitationEmail } });
      return;
    }
    if (invitationToken) {
      navigate("/customer/invitations", { replace: true, state: { invitationToken } });
      return;
    }
    try {
      const onboarding = await fetchCustomerOnboarding();
      const destination = templateSelection
        ? onboarding.complete || onboarding.hasWebsite ? "/customer/onboarding?create=1" : "/customer/onboarding"
        : customerDestination(onboarding);
      navigate(destination, { replace: true, ...(templateSelection ? { state: { templateSelection } } : websiteType ? { state: { websiteType } } : {}) });
    } catch (cause) {
      setError(cause instanceof ApiError
        ? `Your website setup could not be loaded: ${cause.message}`
        : "You are signed in, but your website setup response was invalid. Refresh to try again.");
    }
  };

  useEffect(() => {
    let active = true;
    void customerAuth.refresh().then((status) => {
      if (active && status === "authenticated") void continueToAccount();
    });
    return () => { active = false; };
  }, [customerAuth.refresh, invitationToken, primaryOwnerInvitationToken, templateSelection?.category, templateSelection?.catalogTemplateId, websiteType]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(undefined);
    const parsed = registering
      ? CustomerRegistrationInputSchema.safeParse({ displayName, email, password })
      : AdminCredentialInputSchema.safeParse({ email, password });
    if (!parsed.success) {
      setError(registering
        ? "Enter your name, a valid email, and a password of at least 12 characters."
        : "Enter a valid email address and password.");
      return;
    }

    setBusy(true);
    try {
      const response = await apiClient.post(registering ? "/customer/register" : "/customer/login", parsed.data);
      const session = CustomerSessionResponseDataSchema.parse(response.data?.data);
      customerAuth.acceptSession(session);
      void continueToAccount();
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "EMAIL_ALREADY_REGISTERED") setError("An account with this email already exists. Sign in instead.");
      else if (cause instanceof ApiError && cause.code === "LOGIN_RATE_LIMITED") setError("Too many attempts. Try again in a few minutes.");
      else if (cause instanceof ApiError && cause.status === 401) setError("Email or password is incorrect.");
      else if (cause instanceof ApiError && cause.status === 400) setError("Check the information and password requirements, then try again.");
      else setError("Your request could not be completed. Please try again.");
    } finally {
      setBusy(false);
      setPassword("");
    }
  };

  const logout = async () => {
    try {
      await apiClient.post("/customer/logout");
      customerAuth.clearSession();
    } catch {
      setError("Sign out could not be completed. Please try again.");
    }
  };

  return (
    <div className="platform-auth min-h-screen bg-background text-foreground">
      <header className="mx-auto flex h-[76px] max-w-7xl items-center justify-between px-5 sm:px-8 lg:px-12">
        <Link aria-label="Ethio Sites home" className="inline-flex items-center gap-3" to="/">
          <PortalBrandMark />
          <span className="text-[15px] font-semibold tracking-[-0.01em]">Ethio Sites</span>
        </Link>
        <Link className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground" to="/">
          <ArrowLeft aria-hidden="true" size={15} /> Back to home
        </Link>
      </header>

      <main className="mx-auto flex min-h-[calc(100vh-76px)] max-w-7xl items-center justify-center px-5 pb-14 pt-5 sm:px-8 lg:px-12 lg:pb-20">
        <section aria-labelledby="customer-auth-heading" className="mx-auto w-full max-w-[500px] lg:ml-auto">
          {customer ? (
            <div className="rounded-card border border-border bg-card p-6 shadow-raised sm:p-8">
              <p className="text-[13px] font-medium text-brass-strong">Customer account</p>
              <h1 className="mt-1.5 text-2xl font-semibold tracking-[-0.02em]" id="customer-auth-heading">You are signed in</h1>
              <p className="mt-4 text-sm text-muted-foreground">{customer.displayName} <span aria-hidden="true">·</span> {customer.email}</p>
              <p className="mt-5 rounded-control border border-border bg-surface-secondary p-3 text-sm leading-6 text-muted-foreground">Taking you to your saved setup…</p>
              {error && <p className="mt-4 text-sm text-danger" role="alert">{error}</p>}
              <button className={buttonClassName({ variant: "secondary", size: "lg", className: "mt-6 w-full" })} onClick={() => void logout()} type="button">Sign out</button>
            </div>
          ) : (
            <div className="rounded-card border border-border bg-card p-6 shadow-raised sm:p-8">
              <p className="text-[13px] font-medium text-brass-strong">Customer account</p>
              <h1 className="mt-1.5 text-2xl font-semibold tracking-[-0.02em]" id="customer-auth-heading">{registering ? "Create your account" : "Sign in"}</h1>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{registering ? "Start with your account, then tell us about your business." : "Use the email and password for your customer account."}</p>

              <form className="mt-6 space-y-4" noValidate onSubmit={(event) => void submit(event)}>
                {registering && (
                  <label className="block text-[13px] font-medium text-foreground" htmlFor="customer-name">
                    Your name
                    <input autoComplete="name" className="mt-1.5 block min-h-11 w-full rounded-control border border-border-strong bg-card px-3 text-sm font-normal text-foreground shadow-raised outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25" id="customer-name" maxLength={120} onChange={(event) => setDisplayName(event.target.value)} required value={displayName} />
                  </label>
                )}
                <label className="block text-[13px] font-medium text-foreground" htmlFor="customer-email">
                  {primaryOwnerInvitationEmail ? "Invited customer email" : "Email address"}
                  <input autoComplete="email" className="mt-1.5 block min-h-11 w-full rounded-control border border-border-strong bg-card px-3 text-sm font-normal text-foreground shadow-raised outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25" id="customer-email" maxLength={254} onChange={(event) => setEmail(event.target.value)} readOnly={Boolean(primaryOwnerInvitationEmail)} required inputMode="email" type="email" value={email} />
                </label>
                <label className="block text-[13px] font-medium text-foreground" htmlFor="customer-password">
                  Password
                  <input autoComplete={registering ? "new-password" : "current-password"} className="mt-1.5 block min-h-11 w-full rounded-control border border-border-strong bg-card px-3 text-sm font-normal text-foreground shadow-raised outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25" id="customer-password" maxLength={128} onChange={(event) => setPassword(event.target.value)} required type="password" value={password} />
                </label>
                {!registering && <div className="-mt-2 text-right"><Link className="text-xs font-semibold text-primary hover:underline" to="/customer/forgot-password">Forgot password?</Link></div>}
                {registering && <p className="-mt-2 text-xs leading-5 text-muted-foreground">Use 12–128 characters. You’ll continue to website setup after registration.</p>}
                {error && <p className="rounded-control border border-danger/30 bg-danger-soft px-3 py-2.5 text-sm text-danger" role="alert">{error}</p>}
                <button className={buttonClassName({ size: "lg", className: "w-full disabled:cursor-wait" })} disabled={busy} type="submit">
                  {busy ? "Please wait…" : registering ? "Create account" : "Sign in"}
                  {!busy && <ArrowRight aria-hidden="true" size={16} />}
                </button>
              </form>

              <p className="mt-6 text-center text-sm text-muted-foreground">
                {registering ? "Already have an account? " : "New to Ethio Sites? "}
                <Link className="font-semibold text-primary underline-offset-4 hover:underline" state={location.state} to={registering ? "/customer/login" : "/customer/register"}>{registering ? "Sign in" : "Create an account"}</Link>
              </p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
