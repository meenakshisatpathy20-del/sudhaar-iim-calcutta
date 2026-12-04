import crypto from "node:crypto";
import { checkCompletion, quoteItem, reviewComplaint } from "./ai";
import { config, serviceProblems } from "./config";
import { placeNear } from "./geo";
import { readDB, updateDB } from "./db";
import {
  authorizeOrder,
  captureAuthorization,
  captureOrder,
  reauthorizeAuthorization,
  createAuthorizeOrder,
  createPaidInvoice,
  createTipOrder,
  createTopUpOrder,
  describePayPalError,
  paypalMode,
  refundCapture,
  sendPayouts,
  voidAuthorization,
} from "./paypal";
import { careActive } from "./care";
import { couponDiscount } from "./coupons";
import { certIdFor } from "./cert";
import { AVG_ITEM_KG, basketPickupFee, computeSplit, haversineKm, INR_PER_USD, karigarPrice, orderPaise, pickupFee, platformShare, round2, serviceModeFor, karigarShareOf, usdToPaise } from "./pricing";
import { capturePayment, checkoutSignatureValid, createRazorpayOrder, describeRazorpayError, fetchPayment, razorpayMode, refundPayment, transferSplit } from "./razorpay";
import { canRate, liveStats, orderKarigars } from "./reviews";
import { acceptSlot, pickupSlots } from "./slots";
import { warrantyDays, warrantyDaysLeft } from "./warranty";
import { activity, DEFAULT_PRIORITY, inCustody, isOpenClaim, slaDue } from "./claims-shared";
import { announceClaim, announceDecision } from "./claims";
import { notifyOrder } from "./sms";
import type { Account, Category, Complaint, DB, FamilyPay, Job, Karigar, Order, OrderEvent, OrderStatus, PickupSlot, Quote } from "./types";

export class FlowError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

const id = (prefix: string) => `${prefix}${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
const otp = () => String(crypto.randomInt(1000, 10000));
const now = () => new Date().toISOString();

function log(order: Order, e: Omit<OrderEvent, "at">) {
  order.events.push({ at: now(), ...e });
  if (e.status) order.status = e.status;
}

export const DEMO_CUSTOMER = () => ({
  name: "Anita Sharma",
  email: config.paypal.customerEmail,
  address: "Flat 12, Lake View Apartments",
  lat: config.demoCenter.lat,
  lng: config.demoCenter.lng,
});

// ---------- Quotes ----------

export async function createQuote(input: { photo?: string; description?: string; category?: Category; lang?: string }): Promise<Quote & { warning?: string }> {
  const q = await quoteItem(input);
  const quote: Quote = {
    id: id("Q"),
    createdAt: now(),
    item: q.item,
    category: q.category,
    size: q.size,
    issue: q.issue,
    repairable: q.repairable,
    repairLow: q.repairLow,
    repairHigh: q.repairHigh,
    newPrice: q.newPrice,
    repairDays: q.repairDays,
    confidence: q.confidence,
    notes: q.notes,
    photo: input.photo,
    description: input.description,
    source: q.source,
  };
  await updateDB((db) => {
    db.quotes.push(quote);
  });
  return { ...quote, warning: q.warning };
}

export interface KarigarOffer {
  karigar: Karigar;
  distanceKm: number;
  price: number;
  pickupFee: number;
  total: number;
  readyInDays: number;
  score: number;
  best?: boolean;
}

/** Shiprocket-style comparison: every verified karigar with the skill, priced, with distance and ETA. */
export function offersFor(quote: Quote, at: { lat: number; lng: number } = DEMO_CUSTOMER()): KarigarOffer[] {
  const db = readDB();
  const mode = serviceModeFor(quote.category);
  const offers = db.karigars
    .filter((k) => k.verified && k.skills.includes(quote.category) && !(db.offline ?? []).includes(k.id))
    .map(liveStats)
    .map((k) => {
      const distanceKm = haversineKm(at, placeNear(k, at));
      const fee = pickupFee(distanceKm, quote.size, mode);
      if (fee === null) return null;
      const price = karigarPrice(quote.repairLow, quote.repairHigh, k);
      const readyInDays = Math.max(quote.repairDays, k.turnaroundDays);
      // Lower is better: cost, then distance and days, rewarded by rating.
      // Karigars nobody has rated yet count as average (4.0) so they still get work.
      const rating = k.ratingCount ? k.rating : 4;
      const score = round2(price + fee + distanceKm * 0.15 + readyInDays * 0.5 - (rating - 4) * 2);
      return { karigar: k, distanceKm, price, pickupFee: fee, total: round2(price + fee), readyInDays, score };
    })
    .filter((o): o is KarigarOffer => o !== null)
    .sort((a, b) => a.score - b.score);
  if (offers[0]) offers[0].best = true;
  return offers;
}

/** Trips a Saathi is already on (paid, not yet delivered). */
const ACTIVE_TRIP: OrderStatus[] = ["authorized", "picked_up", "at_karigar", "repairing", "repaired", "out_for_delivery"];
/** A live location older than this is not trusted for distance. */
const FRESH_LOCATION_MS = 2 * 60 * 60 * 1000;
/** Distance assumed for a Saathi whose position is unknown (they are somewhere in the service area). */
const UNKNOWN_KM = 3;
/** Each trip already in hand counts like this many extra km, so work is spread fairly. */
const KM_PER_ACTIVE_TRIP = 1.5;

/**
 * The best online Saathi for a pickup at `at`: the nearest one by live location, with trips already in
 * hand counted as extra distance so one person isn't sent everything; ties go to the higher rating.
 * Falls back to every Saathi if all are offline.
 */
function pickSaathi(db: DB, at: { lat: number; lng: number }) {
  const offline = db.offline ?? [];
  const online = db.saathis.filter((x) => !offline.includes(x.id));
  const pool = online.length ? online : db.saathis;
  const scored = pool.map((x) => {
    const loc = db.saathiLocations?.[x.id];
    const fresh = loc && Date.now() - Date.parse(loc.at) < FRESH_LOCATION_MS;
    const km = fresh ? haversineKm(at, loc) : UNKNOWN_KM;
    const trips = db.orders.filter((o) => o.saathiId === x.id && o.mode === "pickup" && ACTIVE_TRIP.includes(o.status)).length;
    return { x, score: km + trips * KM_PER_ACTIVE_TRIP };
  });
  scored.sort((a, b) => a.score - b.score || b.x.rating - a.x.rating);
  return scored[0].x;
}

// ---------- Booking + PayPal authorize ----------

/** What an order remembers about the customer (the PayPal email is filled in when they pay). */
function customerSnapshot(a: Account): Order["customer"] {
  return { name: a.name, email: config.paypal.customerEmail, address: a.address ?? "", lat: a.lat ?? config.demoCenter.lat, lng: a.lng ?? config.demoCenter.lng };
}

/** Sudhaar Care covers the pickup / visit fee; a coupon then comes off Sudhaar's remaining share. */
function discountsFor(db: DB, customer: Account, repairCharge: number, fee: number, basket: boolean, coupon?: string) {
  const care = careActive(customer) ? fee : 0;
  const c = coupon?.trim() ? couponDiscount(db, coupon, { customer, repairCharge, pickupFee: fee, careCovered: care, basket }) : undefined;
  const amount = round2(care + (c?.amount ?? 0));
  const discount: Order["discount"] = amount > 0 ? { care: care || undefined, coupon: c && { code: c.code, amount: c.amount } } : undefined;
  return { discount, amount };
}

/** Total discount on an order (coupon + Sudhaar Care). */
export const discountOf = (o: Pick<Order, "discount">) => round2((o.discount?.care ?? 0) + (o.discount?.coupon?.amount ?? 0));

function discountNote(o: Order) {
  const parts = [o.discount?.care ? `Sudhaar Care covers the $${o.discount.care.toFixed(2)} ${o.mode === "pickup" ? "pickup" : "visit"} fee` : "", o.discount?.coupon ? `coupon ${o.discount.coupon.code} takes off $${o.discount.coupon.amount.toFixed(2)}` : ""].filter(Boolean);
  return parts.length ? ` ${parts.join("; ")} (paid from Sudhaar's share; the karigar and Saathi are paid in full).` : "";
}

export async function createOrder(input: {
  customer: Account;
  quoteId: string;
  karigarId: string;
  donation?: number;
  bookedBy?: "customer" | "agent" | "phone";
  familyPay?: { name: string; relation: string; email?: string; phone?: string };
  pickupSlot?: PickupSlot;
  coupon?: string;
}): Promise<Order> {
  const db = readDB();
  const quote = db.quotes.find((q) => q.id === input.quoteId);
  if (!quote) throw new FlowError("Quote not found", 404);
  const customer = customerSnapshot(input.customer);
  const offer = offersFor(quote, customer).find((o) => o.karigar.id === input.karigarId);
  if (!offer) throw new FlowError("That karigar cannot take this job", 404);
  const donation = Math.min(5, Math.max(0, round2(input.donation ?? 0)));
  const off = discountsFor(db, input.customer, offer.price, offer.pickupFee, false, input.coupon);
  const split = computeSplit(offer.price, offer.pickupFee, donation, off.amount);
  const mode = serviceModeFor(quote.category);
  const saathi = pickSaathi(db, customer);
  const order: Order = {
    id: id("SD"),
    kind: "single",
    familyPay: cleanFamilyPay(input.familyPay),
    createdAt: now(),
    status: "awaiting_payment",
    quoteId: quote.id,
    item: quote.item,
    category: quote.category,
    size: quote.size,
    issue: quote.issue,
    mode,
    karigarId: offer.karigar.id,
    saathiId: saathi.id,
    customerId: input.customer.id,
    customer,
    distanceKm: offer.distanceKm,
    repairCharge: offer.price,
    pickupFee: offer.pickupFee,
    donation,
    discount: off.discount,
    trackToken: crypto.randomBytes(8).toString("hex"),
    total: split.total,
    currency: "USD",
    split: { karigar: split.karigar, saathi: split.saathi, platform: split.platform, donation: split.donation, protect: split.protect },
    protect: { cover: round2(Math.max(quote.newPrice, offer.price)), premium: split.protect },
    pickupOtp: otp(),
    deliveryOtp: otp(),
    paypal: { mode: paypalMode(), refunds: [] },
    beforePhoto: quote.photo,
    payouts: [],
    complaints: [],
    events: [],
    bookedBy: input.bookedBy ?? "customer",
    pickupSlot: chooseSlot(input.pickupSlot),
  };
  log(order, {
    status: "awaiting_payment",
    actor: order.bookedBy === "phone" ? "agent" : order.bookedBy,
    message: `Booked ${offer.karigar.shop} for "${quote.item}" at $${offer.price.toFixed(2)} + $${offer.pickupFee.toFixed(2)} ${mode === "pickup" ? "pickup" : "visit"} fee.`,
  });
  if (order.discount) log(order, { actor: "system", message: `Discount applied:${discountNote(order)}` });
  return finalizeNewOrder(order);
}

