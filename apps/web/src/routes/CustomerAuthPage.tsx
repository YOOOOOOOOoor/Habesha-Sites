import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { ArrowLeft, ArrowRight, Coffee } from "lucide-react";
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
      navigate(destination, { replace: true, ...(templateSelection ? { state: { templateSelection } } : {}) });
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
  }, [customerAuth.refresh, invitationToken, primaryOwnerInvitationToken, templateSelection?.category, templateSelection?.catalogTemplateId]);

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
        <Link aria-label="Habesha Sites home" className="inline-flex items-center gap-3" to="/">
          <span className="flex size-10 items-center justify-center rounded-xl bg-[#e7efe8] text-[#176b4e]"><Coffee aria-hidden="true" size={20} /></span>
          <span className="font-semibold tracking-[-0.03em]">Habesha Sites</span>
        </Link>
        <Link className="inline-flex items-center gap-2 text-sm font-medium text-[#617066] transition hover:text-[#176b4e]" to="/">
          <ArrowLeft aria-hidden="true" size={15} /> Back to home
        </Link>
      </header>

      <main className="mx-auto flex min-h-[calc(100vh-76px)] max-w-7xl items-center justify-center px-5 pb-14 pt-5 sm:px-8 lg:px-12 lg:pb-20">
        <section aria-labelledby="customer-auth-heading" className="mx-auto w-full max-w-[500px] lg:ml-auto">
          {customer ? (
            <div className="rounded-[28px] border border-[#e7e6dc] bg-white p-7 shadow-[0_25px_70px_-44px_rgba(34,57,39,.38)] sm:p-10">
              <p className="text-sm font-semibold text-[#28724f]">Customer account</p>
              <h1 className="mt-3 text-3xl font-semibold tracking-[-0.04em]" id="customer-auth-heading">You are signed in</h1>
              <p className="mt-4 text-sm text-[#67736a]">{customer.displayName} <span aria-hidden="true">·</span> {customer.email}</p>
              <p className="mt-5 rounded-xl bg-[#f6f6ef] p-4 text-sm leading-6 text-[#637067]">Taking you to your saved setup…</p>
              {error && <p className="mt-4 text-sm text-red-700" role="alert">{error}</p>}
              <button className="mt-6 w-full rounded-full border border-[#d9e0d8] px-5 py-3 text-sm font-semibold text-[#355443] transition hover:bg-[#f3f6f1]" onClick={() => void logout()} type="button">Sign out</button>
            </div>
          ) : (
            <div className="rounded-[28px] border border-[#e7e6dc] bg-white p-7 shadow-[0_25px_70px_-44px_rgba(34,57,39,.38)] sm:p-10">
              <p className="text-sm font-semibold text-[#28724f]">Customer account</p>
              <h1 className="mt-3 text-3xl font-semibold tracking-[-0.04em]" id="customer-auth-heading">{registering ? "Create your account" : "Sign in"}</h1>
              <p className="mt-2 text-sm leading-6 text-[#6b756d]">{registering ? "Start with your account, then tell us about your business." : "Use the email and password for your customer account."}</p>

              <form className="mt-7 space-y-5" noValidate onSubmit={(event) => void submit(event)}>
                {registering && (
                  <label className="block space-y-2 text-sm font-semibold text-[#34463a]" htmlFor="customer-name">
                    Your name
                    <input autoComplete="name" className="w-full rounded-xl border border-[#dfe4dc] bg-[#fffefa] px-4 py-3 font-normal text-[#27372c] outline-none transition placeholder:text-[#a1aaa1] focus:border-[#57916d] focus:ring-4 focus:ring-[#176b4e]/10" id="customer-name" maxLength={120} onChange={(event) => setDisplayName(event.target.value)} required value={displayName} />
                  </label>
                )}
                <label className="block space-y-2 text-sm font-semibold text-[#34463a]" htmlFor="customer-email">
                  {primaryOwnerInvitationEmail ? "Invited customer email" : "Email address"}
                  <input autoComplete="email" className="w-full rounded-xl border border-[#dfe4dc] bg-[#fffefa] px-4 py-3 font-normal text-[#27372c] outline-none transition placeholder:text-[#a1aaa1] focus:border-[#57916d] focus:ring-4 focus:ring-[#176b4e]/10" id="customer-email" maxLength={254} onChange={(event) => setEmail(event.target.value)} readOnly={Boolean(primaryOwnerInvitationEmail)} required inputMode="email" type="email" value={email} />
                </label>
                <label className="block space-y-2 text-sm font-semibold text-[#34463a]" htmlFor="customer-password">
                  Password
                  <input autoComplete={registering ? "new-password" : "current-password"} className="w-full rounded-xl border border-[#dfe4dc] bg-[#fffefa] px-4 py-3 font-normal text-[#27372c] outline-none transition placeholder:text-[#a1aaa1] focus:border-[#57916d] focus:ring-4 focus:ring-[#176b4e]/10" id="customer-password" maxLength={128} onChange={(event) => setPassword(event.target.value)} required type="password" value={password} />
                </label>
                {!registering && <div className="-mt-3 text-right"><Link className="text-xs font-semibold text-[#176b4e] hover:underline" to="/customer/forgot-password">Forgot password?</Link></div>}
                {registering && <p className="-mt-2 text-xs leading-5 text-[#7a847b]">Use 12–128 characters. You’ll continue to website setup after registration.</p>}
                {error && <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800" role="alert">{error}</p>}
                <button className="inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-full bg-[#176b4e] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#10573e] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#176b4e] disabled:cursor-wait disabled:opacity-60" disabled={busy} type="submit">
                  {busy ? "Please wait…" : registering ? "Create account" : "Sign in"}
                  {!busy && <ArrowRight aria-hidden="true" size={16} />}
                </button>
              </form>

              <p className="mt-6 text-center text-sm text-[#6b756d]">
                {registering ? "Already have an account? " : "New to Habesha Sites? "}
                <Link className="font-semibold text-[#176b4e] underline-offset-4 hover:underline" state={location.state} to={registering ? "/customer/login" : "/customer/register"}>{registering ? "Sign in" : "Create an account"}</Link>
              </p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
