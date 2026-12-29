import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { CustomerPaymentPriceSchema, PaymentAccountSchema, type CustomerSubscriptionSummary, type PaymentRequest, type PlanChangeRequest } from "@habesha/contracts";
import type { z } from "zod";
import { CustomerPaymentReceipt } from "@/features/customer/CustomerPaymentReceipt";
import { deleteCustomerPaymentReceipt, submitCustomerPayment, uploadCustomerPaymentReceipt } from "@/features/customer/subscriptionApi";
import { notify, reportFormErrors, retryable } from "@/lib/notify";
import { customerBillingPeriodLabel, paymentMethodLabel, renewalPendingMessage, replaceUploadedPaymentReceipt, runPaymentSubmissionOnce, safePaymentError, validatePaymentReceiptFile, validatePaymentReference } from "@/features/customer/paymentExperience";

type PaymentPrice = z.infer<typeof CustomerPaymentPriceSchema>;
type PaymentAccount = z.infer<typeof PaymentAccountSchema>;
const planNames = { legacy_free: "Unpaid draft", free: "Essential", basic: "Professional", premium: "Business Plus", test_plan: "Test Plan" } as const;

function money(amount: number, currency: string) {
  try { return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount); }
  catch { return `${amount.toFixed(2)} ${currency}`; }
}

/** Historical quote renderer: it never reads the current price catalog. */
export function PaymentQuoteSummary({ payment }: { payment: PaymentRequest }) {
  const quote = payment.pricingSnapshot;
  return <section aria-label="Saved payment quote" className="rounded-control border border-border bg-surface-secondary p-4">
    <h4 className="font-semibold">{quote ? "Saved payment quote" : "Payment amount"}</h4>
    <p className="mt-1 text-xs text-muted-foreground">{customerBillingPeriodLabel(payment.billingPeriod)} billing</p>
    {quote ? <dl className="mt-3 space-y-2 text-sm">
      <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">Base price</dt><dd className="font-medium">{money(quote.originalAmount, payment.currency)}</dd></div>
      {quote.promotion ? <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">{quote.promotion.name} ({quote.promotion.percentage}% off)</dt><dd className="font-medium">-{money(quote.discountAmount, payment.currency)}</dd></div> : quote.discountAmount > 0 ? <div className="flex flex-wrap justify-between gap-2"><dt className="text-muted-foreground">Discount</dt><dd className="font-medium">-{money(quote.discountAmount, payment.currency)}</dd></div> : null}
      <div className="flex flex-wrap justify-between gap-2 border-t border-border pt-2"><dt className="font-semibold">Final payable amount</dt><dd className="font-semibold">{money(quote.finalAmount, payment.currency)}</dd></div>
      {payment.amount !== quote.finalAmount && <div className="flex flex-wrap justify-between gap-2"><dt className="font-medium">Amount submitted</dt><dd className="font-medium">{money(payment.amount, payment.currency)}</dd></div>}
    </dl> : <><p className="mt-3 text-lg font-semibold">{money(payment.amount, payment.currency)}</p><p className="mt-1 text-xs leading-5 text-muted-foreground">A detailed saved price breakdown is not available for this older payment.</p></>}
  </section>;
}

export function CustomerPaymentConfirmation({ payment, requestType, subscription }: { payment: PaymentRequest; requestType?: PlanChangeRequest["requestType"]; subscription?: CustomerSubscriptionSummary["subscription"] }) {
  return <section aria-labelledby={`payment-confirmation-${payment.id}`} className="rounded-card border border-brass/40 bg-card p-4 text-card-foreground shadow-raised sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-[13px] font-medium text-muted-foreground">Payment submitted</p><h3 className="mt-0.5 text-[17px] font-semibold text-foreground" id={`payment-confirmation-${payment.id}`}>Your request is awaiting review</h3></div><span className="inline-flex items-center gap-1.5 rounded-full border border-warning/30 bg-warning-soft px-2.5 py-0.5 text-xs font-semibold text-warning"><span aria-hidden="true" className="size-1.5 rounded-full bg-current"/>Pending Review</span></div>
    <p className="mt-3 text-sm leading-6 text-secondary-foreground">An administrator must review and approve this payment. Submitting a receipt and transaction reference does not activate your subscription; your current plan remains unchanged until approval.</p>
    {requestType === "renewal" && <p className="mt-2 rounded-control bg-surface-secondary p-3 text-sm text-secondary-foreground">{renewalPendingMessage(payment.billingPeriod, subscription, subscription?.expiresAt ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(subscription.expiresAt)) : undefined)}</p>}
    <div className="mt-4 grid gap-4 md:grid-cols-2"><PaymentQuoteSummary payment={payment} /><dl className="rounded-control border border-border bg-surface-secondary p-4 text-sm"><div><dt className="text-xs text-muted-foreground">Amount submitted</dt><dd className="mt-1 font-semibold">{money(payment.amount, payment.currency)}</dd></div><div className="mt-3"><dt className="text-xs text-muted-foreground">Plan</dt><dd className="mt-1 font-semibold">{planNames[payment.planKey]}</dd></div><div className="mt-3"><dt className="text-xs text-muted-foreground">Payment method</dt><dd className="mt-1 font-medium">{paymentMethodLabel(payment.method)}</dd></div><div className="mt-3 min-w-0"><dt className="text-xs text-muted-foreground">Transaction reference</dt><dd className="mt-1 break-all font-medium">{payment.transactionReference}</dd></div></dl></div>
  </section>;
}