/** The customer's chosen pickup window, or the earliest one when none was given (e.g. the agent). */
function chooseSlot(slot?: PickupSlot): PickupSlot {
  if (slot === undefined) return pickupSlots()[0];
  const ok = acceptSlot(slot);
  if (!ok) throw new FlowError("That pickup time is no longer available. Please choose another.");
  return ok;
}

function cleanFamilyPay(fp?: { name: string; relation: string; email?: string; phone?: string }): FamilyPay | undefined {
  if (!fp?.name?.trim()) return undefined;
  return {
    token: crypto.randomBytes(16).toString("hex"),
    name: fp.name.trim().slice(0, 60),
    relation: (fp.relation || "family").trim().slice(0, 30),
    email: fp.email?.trim().slice(0, 120) || undefined,
    phone: fp.phone && /^[6-9]\d{9}$/.test(fp.phone) ? fp.phone : undefined,
  };
}

/** The link a family member opens to pay. The token keeps other people's orders unguessable. */
export const familyPayPath = (o: Order) => (o.familyPay?.token ? `/pay/${o.id}?t=${o.familyPay.token}` : `/pay/${o.id}`);

async function finalizeNewOrder(order: Order): Promise<Order> {
  if (order.familyPay) {
    log(order, { actor: "customer", message: `Family Pay: payment request sent to ${order.familyPay.name} (${order.familyPay.relation}). They can pay with PayPal from anywhere.` });
  }
  try {
    const pp = await createAuthorizeOrder(order);
    order.paypal.orderId = pp.id;
  } catch (e) {
    // PayPal rejected our keys: switch to labelled simulation (admin System check explains) rather than
    // failing every booking. Any other PayPal error is shown to the customer as before.
    if ((e as { status?: number }).status !== 401 || serviceProblems.paypal) {
      const d = describePayPalError(e);
      throw new FlowError(`Could not create the PayPal order: ${d.message}`, 502);
    }
    serviceProblems.paypal = "PayPal rejected the Client ID / Secret";
    console.warn("[health] PayPal rejected the Client ID / Secret; payments are simulated until the keys are fixed.");
    order.paypal.mode = paypalMode();
    order.paypal.orderId = (await createAuthorizeOrder(order)).id;
  }
  log(order, { actor: "system", kind: "paypal", message: "PayPal order created with intent AUTHORIZE (money will be held, not taken).", ref: order.paypal.orderId });
  await updateDB((db) => {
    db.orders.unshift(order);
  });
  return order;
}

// ---------- Ghar Safai Mode: many items, one pickup, one PayPal payment ----------

export async function createBasketOrder(input: {
  customer: Account;
  items: { quoteId: string; karigarId: string }[];
  donation?: number;
  bookedBy?: "customer" | "agent" | "phone";
  familyPay?: { name: string; relation: string; email?: string; phone?: string };
  pickupSlot?: PickupSlot;
  coupon?: string;
}): Promise<Order> {
  if (!input.items?.length) throw new FlowError("Add at least one item to the basket");
  if (input.items.length > 12) throw new FlowError("A basket can hold up to 12 items");
  const db = readDB();
  const customer = customerSnapshot(input.customer);
  const jobs: Job[] = [];
  const fees: number[] = [];
  let farthest = 0;
  for (const it of input.items) {
    const quote = db.quotes.find((q) => q.id === it.quoteId);
    if (!quote) throw new FlowError("Quote not found", 404);
    if (serviceModeFor(quote.category) !== "pickup") throw new FlowError(`"${quote.item}" needs a home visit, so book it separately`);
    const offer = offersFor(quote, customer).find((o) => o.karigar.id === it.karigarId);
    if (!offer) throw new FlowError(`No karigar available for "${quote.item}"`, 404);
    fees.push(offer.pickupFee);
    farthest = Math.max(farthest, offer.distanceKm);
    jobs.push({
      id: id("J"),
      quoteId: quote.id,
      item: quote.item,
      category: quote.category,
      size: quote.size,
      issue: quote.issue,
      karigarId: offer.karigar.id,
      price: offer.price,
      newPrice: quote.newPrice,
      beforePhoto: quote.photo,
      status: "waiting",
    });
  }
  const stops = new Set(jobs.map((j) => j.karigarId)).size;
  const fee = basketPickupFee(fees, stops);
  const repairCharge = round2(jobs.reduce((s, j) => s + j.price, 0));
  const donation = Math.min(5, Math.max(0, round2(input.donation ?? 0)));
  const off = discountsFor(db, input.customer, repairCharge, fee, true, input.coupon);
  const split = computeSplit(repairCharge, fee, donation, off.amount);
  const saathi = pickSaathi(db, customer);
  const order: Order = {
    id: id("SD"),
    kind: "basket",
    jobs,
    familyPay: cleanFamilyPay(input.familyPay),
    createdAt: now(),
    status: "awaiting_payment",
    quoteId: jobs[0].quoteId,
    item: `Ghar Safai basket · ${jobs.length} item${jobs.length > 1 ? "s" : ""}`,
    category: jobs[0].category,
    size: "medium",
    issue: jobs.map((j) => j.item).join(", "),
    mode: "pickup",
    karigarId: jobs[0].karigarId,
    saathiId: saathi.id,
    customerId: input.customer.id,
    customer,
    distanceKm: farthest,
    repairCharge,
    pickupFee: fee,
    donation,
    discount: off.discount,
    trackToken: crypto.randomBytes(8).toString("hex"),
    total: split.total,
    currency: "USD",
    split: { karigar: split.karigar, saathi: split.saathi, platform: split.platform, donation: split.donation, protect: split.protect },
    protect: { cover: round2(jobs.reduce((s, j) => s + Math.max(j.newPrice, j.price), 0)), premium: split.protect },
    pickupOtp: otp(),
    deliveryOtp: otp(),
    paypal: { mode: paypalMode(), refunds: [] },
    beforePhoto: jobs[0].beforePhoto,
    payouts: [],
    complaints: [],
    events: [],
    bookedBy: input.bookedBy ?? "customer",
    pickupSlot: chooseSlot(input.pickupSlot),
  };
  log(order, {
    status: "awaiting_payment",
    actor: order.bookedBy === "phone" ? "agent" : order.bookedBy,
    message: `Ghar Safai basket booked: ${jobs.length} items with ${stops} karigar${stops > 1 ? "s" : ""}, one Saathi trip ($${fee.toFixed(2)} pickup instead of $${round2(fees.reduce((a, b) => a + b, 0)).toFixed(2)} for separate trips).`,
  });
  if (order.discount) log(order, { actor: "system", message: `Discount applied:${discountNote(order)}` });
  return finalizeNewOrder(order);
}

async function mutate(orderId: string, fn: (o: Order) => Promise<void> | void): Promise<Order> {
  return updateDB(async (db) => {
    const o = db.orders.find((x) => x.id === orderId);
    if (!o) throw new FlowError("Order not found", 404);
    await fn(o);
    return o;
  });
}

// Unpaid bookings are released after a while, like a cart that times out. Family Pay gets
// longer because a relative in another city may only open the link later in the day.
const UNPAID_TTL_MS = 2 * 60 * 60 * 1000;
const FAMILY_PAY_TTL_MS = 24 * 60 * 60 * 1000;
// Overridable so the expiry flow can be tested without waiting a day.
const familyPayTtlMs = () => (Number(process.env.FAMILY_PAY_TTL_MIN) > 0 ? Number(process.env.FAMILY_PAY_TTL_MIN) * 60_000 : FAMILY_PAY_TTL_MS);

export async function expireUnpaidOrders(): Promise<string[]> {
  const cutoff = (o: Order) => Date.parse(o.createdAt) + (o.familyPay ? familyPayTtlMs() : UNPAID_TTL_MS);
  if (!readDB().orders.some((o) => o.status === "awaiting_payment" && cutoff(o) < Date.now())) return [];
  return updateDB((db) => {
    const ids: string[] = [];
    for (const o of db.orders) {
      if (o.status !== "awaiting_payment" || cutoff(o) >= Date.now()) continue;
      log(o, { status: "cancelled", actor: "system", message: "Payment was not completed in time, so the booking was released. Nothing was charged." });
      o.nudges = { ...o.nudges, expiredNotice: true };
      ids.push(o.id);
    }
    return ids;
  }).then(async (ids) => {
    // Nobody should find out by silence: the customer and the payer are told it was released.
    for (const id of ids) await notifyOrder(id, "expired");
    return ids;
  });
}

/**
 * A coupon is checked when it's applied and at booking, but two unpaid bookings could carry the same
 * one-time code. Check again at the moment of payment, before any money is held.
 */
function assertCouponStillValid(db: DB, o: Order) {
  const code = o.discount?.coupon?.code;
  if (!code) return;
  const c = db.coupons?.find((x) => x.code === code);
  if (c?.maxUses !== undefined && c.uses >= c.maxUses) throw new FlowError(`Coupon ${code} has been fully used since you booked. Please book again without it; nothing was charged.`, 409);
  const usedElsewhere = db.orders.some((x) => x.id !== o.id && x.customerId === o.customerId && x.discount?.coupon?.code === code && x.status !== "awaiting_payment" && x.status !== "cancelled");
  if (usedElsewhere) throw new FlowError(`You've already used ${code} on another repair. Please book again without it; nothing was charged.`, 409);
}

