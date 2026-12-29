import { useEffect, useState, type FormEvent } from "react";
import { StoreOrderConfirmationSchema, type CafeWebsiteContentV3, type Product, type StoreOrder, type StoreOrderCreateInput } from "@habesha/contracts";
import { createStoreOrder } from "@/features/ecommerce/storeOrderApi";
import "./ecommerceCheckout.css";

type Fulfillment = StoreOrderCreateInput["fulfillment"];
type PaymentMethod = StoreOrderCreateInput["paymentMethod"];
type CartLine = { productId: string; quantity: number };
type CommerceSettings = NonNullable<CafeWebsiteContentV3["productCatalog"]["commerce"]>;
// Mirrors the contract default when a catalog has no commerce settings.
const DEFAULT_COMMERCE_SETTINGS: CommerceSettings = { fulfillment: "both" };
const amount = (value: string | number) => `${new Intl.NumberFormat("en-ET", { maximumFractionDigits: 2 }).format(Number(value))} ETB`;

export function EcommerceCheckoutPage({ content, base, cart, products, preview = false, onSuccess }: { content: CafeWebsiteContentV3; base: string; cart: CartLine[]; products: Product[]; /** A design or draft preview: the form can be tried, but no order is sent. */ preview?: boolean; onSuccess(order: StoreOrder): void }) {
  const settings = content.productCatalog.commerce ?? DEFAULT_COMMERCE_SETTINGS;
  const [fulfillment, setFulfillment] = useState<Fulfillment>(settings.fulfillment === "pickup" ? "pickup" : "delivery");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(settings.fulfillment === "pickup" ? "cash_on_pickup" : "cash_on_delivery");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [city, setCity] = useState("");
  const [area, setArea] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [idempotencyKey, setIdempotencyKey] = useState("");
  const availableCart = cart.map((line) => ({ line, product: products.find((item) => item.id === line.productId) })).filter((entry): entry is { line: CartLine; product: Product } => Boolean(entry.product && entry.product.availability !== "unavailable"));
  const completeCart = cart.length > 0 && availableCart.length === cart.length;
  const subtotal = availableCart.reduce((sum, entry) => sum + Number(entry.product.salePrice ?? entry.product.price) * entry.line.quantity, 0);
  const deliveryFee = fulfillment === "delivery" && settings.deliveryFee ? Number(settings.deliveryFee) : 0;
  const manualTransfer = Boolean(settings.manualTransferInstructions?.trim());
  const cartFingerprint = cart.map((line) => `${line.productId}:${line.quantity}`).sort().join("|");
  const attemptStorageKey = `habesha-order-attempt:${content.slug}:${cartFingerprint}`;
  const allowDelivery = settings.fulfillment !== "pickup";
  const allowPickup = settings.fulfillment !== "delivery";

  useEffect(() => { setPaymentMethod(fulfillment === "delivery" ? "cash_on_delivery" : "cash_on_pickup"); }, [fulfillment]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy || !completeCart) return;
    if (preview) { setError("This is a preview, so no order was sent. Ordering works once the store is published."); return; }
    setBusy(true); setError("");
    let storedKey = "";
    try { storedKey = window.sessionStorage.getItem(attemptStorageKey) ?? ""; } catch { /* The in-memory retry key still protects repeated submits in this page. */ }
    const key = idempotencyKey || storedKey || crypto.randomUUID();
    setIdempotencyKey(key);
    try { window.sessionStorage.setItem(attemptStorageKey, key); } catch { /* Continue with the in-memory idempotency key. */ }
    try {
      const order = await createStoreOrder(content.slug, {
        idempotencyKey: key,
        customer: { fullName, phone, city, ...(area.trim() ? { area } : {}), ...(fulfillment === "delivery" ? { deliveryAddress } : {}), ...(note.trim() ? { note } : {}) },
        fulfillment, paymentMethod, items: availableCart.map(({ line }) => line),
      });
      try { window.sessionStorage.removeItem(attemptStorageKey); } catch { /* A completed key is harmless if the browser blocks storage. */ }
      onSuccess(order);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We could not place the order. Your cart is still saved. Please try again.");
    } finally { setBusy(false); }
  };

  if (!cart.length) return <main className="eb-cart-page"><h1>Your cart is empty.</h1><a className="eb-primary-button" href={`${base}/products`}>Continue shopping</a></main>;

  return <main className="eb-checkout-page"><a className="eb-back-link" href={`${base}/cart`}>← Back to your cart</a><div className="eb-catalog-heading"><p className="eb-kicker">A FEW DETAILS / {content.businessName}</p><h1>Place your order<span>.</span></h1><p>No account needed. The store will contact you to confirm arrangements.</p></div><div className="eb-checkout-layout"><form className="eb-checkout-form" onSubmit={submit}>
    <fieldset className="eb-checkout-fieldset"><legend>Contact details</legend><div className="eb-form-grid"><label>Full name<input autoComplete="name" maxLength={120} minLength={2} name="name" onChange={(event) => setFullName(event.target.value)} required value={fullName}/></label><label>Phone number<input autoComplete="tel" maxLength={32} name="phone" onChange={(event) => setPhone(event.target.value)} placeholder="09… or +251…" required type="tel" value={phone}/></label><label>City<input autoComplete="address-level2" maxLength={100} name="city" onChange={(event) => setCity(event.target.value)} required value={city}/></label><label>Sub-city or area <span className="eb-form-optional">(optional)</span><input autoComplete="address-level3" maxLength={120} name="area" onChange={(event) => setArea(event.target.value)} value={area}/></label></div></fieldset>
    <fieldset className="eb-checkout-fieldset"><legend>Delivery or pickup</legend><div className="eb-choice-row">{allowDelivery && <label className="eb-choice-card"><input checked={fulfillment === "delivery"} name="fulfillment" onChange={() => setFulfillment("delivery")} type="radio" value="delivery"/><span><strong>Delivery</strong><small>{settings.deliveryFee ? `Delivery fee ${amount(settings.deliveryFee)}` : "The store will confirm delivery fee and arrangements."}</small></span></label>}{allowPickup && <label className="eb-choice-card"><input checked={fulfillment === "pickup"} name="fulfillment" onChange={() => setFulfillment("pickup")} type="radio" value="pickup"/><span><strong>Store pickup</strong><small>{content.contact?.address?.locality ? `${content.contact.address.locality}${content.contact.address.region ? `, ${content.contact.address.region}` : ""}` : "The store will contact you with pickup details."}</small></span></label>}</div>{fulfillment === "delivery" && <label className="eb-address-field">Delivery address<textarea autoComplete="street-address" maxLength={500} name="deliveryAddress" onChange={(event) => setDeliveryAddress(event.target.value)} required rows={3} value={deliveryAddress}/></label>}</fieldset>
    <fieldset className="eb-checkout-fieldset"><legend>How would you like to pay?</legend><div className="eb-choice-row"><label className="eb-choice-card"><input checked={paymentMethod === (fulfillment === "delivery" ? "cash_on_delivery" : "cash_on_pickup")} name="paymentMethod" onChange={() => setPaymentMethod(fulfillment === "delivery" ? "cash_on_delivery" : "cash_on_pickup")} type="radio"/><span><strong>{fulfillment === "delivery" ? "Cash on delivery" : "Cash on pickup"}</strong><small>Pay the business when you receive or collect your order.</small></span></label>{manualTransfer && <label className="eb-choice-card"><input checked={paymentMethod === "manual_transfer"} name="paymentMethod" onChange={() => setPaymentMethod("manual_transfer")} type="radio"/><span><strong>Manual bank or mobile transfer</strong><small>Instructions appear after order placement. The business confirms payment manually.</small></span></label>}</div></fieldset>
    <label className="eb-note-field">Order note <span className="eb-form-optional">(optional)</span><textarea maxLength={1000} name="note" onChange={(event) => setNote(event.target.value)} rows={3} value={note}/></label>
    {!completeCart && <p className="eb-form-error" role="alert">One or more products are no longer available. Return to your cart and remove them to continue.</p>}{error && <p className="eb-form-error" role="alert">{error}</p>}
    <button className="eb-primary-button" disabled={busy || !completeCart} type="submit">{busy ? "Placing your order…" : "Place order"} <span aria-hidden="true">↗</span></button>
  </form><aside className="eb-checkout-summary"><p className="eb-kicker">YOUR ORDER / {availableCart.length} ITEMS</p>{availableCart.map(({ line, product }) => <div className="eb-checkout-item" key={line.productId}><span>{line.quantity} × {product.name}</span><strong>{amount(Number(product.salePrice ?? product.price) * line.quantity)}</strong></div>)}<div className="eb-checkout-totals"><span>Subtotal</span><strong>{amount(subtotal)}</strong></div>{fulfillment === "delivery" && <div className="eb-checkout-totals"><span>Delivery</span><strong>{settings.deliveryFee ? amount(settings.deliveryFee) : "To be confirmed"}</strong></div>}<p>Prices and availability are confirmed by the store when your order is placed. Delivery fees are confirmed by the store if no fee is configured.</p></aside></div></main>;
}

