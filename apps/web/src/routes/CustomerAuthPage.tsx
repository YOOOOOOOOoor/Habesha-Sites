import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { ArrowLeft, ArrowRight, Check, Coffee } from "lucide-react";
import {
  AccountCategoryKeySchema,
  AdminCredentialInputSchema,
  CustomerRegistrationInputSchema,
  CustomerSessionResponseDataSchema,
} from "@habesha/contracts";
import { ApiError, apiClient } from "@/lib/apiClient";
import { notify, reportFormErrors } from "@/lib/notify";
import { fetchCustomerOnboarding } from "@/features/customer/customerApi";
import { customerDestination } from "@/features/customer/customerApiResponse";
import { useCustomerAuth } from "@/app/providers/CustomerAuthProvider";
import { parsePublicTemplateSelection } from "@/templates/templatePreviewCatalog";
import { templateScreenshot } from "@/features/marketing/home/homeAssets";
import {
  clearSignInReturnState,
  fetchSignInProviders,
  googleSignInErrorMessage,
  googleSignInStartUrl,
  readSignInReturnState,
  storeSignInReturnState,
  type SignInProviders,
} from "@/features/auth/signInProviders";
import { FormAlert, GoogleSignInButton, PasswordField, SubmitButton, TextField } from "@/features/auth/authUi";
import "@/styles/authPages.css";

type Field = "name" | "email" | "password";
type FieldErrors = Partial<Record<Field, string>>;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/u;

function stateString(state: unknown, key: string, pattern: RegExp): string | undefined {
  const value = typeof state === "object" && state !== null && key in state ? (state as Record<string, unknown>)[key] : undefined;
  return typeof value === "string" && pattern.test(value) ? value : undefined;
}

export function validateCustomerAuthFields(mode: "login" | "register", values: { displayName: string; email: string; password: string }): FieldErrors {
  const errors: FieldErrors = {};
  if (mode === "register" && !values.displayName.trim()) errors.name = "Enter your name.";
  if (!values.email.trim()) errors.email = "Enter your email address.";
  else if (!EMAIL_PATTERN.test(values.email.trim())) errors.email = "Enter a valid email address, like name@example.com.";
  if (!values.password) errors.password = mode === "register" ? "Create a password of at least 12 characters." : "Enter your password.";
  else if (mode === "register" && values.password.length < 12) errors.password = "Use at least 12 characters.";
  else if (values.password.length > 128) errors.password = "Use 128 characters or fewer.";
  return errors;
}