/** Bookkeeping once the money is held, the same for PayPal and Razorpay. */
function markHeld(db: DB, o: Order, held: { ref: string; gateway: string; payerEmail?: string; amountText: string }) {
  // Paid after the chosen pickup window had already started (e.g. the family paid the next day):
  // move to the next free window instead of sending a Saathi to a time that has passed.
  if (o.pickupSlot && !acceptSlot(o.pickupSlot)) {
    const next = pickupSlots()[0];
    log(o, { actor: "system", message: `The chosen pickup time had passed when the payment came in, so pickup moved to the next free window.` });
    o.pickupSlot = next;
  }
  const code = o.discount?.coupon?.code;
  if (code) {
    const c = db.coupons?.find((x) => x.code === code);
    if (c) c.uses += 1;
  }
  if (o.familyPay) {
    o.familyPay.paidBy = held.payerEmail ?? o.familyPay.email ?? o.familyPay.name;
    o.familyPay.paidAt = now();
    log(o, { actor: "customer", message: `${o.familyPay.name} (${o.familyPay.relation}) approved the payment with ${held.gateway} from their own account.` });
  } else if (held.payerEmail) o.customer.email = held.payerEmail;
  log(o, {
    status: "authorized",
    actor: "system",
    kind: "paypal",
    message: `Payment of ${held.amountText} authorized and held by ${held.gateway}. It is captured only after the delivery OTP.`,
    ref: held.ref,
  });
  log(o, {
    actor: "system",
    message:
      o.mode === "pickup"
        ? "Repair Saathi assigned. Your pickup OTP is on your order page; share it only at pickup."
        : "Karigar will visit. Your arrival OTP is on your order page; share it only when they arrive.",
  });
}

export async function approveOrder(orderId: string, paypalOrderId: string): Promise<Order> {
  const was = getOrder(orderId)?.status;
  const order = await updateDB(async (db) => {
    const o = db.orders.find((x) => x.id === orderId);
    if (!o) throw new FlowError("Order not found", 404);
    if (o.status === "cancelled") throw new FlowError("This booking has expired or was cancelled. Please book again; nothing was charged.", 409);
    if (o.status !== "awaiting_payment") return o; // idempotent
    if (o.paypal.orderId !== paypalOrderId) throw new FlowError("PayPal order id does not match this booking");
    assertCouponStillValid(db, o);
    try {
      const auth = await authorizeOrder(paypalOrderId);
      o.rail = "paypal";
      o.paypal.authorizationId = auth.authorizationId;
      o.paypal.heldAmount = o.total;
      markHeld(db, o, { ref: auth.authorizationId, gateway: "PayPal", payerEmail: auth.payerEmail, amountText: `$${o.total.toFixed(2)}` });
    } catch (e) {
      const d = describePayPalError(e);
      log(o, { actor: "system", kind: "error", message: `Authorization failed: ${d.message}`, ref: d.ref });
      throw new FlowError(`PayPal authorization failed: ${d.message}`, 502);
    }
    return o;
  });
  // The pickup (or arrival) OTP goes to the customer's registered number, so nobody has to log in.
  if (was === "awaiting_payment" && order.status === "authorized") await notifyOrder(orderId, "paid");
  return order;
}

// ---------- India: UPI, credit/debit cards and netbanking through Razorpay ----------

export type RazorpayPurpose = "booking" | "topup" | "tip";

/**
 * Creates (or reuses) the Razorpay order the checkout opens. Bookings and price top-ups use manual
 * capture, so a successful UPI or card payment is only held until the delivery OTP, like PayPal.
 * A tip is captured at once.
 */
export async function startRazorpay(orderId: string, purpose: RazorpayPurpose, tipId?: string): Promise<{ razorpayOrderId: string; amountPaise: number; description: string }> {
  let out: { razorpayOrderId: string; amountPaise: number; description: string } | undefined;
  await mutate(orderId, async (o) => {
    if (purpose === "booking") {
      if (o.status === "cancelled") throw new FlowError("This booking has expired or was cancelled. Please book again; nothing was charged.", 409);
      if (o.status !== "awaiting_payment") throw new FlowError("This booking is already paid", 409);
      const amountPaise = orderPaise(o);
      // Reuse the Razorpay order unless the bill changed since it was made.
      if (!o.razorpay?.orderId || o.razorpay.orderPaise !== amountPaise || o.razorpay.mode !== razorpayMode()) {
        const r = await createRazorpayOrder({ amountPaise, receipt: o.id, notes: { sudhaar_order: o.id, purpose }, capture: "manual" });
        o.razorpay = { mode: razorpayMode(), orderId: r.id, orderPaise: amountPaise };
        log(o, { actor: "system", kind: "paypal", message: `Razorpay order created for ₹${amountPaise / 100} (UPI, cards or netbanking; manual capture, so the money is held, not taken).`, ref: r.id });
      }
      out = { razorpayOrderId: o.razorpay.orderId!, amountPaise, description: `Repair ${o.id}: ${o.item}` };
      return;
    }
    if (o.rail !== "razorpay") throw new FlowError("This repair was paid with PayPal, so extra payments use PayPal too");
    if (purpose === "topup") {
      const pc = o.priceChange;
      if (!pc || pc.status !== "awaiting_payment" || !pc.topUp) throw new FlowError("No extra payment is waiting");
      pc.topUp.amountPaise ??= usdToPaise(pc.topUp.amount);
      if (!pc.topUp.razorpayOrderId) {
        const r = await createRazorpayOrder({ amountPaise: pc.topUp.amountPaise, receipt: `${o.id}-extra`, notes: { sudhaar_order: o.id, purpose }, capture: "manual" });
        pc.topUp.razorpayOrderId = r.id;
      }
      out = { razorpayOrderId: pc.topUp.razorpayOrderId, amountPaise: pc.topUp.amountPaise, description: `Extra repair work: ${pc.item}` };
      return;
    }
    const tip = o.tips?.find((t) => t.id === tipId);
    if (!tip || tip.status !== "awaiting_payment") throw new FlowError("No tip is waiting for payment");
    tip.amountPaise ??= usdToPaise(tip.amount);
    if (!tip.razorpayOrderId) {
      const r = await createRazorpayOrder({ amountPaise: tip.amountPaise, receipt: `${o.id}-${tip.id}`, notes: { sudhaar_order: o.id, purpose, tip: tip.id }, capture: "automatic" });
      tip.razorpayOrderId = r.id;
    }
    out = { razorpayOrderId: tip.razorpayOrderId, amountPaise: tip.amountPaise, description: "Thank-you tip for your karigar" };
  });
  return out!;
}

/**
 * Checkout succeeded. Never trust the browser alone: check Razorpay's signature, then ask Razorpay
 * for the payment and make sure it belongs to this order, has the right amount and is really held.
 * Also called from the Razorpay webhook, so a payment still counts if the customer closed the tab.
 */
export async function approveRazorpay(
  orderId: string,
  purpose: RazorpayPurpose,
  input: { razorpayOrderId: string; paymentId: string; signature?: string; tipId?: string; simulatedMethod?: string; fromWebhook?: boolean },
): Promise<Order> {
  const was = getOrder(orderId)?.status;
  if (!input.fromWebhook && !checkoutSignatureValid(input.razorpayOrderId, input.paymentId, input.signature ?? "")) throw new FlowError("Razorpay could not confirm this payment (signature check failed)", 400);
  const order = await updateDB(async (db) => {
    const o = db.orders.find((x) => x.id === orderId);
    if (!o) throw new FlowError("Order not found", 404);
    const tip = purpose === "tip" ? o.tips?.find((t) => t.id === input.tipId) : undefined;
    const pc = o.priceChange;
    const expected =
      purpose === "booking"
        ? { orderId: o.razorpay?.orderId, paise: o.razorpay?.orderPaise }
        : purpose === "topup"
          ? { orderId: pc?.topUp?.razorpayOrderId, paise: pc?.topUp?.amountPaise }
          : { orderId: tip?.razorpayOrderId, paise: tip?.amountPaise };
    if (!expected.orderId || expected.orderId !== input.razorpayOrderId) throw new FlowError("Razorpay order id does not match this booking");
    // Idempotent: the browser and the webhook may both report the same payment.
    if (purpose === "booking" && o.status !== "awaiting_payment") {
      if (o.razorpay?.paymentId === input.paymentId) return o;
      if (o.status === "cancelled") throw new FlowError("This booking has expired or was cancelled. Razorpay releases the held amount automatically.", 409);
      return o;
    }
    if (purpose === "topup" && pc?.status !== "awaiting_payment") return o;
    if (purpose === "tip" && tip?.status !== "awaiting_payment") return o;
    if (purpose === "booking") assertCouponStillValid(db, o);

    let p: Awaited<ReturnType<typeof fetchPayment>>;
    try {
      p = await fetchPayment(input.paymentId, { amountPaise: expected.paise ?? 0, orderId: expected.orderId, method: input.simulatedMethod });
    } catch (e) {
      throw new FlowError(`Razorpay could not confirm the payment: ${describeRazorpayError(e).message}`, 502);
    }
    if (p.orderId !== expected.orderId) throw new FlowError("This payment belongs to a different Razorpay order");
    if (p.amountPaise !== expected.paise) throw new FlowError("The amount paid does not match the bill");
    const wanted = purpose === "tip" ? ["authorized", "captured"] : ["authorized"];
    if (!wanted.includes(p.status)) throw new FlowError(`Razorpay reports this payment as ${p.status}`);

    if (purpose === "booking") {
      o.rail = "razorpay";
      o.razorpay = { ...o.razorpay!, paymentId: p.id, method: p.method, methodLabel: p.label, heldPaise: p.amountPaise };
      // The shared hold/capture fields carry Razorpay's payment id for this rail (see Order.rail).
      o.paypal.authorizationId = p.id;
      o.paypal.heldAmount = o.total;
      markHeld(db, o, { ref: p.id, gateway: `Razorpay (${p.label})`, amountText: `₹${(p.amountPaise / 100).toLocaleString("en-IN")}` });
    } else if (purpose === "topup") {
      pc!.topUp!.razorpayPaymentId = p.id;
      pc!.topUp!.authorizationId = p.id;
      applyPrice(o, pc!);
      log(o, { actor: "customer", kind: "paypal", message: `Extra ₹${p.amountPaise / 100} held by Razorpay (${p.label}). New repair price: $${pc!.to.toFixed(2)}.`, ref: p.id });
    } else {
      const k = db.karigars.find((x) => x.id === tip!.karigarId)!;
      if (p.status === "authorized") await capturePayment(p.id, p.amountPaise);
      tip!.razorpayPaymentId = p.id;
      tip!.captureId = p.id;
      tip!.status = "paid";
      tip!.paidAt = now();
      log(o, { actor: "customer", kind: "paypal", message: `Thank-you tip of ₹${p.amountPaise / 100} for ${k.shop} paid with ${p.label}.`, ref: p.id });
      // Sudhaar keeps nothing from a tip: all of it goes to the karigar by Route transfer.
      try {
        const [t] = await transferSplit(p.id, [{ to: "karigar", account: config.razorpay.karigarAccount, amountPaise: p.amountPaise, note: `Tip from your Sudhaar customer (${o.id})` }], `${o.id}-${tip!.id}`);
        tip!.payoutBatchId = t.id;
        o.payouts.push({ to: "karigar", kind: "tip", partnerId: k.id, label: k.shop, receiver: "Razorpay Route", amount: tip!.amount, status: t.status });
        log(o, { actor: "system", kind: "paypal", message: `Tip sent in full to ${k.shop} by Razorpay Route transfer.`, ref: t.id });
      } catch (e) {
        log(o, { actor: "system", kind: "error", message: `Tip transfer failed, the support team will retry: ${describeRazorpayError(e).message}` });
      }
    }
    return o;
  });
  if (purpose === "booking" && was === "awaiting_payment" && order.status === "authorized") await notifyOrder(orderId, "paid");
  return order;
}