export function EcommerceOrderConfirmation({ state, base, content, onContinue }: { state: unknown; base: string; content: CafeWebsiteContentV3; onContinue(): void }) {
  const parsed = StoreOrderConfirmationSchema.safeParse(state);
  if (!parsed.success) return <main className="eb-cart-page"><div className="eb-empty-cart"><h1>Order details are unavailable.</h1><p>Open your confirmation in the same browser session, or contact {content.businessName} and mention the order reference from your confirmation.</p><a className="eb-primary-button" href={`${base}/products`}>Continue shopping</a></div></main>;
  const order = parsed.data;
  return <main className="eb-confirmation-page"><div className="eb-confirmation-stamp" aria-hidden="true">✓</div><p className="eb-kicker">ORDER RECEIVED / {content.businessName}</p><h1>Thank you.<br/>We have your order.</h1><p className="eb-confirmation-reference">Order reference <strong>{order.publicReference}</strong></p><p className="eb-confirmation-contact">The store will contact you to confirm {order.fulfillment === "delivery" ? "delivery" : "pickup"} arrangements.</p><section className="eb-confirmation-summary"><h2>Order summary</h2>{order.items.map((item) => <div className="eb-checkout-item" key={item.id}><span>{item.quantity} × {item.productName}</span><strong>{amount(item.lineSubtotal)}</strong></div>)}<div className="eb-checkout-totals"><span>Subtotal</span><strong>{amount(order.subtotal)}</strong></div>{order.fulfillment === "delivery" && <div className="eb-checkout-totals"><span>Delivery</span><strong>{order.deliveryFeeConfigured ? amount(order.deliveryFee) : "Fee to be confirmed"}</strong></div>}<div className="eb-checkout-totals eb-confirmed-total"><span>{order.deliveryFeeConfigured || order.fulfillment === "pickup" ? "Total" : "Current subtotal"}</span><strong>{amount(order.total)}</strong></div><p>{order.fulfillment === "delivery" ? "Delivery selected. The store will confirm the delivery address and arrangements." : "Store pickup selected. The store will contact you with pickup details."}</p>{order.paymentMethod === "manual_transfer" && order.paymentInstructions && <div className="eb-payment-instructions"><h3>Manual transfer instructions</h3><p>{order.paymentInstructions}</p><p>Sending a transfer does not mark the order paid. The business must confirm payment separately.</p></div>}{order.paymentMethod !== "manual_transfer" && <p>{order.paymentMethod === "cash_on_delivery" ? "Pay the business in cash when the order is delivered." : "Pay the business in cash when you collect your order."}</p>}</section><p className="eb-confirmation-note">If you have a question, contact {content.contact?.phone ?? content.businessName}{content.contact?.email ? ` · ${content.contact.email}` : ""}.</p><button className="eb-primary-button" onClick={onContinue} type="button">Continue shopping <span aria-hidden="true">↗</span></button></main>;
}
