import { z } from "zod";

const MoneySchema = z.string().regex(/^(?:0|[1-9]\d{0,9})\.\d{2}$/u);
export const StoreFulfillmentSchema = z.enum(["delivery", "pickup"]);
export const StorePaymentMethodSchema = z.enum(["cash_on_delivery", "cash_on_pickup", "manual_transfer"]);
export const StoreOrderStatusSchema = z.enum(["new", "confirmed", "fulfilled", "cancelled"]);

export const StoreOrderCreateInputSchema = z.object({
  idempotencyKey: z.uuid(),
  customer: z.object({
    fullName: z.string().trim().min(2).max(120),
    phone: z.string().trim().min(7).max(32).regex(/^\+?[0-9][0-9().\s-]{5,30}$/u),
    city: z.string().trim().min(2).max(100),
    area: z.string().trim().max(120).optional(),
    deliveryAddress: z.string().trim().max(500).optional(),
    note: z.string().trim().max(1000).optional(),
  }).strict(),
  fulfillment: StoreFulfillmentSchema,
  paymentMethod: StorePaymentMethodSchema,
  items: z.array(z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(99) }).strict()).min(1).max(50),
}).strict().superRefine((input, context) => {
  if (new Set(input.items.map((item) => item.productId)).size !== input.items.length) context.addIssue({ code: "custom", path: ["items"], message: "Each product may appear only once." });
  if (input.fulfillment === "delivery" && !input.customer.deliveryAddress?.trim()) context.addIssue({ code: "custom", path: ["customer", "deliveryAddress"], message: "Enter a delivery address." });
  if (input.fulfillment === "pickup" && input.customer.deliveryAddress) context.addIssue({ code: "custom", path: ["customer", "deliveryAddress"], message: "A delivery address is not needed for pickup." });
  if (input.fulfillment === "delivery" && input.paymentMethod === "cash_on_pickup") context.addIssue({ code: "custom", path: ["paymentMethod"], message: "Cash on pickup is not available for delivery." });
  if (input.fulfillment === "pickup" && input.paymentMethod === "cash_on_delivery") context.addIssue({ code: "custom", path: ["paymentMethod"], message: "Cash on delivery is not available for pickup." });
});

export const StoreOrderItemSchema = z.object({
  id: z.uuid(), productId: z.uuid().nullable(), productName: z.string(), unitPrice: MoneySchema,
  quantity: z.number().int().positive(), lineSubtotal: MoneySchema,
}).strict();

export const StoreOrderSchema = z.object({
  id: z.uuid(), websiteId: z.uuid(), publicReference: z.string(),
  customerName: z.string(), customerPhone: z.string(), customerCity: z.string(), customerArea: z.string().nullable(),
  fulfillment: StoreFulfillmentSchema, deliveryAddress: z.string().nullable(), customerNote: z.string().nullable(),
  status: StoreOrderStatusSchema, currency: z.literal("ETB"), paymentMethod: StorePaymentMethodSchema,
  paymentInstructions: z.string().nullable(), subtotal: MoneySchema, deliveryFee: MoneySchema,
  deliveryFeeConfigured: z.boolean(), total: MoneySchema, items: z.array(StoreOrderItemSchema),
  createdAt: z.iso.datetime(), updatedAt: z.iso.datetime(),
}).strict();

export const StoreOrderStatusUpdateSchema = z.object({
  expectedStatus: StoreOrderStatusSchema,
  status: StoreOrderStatusSchema,
}).strict();

export const StoreOrderConfirmationSchema = StoreOrderSchema.pick({
  publicReference: true, fulfillment: true, currency: true, paymentMethod: true, paymentInstructions: true,
  subtotal: true, deliveryFee: true, deliveryFeeConfigured: true, total: true, items: true,
}).strict();

export const StoreOrderListSchema = z.object({
  orders: z.array(StoreOrderSchema), limit: z.number().int().positive(), offset: z.number().int().nonnegative(),
}).strict();

export type StoreOrderCreateInput = z.infer<typeof StoreOrderCreateInputSchema>;
export type StoreOrder = z.infer<typeof StoreOrderSchema>;