// ---------- Job progress (OTP-gated) ----------

export type Action = "pickup" | "drop_at_karigar" | "start_repair" | "mark_repaired" | "out_for_delivery" | "deliver" | "cancel";

const NEXT: Record<Action, { from: OrderStatus[]; to: OrderStatus; actor: OrderEvent["actor"] }> = {
  pickup: { from: ["authorized"], to: "picked_up", actor: "saathi" },
  drop_at_karigar: { from: ["picked_up"], to: "at_karigar", actor: "saathi" },
  start_repair: { from: ["at_karigar", "authorized"], to: "repairing", actor: "karigar" },
  mark_repaired: { from: ["repairing"], to: "repaired", actor: "karigar" },
  out_for_delivery: { from: ["repaired"], to: "out_for_delivery", actor: "saathi" },
  deliver: { from: ["out_for_delivery", "repaired"], to: "delivered", actor: "saathi" },
  cancel: { from: ["awaiting_payment", "authorized"], to: "cancelled", actor: "customer" },
};

/** Wrong OTP tries allowed before the code is replaced and the handover pauses. */
const OTP_TRIES = 5;
const OTP_COOLDOWN_MS = 15 * 60 * 1000;

const PHOTO_FILE = /^[\w-]+\.(jpg|jpeg|png|webp)$/i;
const VIDEO_FILE = /^[\w-]+\.(mp4|webm|mov)$/i;

export interface AdvanceOpts {
  otp?: string;
  afterPhoto?: string;
  beforePhoto?: string;
  /** Saathi's photo of the item at a handover (pickup or delivery), taken in front of the customer. */
  handoverPhoto?: string;
  /** The karigar's repair video (uploaded file name). */
  repairVideo?: string;
  jobId?: string;
  /** Stage demo (/pitch): one presenter plays every partner, so the partner-only photo and video steps are skipped and logged. */
  stage?: boolean;
  by?: string;
}

/** The tag a karigar shows to the camera at the start of the repair video, so the video is tied to this order. */
export const videoTag = (o: Pick<Order, "id">) => o.id;

export async function advance(orderId: string, action: Action, opts: AdvanceOpts = {}): Promise<Order> {
  const was = getOrder(orderId)?.status;
  let otpProblem: { message: string; resend?: boolean } | undefined;
  const order = await mutate(orderId, async (o) => {
    if (o.kind === "basket" && (action === "start_repair" || action === "mark_repaired")) {
      await advanceJob(o, action, opts);
      return;
    }
    const step = NEXT[action];
    if (!step) throw new FlowError("Unknown action");
    if (!step.from.includes(o.status)) throw new FlowError(`Cannot ${action.replaceAll("_", " ")} while the order is ${o.status.replaceAll("_", " ")}`);
    if (action === "start_repair" && o.status === "authorized" && o.mode === "pickup") throw new FlowError("Item has not been picked up yet");
    if (action === "deliver" && o.status === "repaired" && o.mode === "pickup") throw new FlowError("Send the item out for delivery first");
    if (action === "out_for_delivery" && o.mode !== "pickup") throw new FlowError("Home visits have no delivery leg");

    const needsPickupOtp = action === "pickup" || (action === "start_repair" && o.mode === "home-visit");
    // A 4-digit code could be guessed by trying them all. After a few wrong tries the code is replaced
    // (the customer gets the new one) and the handover pauses, so guessing never gets anywhere.
    const which = needsPickupOtp ? "pickup" : action === "deliver" ? "delivery" : undefined;
    if (which) {
      const fails = (o.otpFails ??= {});
      if (fails.lockedUntil && Date.parse(fails.lockedUntil) > Date.now()) {
        const mins = Math.ceil((Date.parse(fails.lockedUntil) - Date.now()) / 60_000);
        throw new FlowError(`Too many wrong OTPs. This handover is paused for ${mins} min and the customer has a new code.`, 429);
      }
      const right = which === "pickup" ? o.pickupOtp : o.deliveryOtp;
      if (opts.otp?.trim() !== right) {
        fails[which] = (fails[which] ?? 0) + 1;
        if (fails[which]! % OTP_TRIES === 0) {
          if (which === "pickup") o.pickupOtp = otp();
          else o.deliveryOtp = otp();
          fails.lockedUntil = new Date(Date.now() + OTP_COOLDOWN_MS).toISOString();
          log(o, { actor: "system", kind: "error", message: `${OTP_TRIES} wrong ${which} OTPs in a row. The code was replaced and the handover is paused for 15 minutes. Sudhaar team: please check with the customer.` });
          otpProblem = { message: "Too many wrong OTPs. The customer has been sent a new code; try again in 15 minutes.", resend: true };
        } else {
          otpProblem = { message: `Wrong OTP. Ask the customer for the ${which === "pickup" ? "pickup/arrival" : "delivery"} OTP shown in their app. ${OTP_TRIES - (fails[which]! % OTP_TRIES)} tries left.` };
        }
        return;
      }
      fails[which] = 0;
    }

    // Handover photos: the Saathi photographs the item in front of the customer when taking it (with the
    // pickup OTP) and when handing it back (with the delivery OTP). If an item goes missing or comes back
    // damaged, Resolve Hub compares these photos with the karigar's before/after photos and repair video.
    if (o.mode === "pickup" && (action === "pickup" || action === "deliver")) {
      const leg = action === "pickup" ? "pickup" : "delivery";
      const file = typeof opts.handoverPhoto === "string" && PHOTO_FILE.test(opts.handoverPhoto) ? opts.handoverPhoto : undefined;
      if (file) (o.handover ??= {})[leg] = { file, at: now(), by: opts.by ?? "Repair Saathi" };
      else if (!opts.stage) throw new FlowError(`Take the ${leg} handover photo of the item in front of the customer first.`);
      if (action === "pickup" && file && !opts.beforePhoto) opts = { ...opts, beforePhoto: file };
    }

    // Phone bookings have no photo of the item, so whoever first handles it takes the "before" photo.
    // The AI repair check compares it with the karigar's after photo.
    if (needsPickupOtp) {
      const photo = typeof opts.beforePhoto === "string" && /^[\w-]+\.(jpg|jpeg|png|webp)$/i.test(opts.beforePhoto) ? opts.beforePhoto : undefined;
      // A basket: one photo of all the items covers every item that has none.
      const missing = o.kind === "basket" ? (o.jobs ?? []).some((j) => !j.beforePhoto) : !o.beforePhoto;
      if (missing && !photo && o.bookedBy === "phone") throw new FlowError("Take a photo of the item first: this booking was made by phone, so there is no before photo yet.");
      if (photo && missing) {
        if (o.kind === "basket") for (const j of o.jobs ?? []) j.beforePhoto ??= photo;
        else o.beforePhoto = photo;
      }
    }

    const k = readDB().karigars.find((x) => x.id === o.karigarId);
    const messages: Record<Action, string> = {
      pickup: o.handover?.pickup ? "Picked up by Repair Saathi. Pickup OTP verified and handover photo taken in front of the customer." : "Picked up by Repair Saathi. Pickup OTP verified.",
      drop_at_karigar:
        o.kind === "basket"
          ? `Dropped ${o.jobs?.length ?? 0} items at ${[...new Set((o.jobs ?? []).map((j) => readDB().karigars.find((x) => x.id === j.karigarId)?.shop))].join(", ")}.`
          : `Handed over to ${k?.shop ?? "karigar"}.`,
      start_repair: o.mode === "home-visit" ? "Karigar arrived (OTP verified) and started the repair." : "Karigar inspected the item and started the repair.",
      mark_repaired: "Karigar marked the repair done and uploaded an after photo.",
      out_for_delivery: "Out for delivery. Your delivery OTP is on your order page; share it only when the item reaches you.",
      deliver: o.handover?.delivery ? "Delivered. Delivery OTP verified and handover photo taken." : "Delivered. Delivery OTP verified.",
      cancel: "Booking cancelled by customer.",
    };

    if (action === "mark_repaired") {
      if (o.priceChange && ["pending", "awaiting_payment"].includes(o.priceChange.status)) throw new FlowError("Waiting for the customer to answer the price change");
      if (!opts.afterPhoto) throw new FlowError("Upload an after photo of the repaired item");
      // The repair video: the karigar records the repair, showing the order tag at the start.
      const video = typeof opts.repairVideo === "string" && VIDEO_FILE.test(opts.repairVideo) ? opts.repairVideo : undefined;
      if (video) o.repairVideo = { file: video, at: now(), tag: videoTag(o) };
      if (!o.repairVideo && !opts.stage) throw new FlowError(`Record the repair video first (it is stamped with the digital tag ${videoTag(o)}, date and time).`);
      o.afterPhoto = opts.afterPhoto;
      log(o, { status: "repaired", actor: "karigar", message: o.repairVideo ? "Karigar marked the repair done, with an after photo and the repair video." : messages.mark_repaired });
      const check = await checkCompletion(o);
      o.completionCheck = check;
      if (!check.passed) {
        log(o, { status: "repairing", actor: "system", kind: "ai", message: `AI completion check did not pass: ${check.reasoning} Payment stays on hold${check.needsReview ? " while a Sudhaar reviewer checks the photos" : ""}.` });
      } else {
        log(o, { actor: "system", kind: "ai", message: `AI completion check passed: ${check.reasoning}` });
      }
      return;
    }

    if (action === "cancel" && o.rail === "razorpay" && o.paypal.authorizationId && o.status === "authorized") {
      // Razorpay has no "void": a held (uncaptured) payment is released back to the customer automatically.
      log(o, { actor: "system", kind: "paypal", message: "Held payment will not be captured. Razorpay releases the held amount back to the customer automatically. No money was taken.", ref: o.paypal.authorizationId });
    } else if (action === "cancel" && o.paypal.authorizationId && o.status === "authorized") {
      try {
        await voidAuthorization(o.paypal.authorizationId);
        log(o, { actor: "system", kind: "paypal", message: "Held payment released (authorization voided). No money was taken.", ref: o.paypal.authorizationId });
      } catch (e) {
        const d = describePayPalError(e);
        throw new FlowError(`Could not void the authorization: ${d.message}`, 502);
      }
    }
    log(o, { status: step.to, actor: o.mode === "home-visit" && step.actor === "saathi" ? "karigar" : step.actor, message: messages[action] });
  });

  if (otpProblem) {
    if (otpProblem.resend) await notifyOrder(orderId, "otp_resend");
    throw new FlowError(otpProblem.message);
  }
  if (action === "deliver") return settle(orderId);
  // The delivery OTP is texted when it's needed: the item is on its way back, or a home visit is done.
  const needsDeliveryOtp = order.status === "out_for_delivery" || (order.mode === "home-visit" && order.status === "repaired");
  if (needsDeliveryOtp && was !== order.status) await notifyOrder(orderId, "delivery_otp");
  return order;
}