export function CustomerPaymentSubmission({ request, prices, methods, subscription, preferredBillingPeriod, submitPayment, onSubmitted }: {
  request: PlanChangeRequest;
  prices: PaymentPrice[];
  methods: PaymentAccount[];
  subscription?: CustomerSubscriptionSummary["subscription"];
  preferredBillingPeriod?: "monthly" | "annual";
  submitPayment?: (input: { planChangeRequestId:string;priceId:string;method:"cbe"|"telebirr";transactionReference:string;receiptId:string }) => Promise<PaymentRequest>;
  onSubmitted(payment: PaymentRequest): Promise<void>;
}) {
  const applicablePrices = useMemo(() => prices.filter((price) => price.planKey === request.requestedPlanKey && (price.billingPeriod === "monthly" || price.billingPeriod === "annual")), [prices, request.requestedPlanKey]);
  const [priceId, setPriceId] = useState(applicablePrices.find((price) => price.billingPeriod === preferredBillingPeriod)?.id ?? applicablePrices[0]?.id ?? "");
  const [method, setMethod] = useState<"cbe" | "telebirr" | "">(methods[0]?.method ?? "");
  const [reference, setReference] = useState("");
  const [referenceError, setReferenceError] = useState("");
  const [receiptId, setReceiptId] = useState("");
  const [receiptName, setReceiptName] = useState("");
  const [receiptError, setReceiptError] = useState("");
  const [progress, setProgress] = useState<number>();
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedPayment, setSubmittedPayment] = useState<PaymentRequest>();
  const submitLock = useRef({ current: false });
  const formRef = useRef<HTMLFormElement>(null);
  const referenceRef = useRef<HTMLInputElement>(null);
  const receiptInputRef = useRef<HTMLInputElement>(null);
  const selectedPrice = applicablePrices.find((price) => price.id === priceId);
  const selectedMethod = methods.find((account) => account.method === method);

  useEffect(() => {
    const preferred = applicablePrices.find((price) => price.billingPeriod === preferredBillingPeriod);
    if (preferred) setPriceId(preferred.id);
  }, [applicablePrices, preferredBillingPeriod]);

  const chooseReceipt = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    setReceiptError("");
    setProgress(undefined);
    if (!file) return;
    const validation = validatePaymentReceiptFile(file);
    if (validation) { setReceiptError(validation); reportFormErrors([{ element: receiptInputRef.current, invalid: true }], validation); return; }
    await uploadReceipt(file);
  };

  const uploadReceipt = async (file: File) => {
    setReceiptError("");
    const previousReceiptId = receiptId;
    const previousReceiptName = receiptName;
    setUploading(true);
    try {
      const replacement = await replaceUploadedPaymentReceipt(previousReceiptId, async () => (await uploadCustomerPaymentReceipt(file, setProgress)).receiptId, deleteCustomerPaymentReceipt);
      setReceiptId(replacement.receiptId);
      setReceiptName(file.name);
      setProgress(100);
      if (replacement.previousCleanupPending) setReceiptError("The new receipt is ready. The previous receipt could not be removed. Submitted receipts stay protected; otherwise, automatic cleanup removes it after 7 days.");
    } catch (cause) {
      setReceiptName(previousReceiptName);
      notify.error(`${safePaymentError(cause, "The receipt upload failed. Choose the file again to retry.")}${receiptId ? " Your previously uploaded receipt is still selected." : ""}`, { retry: retryable(cause) ? () => void uploadReceipt(file) : undefined });
    } finally { setUploading(false); }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const referenceValidation = validatePaymentReference(reference);
    setReferenceError(referenceValidation ?? "");
    if (referenceValidation) { reportFormErrors([{ element: referenceRef.current, invalid: true }], referenceValidation); return; }
    if (!selectedPrice || !selectedMethod || !receiptId) {
      notify.error("Choose a configured plan price and payment method, then upload your receipt.");
      return;
    }
    if (selectedPrice.promotion?.finalAmount === 0) { notify.error("This 100% promotion creates a zero payable amount. Full discounts cannot be submitted through manual payment checkout."); return; }
    await runPaymentSubmissionOnce(submitLock.current, async () => {
      setSubmitting(true);
      try {
        const paymentInput = {
          planChangeRequestId: request.id,
          priceId: selectedPrice.id,
          method: selectedMethod.method,
          transactionReference: reference.trim(),
          receiptId,
        };
        const created = await (submitPayment ? submitPayment(paymentInput) : submitCustomerPayment(paymentInput));
        setSubmittedPayment(created);
        await onSubmitted(created);
      } catch (cause) {
        notify.error(safePaymentError(cause, "The payment request could not be submitted. Check your connection and try again."), { retry: retryable(cause) ? () => formRef.current?.requestSubmit() : undefined });
      } finally { setSubmitting(false); }
    });
  };

  if (submittedPayment) return <CustomerPaymentConfirmation payment={submittedPayment} requestType={request.requestType} subscription={subscription} />;

  return <section aria-labelledby={`payment-heading-${request.id}`} className="rounded-card border border-border bg-card p-4 text-card-foreground shadow-raised sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><p className="text-[13px] font-medium text-muted-foreground">Plan payment</p><h3 className="mt-0.5 text-[17px] font-semibold text-foreground" id={`payment-heading-${request.id}`}>{planNames[request.requestedPlanKey]} plan payment</h3></div>
      <span className="inline-flex items-center gap-1.5 rounded-full border border-warning/30 bg-warning-soft px-2.5 py-0.5 text-xs font-semibold text-warning"><span aria-hidden="true" className="size-1.5 rounded-full bg-current"/>Payment required</span>
    </div>
    <p className="mt-3 text-sm leading-6 text-muted-foreground">Your plan remains unchanged until your payment is verified. A receipt or transaction reference does not verify payment by itself.</p>
    {request.requestType === "renewal" && <p className="mt-3 rounded-control bg-surface-secondary p-3 text-sm leading-5 text-secondary-foreground">Selected billing period: {customerBillingPeriodLabel(selectedPrice?.billingPeriod ?? preferredBillingPeriod ?? "monthly")}. You can change it below. Renewal payment is submitted manually and requires administrator approval; no automatic charge will be made.</p>}

    {!applicablePrices.length ? <p className="mt-5 rounded-control bg-surface-secondary p-4 text-sm text-secondary-foreground">A payable price and billing period are not configured for this plan yet. Please check back later.</p>
      : !methods.length ? <p className="mt-5 rounded-control bg-surface-secondary p-4 text-sm text-secondary-foreground">Payment instructions are not currently available. Please check back later.</p>
        : <form className="mt-5 space-y-5" onSubmit={(event) => void submit(event)} ref={formRef}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-sm font-medium text-foreground">Plan price and billing period
              <select className="min-h-10 rounded-control border border-border-strong bg-card px-3 text-sm shadow-raised pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onChange={(event) => setPriceId(event.target.value)} required value={priceId}>
                <option value="">Choose a configured price</option>
                {applicablePrices.map((price) => <option key={price.id} value={price.id}>{price.promotion ? `${money(price.promotion.finalAmount,price.currency)} (was ${money(price.amount,price.currency)}, ${price.promotion.percentage}% off)` : money(price.amount,price.currency)} / {price.billingPeriod==="annual"?"yearly":price.billingPeriod}</option>)}
              </select>
            </label>
            <label className="grid gap-2 text-sm font-medium text-foreground">Payment method
              <select className="min-h-10 rounded-control border border-border-strong bg-card px-3 text-sm shadow-raised pointer-coarse:min-h-11 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" onChange={(event) => setMethod(event.target.value as "cbe" | "telebirr")} required value={method}>
                {methods.map((account) => <option key={account.method} value={account.method}>{paymentMethodLabel(account.method)}</option>)}
              </select>
            </label>
          </div>

          {selectedPrice && <div className="rounded-control bg-surface-secondary p-4 text-sm text-secondary-foreground"><p className="font-semibold text-foreground">Payment amount</p>{selectedPrice.promotion&&<><p className="mt-1">Original price: <span className="line-through">{money(selectedPrice.amount,selectedPrice.currency)}</span></p><p>{selectedPrice.promotion.percentage}% promotion: −{money(selectedPrice.promotion.discountAmount,selectedPrice.currency)}</p></>}{selectedPrice.promotion?.finalAmount===0&&<p className="mt-2 text-danger" role="alert">A 100% promotion creates a zero payable amount and cannot be submitted through manual payment checkout.</p>}<p className="mt-1 text-lg font-semibold text-foreground">{money(selectedPrice.promotion?.finalAmount??selectedPrice.amount, selectedPrice.currency)} <span className="text-sm font-normal text-muted-foreground">per {selectedPrice.billingPeriod==="annual"?"year":selectedPrice.billingPeriod==="monthly"?"month":selectedPrice.billingPeriod}</span></p></div>}

          {selectedMethod && <section aria-label={`${paymentMethodLabel(selectedMethod.method)} payment instructions`} className="rounded-control border border-border bg-surface-secondary p-4">
            <h4 className="font-semibold text-foreground">{paymentMethodLabel(selectedMethod.method)} instructions</h4>
            <p className="mt-2 text-sm text-secondary-foreground">Account holder: <strong className="text-foreground">{selectedMethod.accountHolder}</strong></p>
            {selectedMethod.accountNumber && <p className="mt-1 break-all text-sm text-secondary-foreground">Account number: <strong className="text-foreground">{selectedMethod.accountNumber}</strong></p>}
            {selectedMethod.phoneNumber && <p className="mt-1 break-all text-sm text-secondary-foreground">Phone number: <strong className="text-foreground">{selectedMethod.phoneNumber}</strong></p>}
            <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-secondary-foreground">{selectedMethod.instructions}</p>
          </section>}

          <label className="grid gap-2 text-sm font-medium text-foreground">Transaction reference
            <input autoComplete="off" className="min-h-10 rounded-control border border-border-strong bg-card px-3 text-sm shadow-raised pointer-coarse:min-h-11 text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" inputMode="text" maxLength={120} onBlur={() => setReferenceError(validatePaymentReference(reference) ?? "")} onChange={(event) => setReference(event.target.value)} placeholder="Enter the reference from your payment receipt" ref={referenceRef} required value={reference} aria-describedby={referenceError ? `reference-error-${request.id}` : undefined} aria-invalid={Boolean(referenceError)} />
            {referenceError && <span className="text-sm font-normal text-danger" id={`reference-error-${request.id}`}>{referenceError}</span>}
          </label>

          <div className="grid gap-2 text-sm font-medium text-secondary-foreground">
            <label htmlFor={`receipt-${request.id}`}>Payment receipt <span className="font-normal text-muted-foreground">(JPEG or PNG, up to 5 MiB)</span></label>
            <input accept="image/jpeg,image/png" className="min-h-10 w-full rounded-control border border-border-strong bg-card p-1.5 text-sm shadow-raised file:mr-3 file:min-h-8 file:rounded-full file:border-0 file:bg-secondary file:px-4 file:font-semibold file:text-secondary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" disabled={uploading || submitting} aria-describedby={receiptError ? `receipt-error-${request.id}` : undefined} aria-invalid={receiptError ? true : undefined} id={`receipt-${request.id}`} onChange={(event) => void chooseReceipt(event)} ref={receiptInputRef} type="file" />
            {receiptName && <p className="break-all text-sm font-normal text-secondary-foreground">Selected: {receiptName}</p>}
            {uploading && <div aria-live="polite" className="space-y-1 text-sm font-normal text-secondary-foreground" role="status"><p>Uploading receipt{progress === undefined ? "…" : `: ${progress}%`}</p><progress className="h-2 w-full accent-primary" max={100} value={progress ?? 0} /></div>}
            {receiptError && <p className="text-sm font-normal text-danger" id={`receipt-error-${request.id}`} role="alert">{receiptError}</p>}
            {receiptId && !uploading && <div className="flex flex-wrap items-center gap-3 text-sm font-normal"><span className="text-success" role="status">Receipt uploaded securely.</span><CustomerPaymentReceipt label="Review receipt" receiptId={receiptId} /></div>}
          </div>

          {selectedPrice && selectedMethod && receiptId && <aside aria-label="Payment review" className="rounded-control border border-border bg-surface-secondary p-4 text-sm text-secondary-foreground"><h4 className="font-semibold text-foreground">Review before submitting</h4><p className="mt-2">{selectedPrice.promotion?`${money(selectedPrice.amount,selectedPrice.currency)} less ${selectedPrice.promotion.percentage}% (${money(selectedPrice.promotion.discountAmount,selectedPrice.currency)}) = ${money(selectedPrice.promotion.finalAmount,selectedPrice.currency)}`:money(selectedPrice.amount,selectedPrice.currency)} per {selectedPrice.billingPeriod==="annual"?"year":selectedPrice.billingPeriod==="monthly"?"month":selectedPrice.billingPeriod} using {paymentMethodLabel(selectedMethod.method)}.</p><p className="mt-1 break-all">Reference: {reference.trim() || "Not entered yet"}</p><p className="mt-1 break-all">Receipt: {receiptName}</p></aside>}
          <button className="min-h-10 w-full rounded-control bg-primary px-5 text-sm font-semibold text-primary-foreground transition hover:bg-primary-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto" disabled={uploading || submitting || !receiptId || !selectedPrice || !selectedMethod || selectedPrice.promotion?.finalAmount===0} type="submit">{submitting ? "Submitting for review…" : "Submit payment for verification"}</button>
        </form>}
  </section>;
}