/** Customer sign-in (/login) and registration (/register). */
export function CustomerAuthPage({ mode, initialProviders }: { mode: "login" | "register"; initialProviders?: SignInProviders }) {
  const navigate = useNavigate();
  const location = useLocation();
  const customerAuth = useCustomerAuth();
  // After Google sign-in the browser returns without navigation state; the state saved before leaving is used.
  const [storedState] = useState(() => location.state === null || location.state === undefined ? readSignInReturnState() : undefined);
  const navigationState: unknown = location.state ?? storedState ?? null;
  const invitationToken = stateString(navigationState, "invitationToken", TOKEN_PATTERN);
  const primaryOwnerInvitationToken = stateString(navigationState, "primaryOwnerInvitationToken", TOKEN_PATTERN);
  const primaryOwnerInvitationEmail = stateString(navigationState, "primaryOwnerInvitationEmail", EMAIL_PATTERN);
  const registering = mode === "register";
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState(primaryOwnerInvitationEmail ?? "");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [providers, setProviders] = useState<SignInProviders | undefined>(initialProviders);
  const fields = useRef<Partial<Record<Field, HTMLInputElement | null>>>({});
  const googleError = googleSignInErrorMessage(location.search);
  const customer = customerAuth.customer;
  const templateSelection = parsePublicTemplateSelection(navigationState);
  // The website type chosen in homepage pricing; website setup still asks the customer to confirm it.
  const websiteType = AccountCategoryKeySchema.safeParse((navigationState as { websiteType?: unknown } | null)?.websiteType).data;

  useEffect(() => {
    if (initialProviders) return;
    const controller = new AbortController();
    void fetchSignInProviders(controller.signal).then((result) => { if (!controller.signal.aborted) setProviders(result); });
    return () => controller.abort();
  }, [initialProviders]);

  const continueToAccount = async () => {
    clearSignInReturnState();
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
    const errors = validateCustomerAuthFields(mode, { displayName, email, password });
    setFieldErrors(errors);
    if (reportFormErrors((["name", "email", "password"] as const).map((field) => ({ element: fields.current[field], invalid: Boolean(errors[field]) })))) return;
    const parsed = registering
      ? CustomerRegistrationInputSchema.safeParse({ displayName, email, password })
      : AdminCredentialInputSchema.safeParse({ email, password });
    if (!parsed.success) {
      notify.error(registering ? "Check your name, email and password, then try again." : "Enter a valid email address and password.");
      return;
    }

    setBusy(true);
    try {
      const response = await apiClient.post(registering ? "/customer/register" : "/customer/login", parsed.data);
      const session = CustomerSessionResponseDataSchema.parse(response.data?.data);
      customerAuth.acceptSession(session);
      void continueToAccount();
    } catch (cause) {
      // A rejected sign-in: a red toast, and the field it concerns turns red with the same short message.
      const rejectField = (field: Field, message: string) => {
        notify.error(message);
        setFieldErrors((current) => ({ ...current, [field]: message }));
        fields.current[field]?.focus();
      };
      if (cause instanceof ApiError && cause.code === "EMAIL_ALREADY_REGISTERED") rejectField("email", "An account with this email already exists. Sign in instead.");
      else if (cause instanceof ApiError && cause.code === "LOGIN_RATE_LIMITED") notify.error("Too many attempts. Try again in a few minutes.");
      else if (cause instanceof ApiError && cause.status === 401) rejectField("password", "Email or password is incorrect.");
      else if (cause instanceof ApiError && cause.status === 400) notify.error("Check the information and password requirements, then try again.");
      else notify.failure(cause, "Your request could not be completed. Please try again.");
    } finally {
      setBusy(false);
      setPassword("");
    }
  };

  const logout = async () => {
    try {
      await apiClient.post("/customer/logout");
      customerAuth.clearSession();
    } catch (cause) {
      notify.failure(cause, "Sign out could not be completed. Please try again.", { retry: () => void logout() });
    }
  };

  const update = (field: Field, setter: (value: string) => void) => (value: string) => {
    setter(value);
    if (fieldErrors[field]) setFieldErrors(({ [field]: _cleared, ...rest }) => rest);
  };

  return (
    <div className="au-page">
      <title>{registering ? "Create your account — Ethio Sites" : "Sign in — Ethio Sites"}</title>
      <div className="au-main">
        <header className="au-top">
          <Link aria-label="Ethio Sites home" className="au-logo" to="/">
            <span className="au-logo-mark"><Coffee aria-hidden="true" focusable="false" size={18} strokeWidth={1.8} /></span>Ethio Sites
          </Link>
          <Link className="au-back" to="/"><ArrowLeft aria-hidden="true" size={15} /> Back to home</Link>
        </header>

        <div className="au-body">
          <section aria-labelledby="customer-auth-heading" className="au-panel">
            {customer ? (
              <div className="au-signed-in">
                <p className="au-kicker">Customer account</p>
                <h1 className="au-title" id="customer-auth-heading">You’re <span className="au-serif">signed in.</span></h1>
                <div className="au-identity"><strong>{customer.displayName}</strong>{customer.email}</div>
                <FormAlert tone="info">Taking you to your saved setup…</FormAlert>
                {error && <FormAlert>{error}</FormAlert>}
                <button className="au-submit au-submit-secondary" onClick={() => void logout()} type="button">Sign out</button>
              </div>
            ) : (
              <>
                <p className="au-kicker">{registering ? "Start for free" : "Customer account"}</p>
                <h1 className="au-title" id="customer-auth-heading">
                  {registering ? <>Create your <span className="au-serif">account.</span></> : <>Welcome <span className="au-serif">back.</span></>}
                </h1>
                <p className="au-lead">{registering
                  ? "Set up your account, then tell us about your business. Your first draft is ready in minutes."
                  : "Sign in to edit, preview and publish your website."}</p>

                <div className="au-card">
                  {googleError && <FormAlert>{googleError}</FormAlert>}
                  {providers?.google && <>
                    <GoogleSignInButton
                      busy={googleBusy}
                      href={googleSignInStartUrl(mode)}
                      onNavigate={() => { storeSignInReturnState(navigationState); setGoogleBusy(true); }}
                    />
                    <div aria-hidden="true" className="au-divider">or</div>
                  </>}

                  <form aria-busy={busy} className="au-form" noValidate onSubmit={(event) => void submit(event)}>
                    {registering && (
                      <TextField autoComplete="name" error={fieldErrors.name} id="customer-name" inputRef={(element) => { fields.current.name = element; }} label="Your name" maxLength={120} onChange={update("name", setDisplayName)} value={displayName} />
                    )}
                    <TextField
                      autoComplete="email"
                      error={fieldErrors.email}
                      hint={primaryOwnerInvitationEmail ? "This is the email address your invitation was sent to." : undefined}
                      id="customer-email"
                      inputMode="email"
                      inputRef={(element) => { fields.current.email = element; }}
                      label={primaryOwnerInvitationEmail ? "Invited email address" : "Email address"}
                      maxLength={254}
                      onChange={update("email", setEmail)}
                      readOnly={Boolean(primaryOwnerInvitationEmail)}
                      type="email"
                      value={email}
                    />
                    <PasswordField
                      autoComplete={registering ? "new-password" : "current-password"}
                      error={fieldErrors.password}
                      hint={registering ? "Use 12 to 128 characters." : undefined}
                      id="customer-password"
                      inputRef={(element) => { fields.current.password = element; }}
                      label="Password"
                      labelAside={registering ? undefined : <Link className="au-link" to="/customer/forgot-password">Forgot password?</Link>}
                      maxLength={128}
                      onChange={update("password", setPassword)}
                      value={password}
                    />
                    <SubmitButton busy={busy} busyLabel={registering ? "Creating your account…" : "Signing in…"}>
                      {registering ? "Create account" : "Sign in"}<ArrowRight aria-hidden="true" focusable="false" />
                    </SubmitButton>
                  </form>
                </div>

                <p className="au-switch">
                  {registering ? "Already have an account? " : "New to Ethio Sites? "}
                  <Link state={navigationState} to={registering ? "/login" : "/register"}>{registering ? "Sign in" : "Create an account"}</Link>
                </p>
              </>
            )}
          </section>
        </div>
      </div>
      <AuthShowcase />
    </div>
  );
}