/** Basket orders: each karigar starts and finishes their own items. */
async function advanceJob(o: Order, action: "start_repair" | "mark_repaired", opts: { afterPhoto?: string; jobId?: string }) {
  const job = o.jobs?.find((j) => j.id === opts.jobId);
  if (!job) throw new FlowError("Pick which item in the basket");
  if (!["at_karigar", "repairing"].includes(o.status)) throw new FlowError("The basket has not reached the karigars yet");
  if (action === "start_repair") {
    if (job.status !== "waiting") throw new FlowError("This item is already being repaired");
    job.status = "repairing";
    log(o, { status: "repairing", actor: "karigar", message: `Repair started: ${job.item}.` });
    return;
  }
  if (job.status !== "repairing") throw new FlowError("Start the repair first");
  if (action === "mark_repaired" && o.priceChange?.jobId === job.id && ["pending", "awaiting_payment"].includes(o.priceChange.status)) throw new FlowError("Waiting for the customer to answer the price change");
  if (!opts.afterPhoto) throw new FlowError("Upload an after photo of the repaired item");
  job.afterPhoto = opts.afterPhoto;
  const check = await checkCompletion({ ...o, item: job.item, issue: job.issue, beforePhoto: job.beforePhoto, afterPhoto: job.afterPhoto });
  job.completionCheck = check;
  if (!check.passed) {
    log(o, { actor: "system", kind: "ai", message: `AI check did not pass for ${job.item}: ${check.reasoning}${check.needsReview ? " A Sudhaar reviewer will check the photos." : ""}` });
    return;
  }
  log(o, { actor: "system", kind: "ai", message: `${job.item} repaired. AI check passed: ${check.reasoning}` });
  finishJob(o, job);
}

function finishJob(o: Order, job: Job) {
  job.status = "repaired";
  const left = (o.jobs ?? []).filter((j) => j.status !== "repaired").length;
  if (left === 0) {
    o.afterPhoto = job.afterPhoto;
    o.completionCheck = { passed: true, reasoning: "Every item in the basket passed its photo check.", source: job.completionCheck?.source ?? "simulated" };
    log(o, { status: "repaired", actor: "system", message: "All basket items repaired. The Saathi will collect everything in one trip." });
  } else {
    log(o, { actor: "system", message: `${left} item${left > 1 ? "s" : ""} still in repair.` });
  }
}

/**
 * Human review of a photo check the AI could not pass. Approving releases the item for
 * delivery (the money is still only captured after the delivery OTP); "redo" sends it back.
 */
export async function reviewCompletion(orderId: string, input: { jobId?: string; approve: boolean }): Promise<Order> {
  const order = await mutate(orderId, (o) => {
    const job = input.jobId ? o.jobs?.find((j) => j.id === input.jobId) : undefined;
    if (input.jobId && !job) throw new FlowError("Item not found in this basket", 404);
    const target = job ?? o;
    const waiting = job ? job.status === "repairing" : o.status === "repairing";
    if (!waiting || !target.afterPhoto || !target.completionCheck?.needsReview) throw new FlowError("Nothing to review for this repair");
    const item = job?.item ?? o.item;
    if (input.approve) {
      target.completionCheck = { passed: true, reasoning: "Approved by a Sudhaar reviewer after comparing the before and after photos.", source: "admin" };
      log(o, { actor: "admin", message: `Sudhaar reviewer approved the repair photos for ${item}.` });
      if (job) finishJob(o, job);
      else log(o, { status: "repaired", actor: "admin", message: "Repair confirmed. Ready for delivery." });
    } else {
      target.completionCheck = { passed: false, reasoning: "A Sudhaar reviewer asked the karigar to finish the repair and upload a clearer after photo.", source: "admin" };
      log(o, { actor: "admin", message: `Sudhaar reviewer sent ${item} back to the karigar. Payment stays on hold.` });
    }
  });
  // A home visit approved by a reviewer is done: the customer needs the delivery OTP now.
  if (input.approve && order.mode === "home-visit" && order.status === "repaired") await notifyOrder(orderId, "delivery_otp");
  return order;
}

// ---------- Settlement: capture -> payouts -> invoice ----------

export async function settle(orderId: string): Promise<Order> {
  const capturedBefore = Boolean(getOrder(orderId)?.paypal.captureId);
  const settled = await settleInner(orderId);
  if (!capturedBefore && settled.paypal.captureId) await notifyOrder(orderId, "delivered");
  return settled;
}

async function settleInner(orderId: string): Promise<Order> {
  return mutate(orderId, async (o) => {
    if (o.status !== "delivered" || !o.paypal.authorizationId) return;
    if (o.rail === "razorpay") return settleRazorpay(o);
    // The main hold covers the original price; an approved increase sits in a second (top-up) hold.
    // A lower final price simply captures less than was held.
    const held = o.paypal.heldAmount ?? o.total;
    const mainAmount = round2(Math.min(o.total, held));
    if (!o.paypal.captureId) {
      try {
        const cap = await captureAuthorization(o.paypal.authorizationId, mainAmount, o.id);
        o.paypal.captureId = cap.captureId;
        o.paypal.capturedAmount = mainAmount;
        log(o, { actor: "system", kind: "paypal", message: `Captured $${mainAmount.toFixed(2)} from the held payment (status ${cap.status}).`, ref: cap.captureId });
      } catch (e) {
        const d = describePayPalError(e);
        log(o, { actor: "system", kind: "error", message: `Capture failed: ${d.message}`, ref: d.ref });
        return;
      }
    }
    const topUp = o.priceChange?.status === "approved" ? o.priceChange.topUp : undefined;
    if (topUp?.authorizationId && !topUp.captureId) {
      try {
        const cap = await captureAuthorization(topUp.authorizationId, topUp.amount, `${o.id}-extra`);
        topUp.captureId = cap.captureId;
        log(o, { actor: "system", kind: "paypal", message: `Captured the approved extra $${topUp.amount.toFixed(2)} (status ${cap.status}).`, ref: cap.captureId });
      } catch (e) {
        const d = describePayPalError(e);
        log(o, { actor: "system", kind: "error", message: `Extra capture failed: ${d.message}`, ref: d.ref });
        return;
      }
    }
    if (!o.paypal.payoutBatchId) {
      const lines = payoutLines(o);
      try {
        const batch = await sendPayouts(o.id, lines);
        o.paypal.payoutBatchId = batch.batchId;
        // Keep any tip already paid out; this batch is the repair and pickup money.
        o.payouts = [...o.payouts.filter((p) => p.kind === "tip"), ...lines.map((l) => ({ to: l.to, partnerId: l.partnerId, label: l.label, receiver: l.receiver, amount: l.amount, status: batch.status }))];
        log(o, {
          status: "paid_out",
          actor: "system",
          kind: "paypal",
          message: `PayPal payout batch submitted: ${lines.map((l) => `${l.label} $${l.amount.toFixed(2)}`).join(", ")}. Sudhaar keeps $${o.split.platform.toFixed(2)}${o.split.protect ? `, $${o.split.protect.toFixed(2)} to Sudhaar Protect (item insurance)` : ""}${o.donation ? `, $${o.donation.toFixed(2)} to the karigar tool fund` : ""}.`,
          ref: batch.batchId,
        });
      } catch (e) {
        const d = describePayPalError(e);
        log(o, { actor: "system", kind: "error", message: `Payout failed: ${d.message}`, ref: d.ref });
      }
    }
    if (!o.paypal.invoiceId) {
      try {
        const inv = await createPaidInvoice(o, o.customer.email);
        o.paypal.invoiceId = inv.invoiceId;
        o.paypal.invoiceUrl = inv.url;
        log(o, { actor: "system", kind: "paypal", message: "Digital bill issued as a PayPal invoice and marked paid.", ref: inv.invoiceId });
      } catch (e) {
        const d = describePayPalError(e);
        log(o, { actor: "system", kind: "error", message: `Invoice could not be created: ${d.message}`, ref: d.ref });
      }
    }
  });
}

/** Payout lines for an order: each karigar's share (baskets pay several) plus the Saathi's. */
function payoutLines(o: Order) {
  const db = readDB();
  const k = db.karigars.find((x) => x.id === o.karigarId)!;
  const s = db.saathis.find((x) => x.id === o.saathiId)!;
  const karigarAmount = o.mode === "home-visit" ? round2(o.split.karigar + o.split.saathi) : o.split.karigar;
  type Line = { to: "karigar" | "saathi"; partnerId: string; label: string; receiver: string; amount: number; note: string; ref: string };
  let lines: Line[];
  if (o.kind === "basket" && o.jobs) {
    // One payment in, several karigars out: each keeps 88% of their own jobs (orders before Sudhaar Protect: 90%).
    const byKarigar = new Map<string, number>();
    for (const j of o.jobs) byKarigar.set(j.karigarId, round2((byKarigar.get(j.karigarId) ?? 0) + j.price * karigarShareOf(o)));
    lines = [...byKarigar].map(([kid, amount], i) => {
      const kk = db.karigars.find((x) => x.id === kid)!;
      return { to: "karigar" as const, partnerId: kid, label: kk.shop, receiver: kk.payoutEmail, amount, note: `Sudhaar ${o.id}: Ghar Safai repairs. Thank you!`, ref: `${o.id}-K${i + 1}` };
    });
  } else {
    lines = [{ to: "karigar", partnerId: k.id, label: k.shop, receiver: k.payoutEmail, amount: karigarAmount, note: `Sudhaar ${o.id}: ${o.item} repair. Thank you!`, ref: `${o.id}-K` }];
  }
  if (o.mode === "pickup") lines.push({ to: "saathi", partnerId: s.id, label: s.name, receiver: s.payoutEmail, amount: o.split.saathi, note: `Sudhaar ${o.id}: pickup & delivery.`, ref: `${o.id}-S` });
  return lines;
}

/**
 * The same settlement for a UPI / card payment: capture the Razorpay hold on the delivery OTP,
 * refund at once if the final bill came out lower, capture an approved top-up, then split the money
 * to the karigar(s) and the Saathi with Razorpay Route transfers.
 */
async function settleRazorpay(o: Order) {
  const rz = o.razorpay;
  const paymentId = rz?.paymentId;
  if (!rz || !paymentId) return;
  const topUp = o.priceChange?.status === "approved" ? o.priceChange.topUp : undefined;
  if (!o.paypal.captureId) {
    const held = rz.heldPaise ?? rz.orderPaise ?? 0;
    try {
      await capturePayment(paymentId, held);
      o.paypal.captureId = paymentId;
      rz.capturedPaise = held;
      o.paypal.capturedAmount = o.paypal.heldAmount ?? o.total;
      log(o, { actor: "system", kind: "paypal", message: `Captured ₹${held / 100} from the held ${rz.methodLabel ?? "UPI / card"} payment (Razorpay).`, ref: paymentId });
    } catch (e) {
      const d = describeRazorpayError(e);
      log(o, { actor: "system", kind: "error", message: `Capture failed: ${d.message}. It will be retried automatically.`, ref: d.ref });
      return;
    }
    // Razorpay captures the whole hold; a lower final price is given back straight away.
    const over = topUp ? 0 : held - orderPaise(o);
    if (over > 0) {
      try {
        const r = await refundPayment(paymentId, over, "Lower final repair price", `${o.id}-lower`);
        rz.capturedPaise = held - over;
        o.paypal.capturedAmount = o.total;
        log(o, { actor: "system", kind: "paypal", message: `The final price was lower than the hold, so ₹${over / 100} went straight back to the customer.`, ref: r.refundId });
      } catch (e) {
        log(o, { actor: "system", kind: "error", message: `Could not return the ₹${over / 100} difference: ${describeRazorpayError(e).message}. The support team will refund it.` });
      }
    }
  }
  if (topUp?.razorpayPaymentId && !topUp.captureId) {
    const paise = topUp.amountPaise ?? usdToPaise(topUp.amount);
    try {
      await capturePayment(topUp.razorpayPaymentId, paise);
      topUp.captureId = topUp.razorpayPaymentId;
      log(o, { actor: "system", kind: "paypal", message: `Captured the approved extra ₹${paise / 100}.`, ref: topUp.captureId });
    } catch (e) {
      log(o, { actor: "system", kind: "error", message: `Extra capture failed: ${describeRazorpayError(e).message}. It will be retried automatically.` });
      return;
    }
  }
  if (!o.paypal.payoutBatchId) {
    const lines = payoutLines(o);
    try {
      const transfers = await transferSplit(
        paymentId,
        lines.map((l) => ({ to: l.to, account: l.to === "karigar" ? config.razorpay.karigarAccount : config.razorpay.saathiAccount, amountPaise: usdToPaise(l.amount), note: l.note })),
        o.id,
      );
      rz.transfers = lines.map((l, i) => ({ to: l.to, label: l.label, id: transfers[i].id, amountPaise: usdToPaise(l.amount), status: transfers[i].status }));
      o.paypal.payoutBatchId = transfers[0]?.id;
      o.payouts = [...o.payouts.filter((p) => p.kind === "tip"), ...lines.map((l, i) => ({ to: l.to, partnerId: l.partnerId, label: l.label, receiver: "Razorpay Route", amount: l.amount, status: transfers[i].status, payoutItemId: transfers[i].id }))];
      log(o, {
        status: "paid_out",
        actor: "system",
        kind: "paypal",
        message: `Razorpay Route transfers sent: ${lines.map((l) => `${l.label} ₹${usdToPaise(l.amount) / 100}`).join(", ")}. Sudhaar keeps its share.`,
        ref: o.paypal.payoutBatchId,
      });
    } catch (e) {
      log(o, { actor: "system", kind: "error", message: `Transfer to partners failed: ${describeRazorpayError(e).message}. It will be retried automatically.` });
    }
  }
}

// ---------- Background safety nets (run by the conductor) ----------

/**
 * Settlement can fail half way (PayPal or Razorpay busy at delivery). Delivered orders that are not
 * fully captured and paid out are retried a few times, so partners are never left unpaid quietly.
 */
export async function retrySettlements(max = 5): Promise<string[]> {
  const stuck = readDB().orders.filter((o) => o.status === "delivered" && o.paypal.authorizationId && (o.settleRetries ?? 0) < max);
  const done: string[] = [];
  for (const o of stuck) {
    await mutate(o.id, (x) => {
      x.settleRetries = (x.settleRetries ?? 0) + 1;
    });
    const after = await settle(o.id);
    if (after.status === "paid_out") done.push(o.id);
    else if ((after.settleRetries ?? 0) >= max) await mutate(o.id, (x) => log(x, { actor: "system", kind: "error", message: `Settlement still incomplete after ${max} tries. Sudhaar team: please check this order.` }));
  }
  return done;
}

/**
 * A PayPal authorization is only guaranteed for 3 days (the honor period). A repair can take longer,
 * so a hold older than that is reauthorized once (PayPal allows this within the 29-day authorization).
 */
export async function renewOldHolds(): Promise<string[]> {
  const HONOR_MS = 3 * 24 * 60 * 60 * 1000;
  const heldAt = (o: Order) => Date.parse(o.events.find((e) => e.status === "authorized")?.at ?? o.createdAt);
  const old = readDB().orders.filter(
    (o) => o.rail !== "razorpay" && o.paypal.authorizationId && !o.paypal.captureId && !o.reauthorizedAt && o.total > 0 && !["cancelled", "awaiting_payment", "delivered", "paid_out"].includes(o.status) && Date.now() - heldAt(o) > HONOR_MS,
  );
  const renewed: string[] = [];
  for (const o of old) {
    await mutate(o.id, async (x) => {
      x.reauthorizedAt = now();
      try {
        const r = await reauthorizeAuthorization(x.paypal.authorizationId!, x.paypal.heldAmount ?? x.total);
        log(x, { actor: "system", kind: "paypal", message: "The repair is taking more than 3 days, so the PayPal hold was renewed (reauthorized). Still nothing is taken until delivery.", ref: r.authorizationId });
        x.paypal.authorizationId = r.authorizationId;
        renewed.push(x.id);
      } catch (e) {
        log(x, { actor: "system", kind: "error", message: `Could not renew the PayPal hold: ${describePayPalError(e).message}. Capture will still be tried at delivery.` });
      }
    });
  }
  return renewed;
}

// ---------- Resolve Hub ----------

/** Claim id like RH-241024-3F2A: the date first, so the team can read a claim's age at a glance. */
function claimId() {
  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  return `RH-${ymd}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`;
}

export async function raiseComplaint(
  orderId: string,
  input: { issue: Complaint["issue"]; details: string; photo?: string; evidence?: string[]; channel?: Complaint["channel"] },
): Promise<Order> {
  const current = readDB().orders.find((o) => o.id === orderId);
  if (!current) throw new FlowError("Order not found", 404);
  // Before delivery the only claim is a missing item (Sudhaar Protect covers it); everything else opens after delivery.
  const missingInCustody = !current.paypal.captureId && input.issue === "missing" && inCustody(current);
  if (!current.paypal.captureId && !missingInCustody) throw new FlowError("Complaints open after the item is delivered and paid. Before that, you can only report a missing item.");
  if (!missingInCustody && warrantyDaysLeft(current) < 0) throw new FlowError(`The ${warrantyDays(current)}-day warranty for this repair has ended.`);
  if (current.complaints.some(isOpenClaim)) throw new FlowError("You already have an open claim for this repair. We'll update you on it.");
  const details = String(input.details ?? "").trim().slice(0, 1000);
  if (details.length < 5) throw new FlowError("Tell us a little about what went wrong.");
  const photos = [...new Set([input.photo, ...(input.evidence ?? [])].filter((u): u is string => typeof u === "string" && /^[\w-]+\.(jpg|jpeg|png|webp)$/i.test(u)))].slice(0, 5);
  input = { ...input, details, photo: photos[0] };
  const ai = await reviewComplaint(current, input);
  const o = await mutate(orderId, (o) => {
    const at = now();
    const priority = DEFAULT_PRIORITY[input.issue] ?? "medium";
    const name = o.customer.name;
    const c: Complaint = {
      id: claimId(),
      createdAt: at,
      issue: input.issue,
      details: input.details,
      photo: photos[0],
      ai,
      status: "open",
      priority,
      slaDueAt: slaDue(at, priority),
      channel: input.channel ?? "web",
      evidence: photos.map((url) => ({ url, at, by: "customer" as const, name })),
      thread: [],
      activity: [],
    };
    activity(c, "customer", name, `Claim raised${input.channel === "phone" ? " on the phone line" : ""}: ${input.issue.replaceAll("_", " ")}`, photos.length ? `${photos.length} photo(s) attached` : undefined);
    activity(c, "system", "Gemini", `AI review recommends ${ai.recommendation.replaceAll("_", " ")}${ai.refundAmount ? ` ($${ai.refundAmount.toFixed(2)})` : ""}`, ai.reasoning);
    o.complaints.unshift(c);
    log(o, { actor: "customer", message: `Claim ${c.id} raised in Resolve Hub: ${input.issue.replaceAll("_", " ")}.` });
    log(o, {
      actor: "system",
      kind: "ai",
      message: `AI review recommends ${ai.recommendation.replaceAll("_", " ")}${ai.refundAmount ? ` ($${ai.refundAmount.toFixed(2)})` : ""}: ${ai.reasoning}`,
    });
  });
  await announceClaim(o.id, o.complaints[0].id);
  return o;
}