/** The brand side: the homepage's message and two real template screenshots. */
function AuthShowcase() {
  const desktop = templateScreenshot("cafe-heritage", "desktop");
  const phone = templateScreenshot("restaurant-heritage", "mobile");
  return (
    <aside aria-label="About Ethio Sites" className="au-aside">
      <div>
        <p className="au-kicker">Websites for Ethiopian businesses</p>
        <p className="au-aside-title">Your business, <span className="au-serif">beautifully</span> online.</p>
        <p className="au-aside-lead">Start from a designed template, add your menu and photos, and publish when you’re ready.</p>
      </div>
      <div aria-hidden="true" className="au-showcase">
        {desktop && <div className="au-frame au-frame-desktop"><div className="au-frame-bar"><span /><span /><span /></div><img alt="" decoding="async" height={desktop.height} loading="lazy" src={desktop.src} width={desktop.width} /></div>}
        {phone && <div className="au-frame au-frame-phone"><img alt="" decoding="async" height={phone.height} loading="lazy" src={phone.src} width={phone.width} /></div>}
      </div>
      <ul className="au-facts">
        <li><Check aria-hidden="true" focusable="false" />No coding needed</li>
        <li><Check aria-hidden="true" focusable="false" />Preview before you publish</li>
        <li><Check aria-hidden="true" focusable="false" />Works on every phone</li>
      </ul>
    </aside>
  );
}