export async function resolveComplaint(
  orderId: string,
  complaintId: string,
  decision: { action: "refund" | "re_repair" | "rejected" | "protect"; amount?: number; remarks?: string; by?: { id?: string; name: string }; provenAgainst?: "karigar" | "saathi" },
): Promise<Order> {
  let decided = false;
  const o = await mutate(orderId, async (o) => {
    const c = o.complaints.find((x) => x.id === complaintId);
    if (!c) throw new FlowError("Complaint not found", 404);
    if (c.resolution || !isOpenClaim(c)) return;
    const who = decision.by?.name ?? "Sudhaar team";
    const remarks = decision.remarks?.trim() || undefined;
    // Every outcome closes the claim, records who decided, and tells the customer in the conversation.
    const close = (status: "resolved" | "rejected", action: string) => {
      decided = true;
      c.status = status;
      c.closedAt = now();
      if (c.resolution && remarks) c.resolution.remarks = remarks;
      if (c.resolution && decision.provenAgainst) {
        // Proven fault goes on the partner's eKYC certificate as a red flag (public at /id/<cert>).
        c.resolution.provenAgainst = decision.provenAgainst;
        const pid = decision.provenAgainst === "karigar" ? o.karigarId : o.saathiId;
        activity(c, "admin", who, `Fault proven against the ${decision.provenAgainst}: red flag added to eKYC certificate ${certIdFor(decision.provenAgainst, pid)}`);
        log(o, { actor: "admin", message: `Resolve Hub found the ${decision.provenAgainst} at fault. A red flag was added to their eKYC certificate.` });
      }
      activity(c, "admin", who, action, remarks);
      if (remarks) (c.thread ??= []).push({ id: crypto.randomBytes(4).toString("hex"), at: now(), by: "admin", name: /sudhaar/i.test(who) ? who : `${who} (Sudhaar team)`, text: remarks });
    };
    if (decision.action === "refund") {
      // UPI / card orders refund through Razorpay (in paise), PayPal orders through PayPal.
      const india = o.rail === "razorpay";
      const gw = india ? "Razorpay" : "PayPal";
      const refundVia = (captureId: string, usd: number, note: string, key: string) => (india ? refundPayment(captureId, usdToPaise(usd), note, key) : refundCapture(captureId, usd, note, key));
      const refunded = o.paypal.refunds.reduce((s, r) => s + r.amount, 0);
      const amount = round2(Math.min(decision.amount ?? 0, o.total - refunded));
      if (amount <= 0) throw new FlowError("Nothing left to refund");
      // Refund from the main capture first; anything beyond it comes from the extra-work capture.
      const mainLeft = round2((o.paypal.capturedAmount ?? o.total) - refunded);
      const extraCapture = o.priceChange?.topUp?.captureId;
      const fromMain = extraCapture ? round2(Math.min(amount, Math.max(0, mainLeft))) : amount;
      try {
        if (extraCapture && amount > fromMain) {
          const extra = await refundVia(extraCapture, round2(amount - fromMain), `Sudhaar Resolve Hub: ${o.item} (extra work)`, `${c.id}-x`);
          o.paypal.refunds.push({ id: extra.refundId, amount: round2(amount - fromMain), status: extra.status });
          if (fromMain <= 0) {
            c.resolution = { action: "refund", amount, refundId: extra.refundId, at: now() };
            close("resolved", `${gw} refund of $${amount.toFixed(2)} approved (refund ${extra.refundId})`);
            log(o, { actor: "admin", kind: "paypal", message: `Refunded $${amount.toFixed(2)} to the customer via ${gw} (status ${extra.status}).`, ref: extra.refundId });
            return;
          }
        }
        const r = await refundVia(o.paypal.captureId!, fromMain, `Sudhaar Resolve Hub: ${c.issue.replaceAll("_", " ")} on ${o.item}`, c.id);
        o.paypal.refunds.push({ id: r.refundId, amount: fromMain, status: r.status });
        c.resolution = { action: "refund", amount, refundId: r.refundId, at: now() };
        close("resolved", `${gw} refund of $${amount.toFixed(2)} approved (refund ${r.refundId})`);
        log(o, { actor: "admin", kind: "paypal", message: `Refunded $${amount.toFixed(2)} to the customer via ${gw} (status ${r.status}).`, ref: r.refundId });
      } catch (e) {
        const d = india ? describeRazorpayError(e) : describePayPalError(e);
        throw new FlowError(`Refund failed: ${d.message}`, 502);
      }
    } else if (decision.action === "protect") {
      // Sudhaar Protect: the item was lost, stolen or ruined while with Sudhaar. The customer gets the item's
      // full value (the AI new price at booking) from the Protect fund, not just their payment back.
      if (!o.protect) throw new FlowError("This order was booked before Sudhaar Protect.");
      const amount = round2(Math.min(decision.amount ?? o.protect.cover, o.protect.cover));
      if (amount <= 0) throw new FlowError("Enter the amount to pay");
      c.resolution = { action: "protect", amount, at: now() };
      close("resolved", `Sudhaar Protect payout of $${amount.toFixed(2)} (item value) approved`);
      // Lost before delivery: the customer's held payment is never taken.
      if (!o.paypal.captureId && o.status !== "cancelled") {
        if (o.rail !== "razorpay" && o.paypal.authorizationId) {
          try {
            await voidAuthorization(o.paypal.authorizationId);
          } catch (e) {
            log(o, { actor: "system", kind: "error", message: `Could not release the PayPal hold: ${describePayPalError(e).message}` });
          }
        }
        log(o, { status: "cancelled", actor: "admin", kind: "paypal", message: "Item lost while with Sudhaar: the held payment is released and never taken.", ref: o.paypal.authorizationId });
      }
      log(o, { actor: "admin", kind: "paypal", message: `Sudhaar Protect pays the customer $${amount.toFixed(2)}, the full value of the item, from the Protect fund (2% + 2% of every order). Sandbox: recorded, transfer to the customer's UPI is queued.` });
    } else if (decision.action === "re_repair") {
      c.resolution = { action: "re_repair", at: now() };
      close("resolved", "Free warranty re-repair approved");
      log(o, { actor: "admin", message: "Free warranty re-repair approved. A Repair Saathi will collect the item again at no cost." });
    } else {
      c.resolution = { action: "rejected", at: now() };
      close("rejected", "Claim closed without refund");
      log(o, { actor: "admin", message: "Complaint reviewed and closed without refund." });
    }
  });
  const c = o.complaints.find((x) => x.id === complaintId);
  // A free re-repair is booked for real: a ₹0 pickup to the same karigar, no PayPal involved.
  if (c && decided && decision.action === "re_repair") {
    const rr = await createWarrantyOrder(o.id, c.id);
    await notifyOrder(rr.id, "re_repair");
  }
  if (c && decided) await announceDecision(o.id, c.id, decision.by?.id);
  return getOrder(o.id) ?? o;
}

/** The free warranty re-repair: same item, same karigar, a new pickup with new OTPs, nothing to pay. */
async function createWarrantyOrder(originalId: string, claimId: string): Promise<Order> {
  const rr = await updateDB((db) => {
    const o = db.orders.find((x) => x.id === originalId)!;
    const c = o.complaints.find((x) => x.id === claimId)!;
    const saathi = pickSaathi(db, o.customer);
    const order: Order = {
      id: id("SD"),
      kind: "single",
      createdAt: now(),
      status: "authorized",
      quoteId: o.quoteId,
      item: o.item,
      category: o.category,
      size: o.size,
      issue: `Warranty re-repair (claim ${c.id}): ${c.details.slice(0, 120)}`,
      mode: o.mode,
      karigarId: o.jobs?.[0]?.karigarId ?? o.karigarId,
      saathiId: saathi.id,
      customerId: o.customerId,
      customer: o.customer,
      distanceKm: o.distanceKm,
      repairCharge: 0,
      pickupFee: 0,
      donation: 0,
      total: 0,
      currency: "USD",
      split: { karigar: 0, saathi: 0, platform: 0, donation: 0 },
      pickupOtp: otp(),
      deliveryOtp: otp(),
      paypal: { mode: o.paypal.mode, refunds: [] },
      trackToken: crypto.randomBytes(8).toString("hex"),
      beforePhoto: o.afterPhoto ?? o.beforePhoto,
      payouts: [],
      complaints: [],
      events: [],
      bookedBy: o.bookedBy,
      pickupSlot: pickupSlots()[0],
      warrantyFor: o.id,
    };
    log(order, { status: "authorized", actor: "admin", message: `Free warranty re-repair for order ${o.id} (claim ${c.id}). Nothing to pay.` });
    db.orders.unshift(order);
    if (c.resolution) c.resolution.reRepairOrderId = order.id;
    log(o, { actor: "admin", message: `Re-repair booked as order ${order.id} (free).` });
    return order;
  });
  return rr;
}

// ---------- Price change after inspection (karigar asks, customer decides) ----------

/** Re-price the order after a karigar's price change: pickup fee and tool fund stay the same. */
function reprice(o: Order) {
  o.repairCharge = o.jobs?.length ? round2(o.jobs.reduce((sum, j) => sum + j.price, 0)) : o.repairCharge;
  // A cheaper repair leaves Sudhaar less to give away, so the coupon shrinks to fit if needed.
  if (o.discount?.coupon) o.discount.coupon.amount = round2(Math.min(o.discount.coupon.amount, Math.max(0, platformShare(o.repairCharge, o.pickupFee) - (o.discount.care ?? 0))));
  const split = computeSplit(o.repairCharge, o.pickupFee, o.donation, discountOf(o));
  o.total = split.total;
  o.split = { karigar: split.karigar, saathi: split.saathi, platform: split.platform, donation: split.donation, protect: split.protect };
  if (o.protect) o.protect.premium = split.protect;
}

export async function requestPriceChange(karigarId: string, orderId: string, input: { jobId?: string; newPrice: number; reason: string }): Promise<Order> {
  const order = await mutate(orderId, (o) => {
    if (o.priceChange && ["pending", "awaiting_payment"].includes(o.priceChange.status)) throw new FlowError("There is already a price change waiting for the customer");
    const job = input.jobId ? o.jobs?.find((j) => j.id === input.jobId) : undefined;
    if (input.jobId && (!job || job.karigarId !== karigarId)) throw new FlowError("Item not found", 404);
    if (!job && o.karigarId !== karigarId) throw new FlowError("Order not found", 404);
    const inspecting = job ? ["waiting", "repairing"].includes(job.status) && ["at_karigar", "repairing"].includes(o.status) : ["at_karigar", "repairing"].includes(o.status) || (o.mode === "home-visit" && o.status === "authorized");
    if (!inspecting) throw new FlowError("Prices can only change after inspection and before the repair is done");
    const from = job ? job.price : o.repairCharge;
    const to = round2(Number(input.newPrice));
    const reason = String(input.reason ?? "").trim().slice(0, 200);
    if (!(to >= 0.5) || to > from * 3 || to > 100) throw new FlowError("Please enter a sensible new price");
    if (to === from) throw new FlowError("That is the same price");
    if (!reason) throw new FlowError("Tell the customer why the price changed");
    o.priceChange = { jobId: job?.id, item: job?.item ?? o.item, from, to, reason, status: "pending", requestedAt: now() };
    log(o, { actor: "karigar", message: `After inspection, the karigar asked to change the price of ${o.priceChange.item} from $${from.toFixed(2)} to $${to.toFixed(2)}: "${reason}". Waiting for the customer.` });
  });
  // The customer (and a family payer) get a link to answer without logging in.
  await notifyOrder(orderId, "price_change");
  return order;
}

export async function decidePriceChange(orderId: string, approve: boolean): Promise<Order> {
  return mutate(orderId, async (o) => {
    const pc = o.priceChange;
    if (!pc || pc.status !== "pending") throw new FlowError("No price change is waiting for you");
    pc.decidedAt = now();
    if (!approve) {
      pc.status = "declined";
      log(o, { actor: "customer", message: `Customer kept the original price of $${pc.from.toFixed(2)} for ${pc.item}.` });
      return;
    }
    if (pc.to < pc.from) {
      applyPrice(o, pc);
      log(o, { actor: "customer", message: `Customer approved the lower price of $${pc.to.toFixed(2)}. ${o.rail === "razorpay" ? "The difference goes straight back to them when the payment is captured." : "PayPal will capture less than it holds."}` });
      return;
    }
    // A higher price needs a second hold for the difference, approved in PayPal like the first.
    const extra = round2(pc.to - pc.from);
    if (o.rail === "razorpay") {
      // UPI / card: the second hold is a Razorpay order the customer pays in the checkout.
      pc.topUp = { amount: extra, amountPaise: usdToPaise(extra) };
      pc.status = "awaiting_payment";
      log(o, { actor: "customer", message: `Customer approved the new price. A hold for the extra ₹${usdToPaise(extra) / 100} is ready for them to pay by UPI or card.` });
      return;
    }
    try {
      const pp = await createTopUpOrder(o, extra, pc.reason);
      pc.topUp = { amount: extra, paypalOrderId: pp.id };
      pc.status = "awaiting_payment";
      log(o, { actor: "customer", kind: "paypal", message: `Customer approved the new price. A PayPal hold for the extra $${extra.toFixed(2)} is ready for them to approve.`, ref: pp.id });
    } catch (e) {
      const d = describePayPalError(e);
      throw new FlowError(`Could not create the PayPal order for the extra amount: ${d.message}`, 502);
    }
  });
}

/** The customer approved the extra-amount PayPal order: hold it, then apply the new price. */
export async function approveTopUp(orderId: string, paypalOrderId: string): Promise<Order> {
  return mutate(orderId, async (o) => {
    const pc = o.priceChange;
    if (!pc || pc.status !== "awaiting_payment" || !pc.topUp) throw new FlowError("No extra payment is waiting");
    if (pc.topUp.paypalOrderId !== paypalOrderId) throw new FlowError("PayPal order id does not match");
    try {
      const auth = await authorizeOrder(paypalOrderId);
      pc.topUp.authorizationId = auth.authorizationId;
      applyPrice(o, pc);
      log(o, { actor: "customer", kind: "paypal", message: `Extra $${pc.topUp.amount.toFixed(2)} held by PayPal. New repair price: $${pc.to.toFixed(2)}.`, ref: auth.authorizationId });
    } catch (e) {
      const d = describePayPalError(e);
      throw new FlowError(`PayPal authorization failed: ${d.message}`, 502);
    }
  });
}

function applyPrice(o: Order, pc: NonNullable<Order["priceChange"]>) {
  pc.status = "approved";
  const job = pc.jobId ? o.jobs?.find((j) => j.id === pc.jobId) : undefined;
  if (job) job.price = pc.to;
  else o.repairCharge = pc.to;
  reprice(o);
}

// ---------- After delivery: rating and thank-you tip ----------

/** The customer rates a karigar who worked on their delivered order (once per karigar). */
export async function rateKarigar(orderId: string, input: { karigarId: string; stars: number; text?: string }): Promise<Order> {
  return mutate(orderId, (o) => {
    if (!canRate(o)) throw new FlowError("You can rate the karigar once the item is delivered");
    if (!orderKarigars(o).includes(input.karigarId)) throw new FlowError("That karigar didn't work on this order");
    if (!Number.isInteger(input.stars) || input.stars < 1 || input.stars > 5) throw new FlowError("Choose 1 to 5 stars");
    o.ratings ??= [];
    if (o.ratings.some((r) => r.karigarId === input.karigarId)) throw new FlowError("You've already rated this karigar for this order");
    const text = (input.text ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 300);
    o.ratings.push({ karigarId: input.karigarId, stars: input.stars, text, at: now() });
    log(o, { actor: "customer", message: `Rated ${readDB().karigars.find((k) => k.id === input.karigarId)?.shop ?? "the karigar"} ${input.stars}★${text ? ` and left a review` : ""}.` });
  });
}

/** Tip amounts on offer, in rupees. Fixed choices keep it simple and stop odd amounts. */
export const TIP_CHOICES_INR = [20, 50, 100];

/** Starts a thank-you tip: creates a pay-now PayPal order the customer approves in the popup. */
export async function startTip(orderId: string, input: { karigarId: string; inr: number }): Promise<Order> {
  return mutate(orderId, async (o) => {
    if (!canRate(o)) throw new FlowError("You can tip once the item is delivered");
    if (!orderKarigars(o).includes(input.karigarId)) throw new FlowError("That karigar didn't work on this order");
    if (!TIP_CHOICES_INR.includes(input.inr)) throw new FlowError("Choose one of the tip amounts");
    o.tips ??= [];
    if (o.tips.some((t) => t.karigarId === input.karigarId && t.status === "paid")) throw new FlowError("You've already tipped this karigar for this order. Thank you!");
    // Changing the amount replaces a tip that wasn't paid yet.
    o.tips = o.tips.filter((t) => !(t.karigarId === input.karigarId && t.status === "awaiting_payment"));
    const k = readDB().karigars.find((x) => x.id === input.karigarId)!;
    const amount = round2(input.inr / INR_PER_USD);
    const tipId = id("TIP");
    if (o.rail === "razorpay") {
      // UPI / card customers tip the same way they paid; the checkout creates the Razorpay order.
      o.tips.push({ id: tipId, karigarId: k.id, amount, amountPaise: input.inr * 100, status: "awaiting_payment", createdAt: now() });
      return;
    }
    try {
      const pp = await createTipOrder(o, tipId, k.shop, amount);
      o.tips.push({ id: tipId, karigarId: k.id, amount, status: "awaiting_payment", paypalOrderId: pp.id, createdAt: now() });
    } catch (e) {
      const d = describePayPalError(e);
      throw new FlowError(`PayPal could not start the tip: ${d.message}`, 502);
    }
  });
}

/** The customer approved the tip in PayPal: capture it now and pay all of it to the karigar. */
export async function approveTip(orderId: string, tipId: string, paypalOrderId: string): Promise<Order> {
  return mutate(orderId, async (o) => {
    const tip = o.tips?.find((t) => t.id === tipId);
    if (!tip || tip.status !== "awaiting_payment") throw new FlowError("No tip is waiting for payment");
    if (tip.paypalOrderId !== paypalOrderId) throw new FlowError("PayPal order id does not match");
    const k = readDB().karigars.find((x) => x.id === tip.karigarId)!;
    try {
      const cap = await captureOrder(paypalOrderId);
      tip.captureId = cap.captureId;
      tip.status = "paid";
      tip.paidAt = now();
      log(o, { actor: "customer", kind: "paypal", message: `Thank-you tip of $${tip.amount.toFixed(2)} for ${k.shop} paid with PayPal (status ${cap.status}).`, ref: cap.captureId });
    } catch (e) {
      const d = describePayPalError(e);
      throw new FlowError(`PayPal could not take the tip: ${d.message}`, 502);
    }
    // Sudhaar keeps nothing from a tip.
    try {
      const batch = await sendPayouts(o.id, [{ receiver: k.payoutEmail, amount: tip.amount, note: `A thank-you tip from your Sudhaar customer (${o.id}).`, ref: `${o.id}-${tip.id}` }], `${o.id}-${tip.id}`);
      tip.payoutBatchId = batch.batchId;
      o.payouts.push({ to: "karigar", kind: "tip", partnerId: k.id, label: k.shop, receiver: k.payoutEmail, amount: tip.amount, status: batch.status });
      log(o, { actor: "system", kind: "paypal", message: `Tip paid out in full to ${k.shop}: $${tip.amount.toFixed(2)}.`, ref: batch.batchId });
    } catch (e) {
      const d = describePayPalError(e);
      log(o, { actor: "system", kind: "error", message: `Tip payout failed, the support team will retry: ${d.message}`, ref: d.ref });
    }
  });
}

// ---------- Partner availability ----------

export async function setOnline(partnerId: string, online: boolean) {
  return updateDB((db) => {
    const offline = new Set(db.offline ?? []);
    if (online) offline.delete(partnerId);
    else offline.add(partnerId);
    db.offline = [...offline];
    return online;
  });
}

// ---------- Impact + admin ----------

export function impactStats() {
  const db = readDB();
  const done = db.orders.filter((o) => o.paypal.captureId);
  const quotes = new Map(db.quotes.map((q) => [q.id, q]));
  const items = done.flatMap((o) => (o.jobs?.length ? o.jobs.map((j) => ({ category: j.category, price: j.price, newPrice: j.newPrice })) : [{ category: o.category, price: o.repairCharge, newPrice: quotes.get(o.quoteId)?.newPrice ?? 0 }]));
  const saved = items.reduce((s, i) => s + Math.max(0, i.newPrice - i.price), 0);
  const kg = items.reduce((s, i) => s + AVG_ITEM_KG[i.category], 0);
  const karigarEarnings = done.reduce((s, o) => s + o.payouts.filter((p) => p.to === "karigar").reduce((a, p) => a + p.amount, 0), 0);
  const saathiEarnings = done.reduce((s, o) => s + o.payouts.filter((p) => p.to === "saathi").reduce((a, p) => a + p.amount, 0), 0);
  const refunds = db.orders.reduce((s, o) => s + o.paypal.refunds.reduce((a, r) => a + r.amount, 0), 0);
  const fund = done.reduce((s, o) => s + o.donation, 0);
  return {
    itemsRepaired: items.length,
    kgSaved: round2(kg),
    moneySaved: round2(saved),
    karigarEarnings: round2(karigarEarnings),
    saathiEarnings: round2(saathiEarnings),
    refunds: round2(refunds),
    toolFund: round2(fund),
    activeOrders: db.orders.filter((o) => !["paid_out", "cancelled", "awaiting_payment"].includes(o.status)).length,
  };
}

export function getOrder(orderId: string) {
  return readDB().orders.find((o) => o.id === orderId);
}
