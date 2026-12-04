# Sudhaar — Repair, don't replace

*By **Meenakshi Satpathy***

**A doorstep repair marketplace for local karigars (informal repairers), built on PayPal + AI.**
Snap a photo of something broken. AI estimates the repair cost against the price of buying new. A verified local karigar fixes it, a Repair Saathi does the pickup and delivery, and the customer's payment is **held, not taken, until the repaired item is back in their hands**. Customers in India pay with **UPI (GPay, PhonePe, Paytm), credit or debit cards, or netbanking** through Razorpay; a son or daughter abroad pays with **PayPal**. Both rails hold the money the same way. On the delivery OTP, Sudhaar captures the payment and sends a **PayPal Payouts batch** to the karigar and the Saathi, then reconciles each payout's real status. Every order ends in a **Repair Trust Receipt**: one proof trail where each step is green only when its evidence (PayPal id, OTP check, photo review) exists.

> 🌐 **Live demo:** deploy your own with [`render.yaml`](render.yaml) (link added once deployed) · 📸 **[Screenshots](docs/SCREENSHOTS.md)** · 🎤 **[Stage demo for pitches](docs/PITCH-DEMO.md)** (`/pitch`: one repair, start to finish, clicker-friendly) · 🧭 **[Demo guide: every page and feature](docs/DEMO-GUIDE.md)** (also in the app at `/guide`) · ✅ **[Test evidence](docs/TESTING.md)**

---

## Why we built this

This Diwali, Meenakshi's mother was sorting old things at home that only needed a small repair. Even though we live in a city, she struggled to find anyone to fix them. The karigars (cobblers, tailors, mixer and fan repairers) are right there in our neighbourhood, but nobody can find them online, nobody comes home to collect the items, and nobody knows what a fair price is. So people buy new and throw the old one away.

Sudhaar fixes each of those problems:

| Problem | How Sudhaar solves it |
|---|---|
| "I don't know a good repairer nearby" | Verified karigars compared side by side by price, rating, **distance** and ready time |
| "I have to carry it to a shop and go back" | **Repair Saathi** pickup and delivery (plumbers and electricians do home visits) |
| "Is it worth repairing?" | **AI Snap & Quote**: repair-cost range vs. new price, so you see the saving |
| "I'll get overcharged / I can't trust a stranger" | Price shown upfront, **the money is only held** (UPI / card via Razorpay, or PayPal) until delivery, OTP at every handover |
| "What if it breaks again?" | 15-day warranty (30 with Sudhaar Care) and **Resolve Hub**, a full claims desk built into the site: claim ids, priority with a decision deadline (SLA), photo evidence, a three-way conversation (customer, karigar, Sudhaar team), status workflow, activity log, notifications, and PayPal refunds approved by a person |
| Karigars get few customers and get paid late | Free listing, karigar keeps **88%** of the repair charge (2% insures the item), **paid right after delivery** (Razorpay Route transfer for UPI / card orders, PayPal Payouts for PayPal orders) |

## What it does (end to end)

```mermaid
sequenceDiagram
  actor C as Customer
  participant S as Sudhaar
  participant AI as Gemini (AI)
  participant PP as PayPal sandbox
  actor K as Karigar
  actor R as Repair Saathi
  C->>S: Photo + description
  S->>AI: Vision quote (item, damage, repair range, new price)
  S-->>C: Karigars ranked by price, distance, rating, ETA
  C->>S: Book
  S->>PP: Orders v2 create (intent AUTHORIZE)
  C->>PP: Approve in PayPal popup (JS SDK v6)
  S->>PP: Authorize, so funds are held, not taken
  R->>S: Pickup OTP verified
  K->>S: Repaired + after photo
  S->>AI: Before/after completion check
  R->>S: Delivery OTP verified
  S->>PP: Capture authorization
  S->>PP: Payouts v1: 88% repair to karigar, 73% pickup fee to Saathi
  S->>PP: Invoicing v2: digital bill, marked paid
  C->>S: Resolve Hub complaint (bill auto-attached)
  S->>AI: Review complaint + bill + photos
  S->>PP: Refund capture (partial/full)
```

### Repair Agent (agentic commerce)
`/agent` is a Gemini function-calling agent that **acts for the customer**: *"My mixer jar blade is loose, get it fixed under $8 by Friday."* It quotes the job (with vision if a photo is attached), picks the karigar against the budget and deadline, **books it and creates the PayPal order**, tracks status, files warranty claims and **recommends refunds, which a human on the Resolve Hub desk always approves (enforced in code: the agent cannot move money)**. It uses **PayPal Agent Toolkit** tools for PayPal lookups (orders, invoices, refunds, transactions, disputes). The customer approves every payment in the PayPal popup, so the agent can never spend money on its own.

### 🪔 Ghar Safai Mode (my favourite feature)
Born from a real Diwali cleaning at home: walk around the house and snap every broken thing (a bag zip, a chappal, the mixer). Gemini quotes each item, the best karigar is picked for each, **one Repair Saathi collects everything in one trip** (cheaper than separate pickups), and the customer makes **one PayPal payment**. On delivery PayPal captures it once and **Payouts splits it to every karigar for their own items** plus the Saathi. Each karigar repairs only their items in the Karigar app, with an AI photo check per item.

### 💞 Family Pay
Many parents live alone while their children work in other cities. A parent books the repair (even by voice), picks *Someone else pays*, and shares a WhatsApp link. The son or daughter opens `/pay/<order>` and **approves the PayPal payment from their own account**. The money is still only held until the item is back home.

### Built for real people
- **8 languages**: English, हिंदी, বাংলা, मराठी, తెలుగు, தமிழ், ଓଡ଼ିଆ and ಕನ್ನಡ, switchable from the language picker on every screen: booking, tracking, OTPs, Resolve Hub, the Family Pay link, the join forms and the Karigar and Saathi apps. Each script uses its own Noto font. The translations are new, so the picker invites people to report anything that reads oddly.
- **Talk to Sudhaar**: speak in the app's language (browser speech recognition in hi-IN, ta-IN, bn-IN …; support depends on the browser and device), and the agent replies in that language and **reads its replies aloud**, for elderly users and karigars who don't type.
- **Prices in rupees**, with the exact USD amount PayPal handles shown under each total.
- **Installable on a phone** (add to home screen) with a bilingual offline page and an offline banner for weak networks.
- **Join as a karigar or a Repair Saathi**: repairers and pickup partners (students, local volunteers) apply from the customer app in their own language. The team checks ID in person (no ID numbers collected), then visits the karigar's shop and gives a trial repair, or trains the Saathi and does a trial trip. On approval, the new partner gets their own login PIN.
- **Pick a pickup time**: customers choose when the Saathi comes (e.g. *Today, 5–7 pm*); the Saathi sees it on their trip and plumbers or electricians see their visit time.
- **Rate, review and tip after delivery**: customers rate each karigar and can leave a review marked *Verified repair*. Ratings, job counts and reviews update for real; a new karigar shows "New" until someone rates them. An optional thank-you tip (₹20, ₹50 or ₹100) is paid through PayPal, and **all of it** goes to the karigar.
- **Book again**: one tap on a past repair starts a new quote with the same karigar.
- **Fix-or-Replace meter**: shows how much of the new price a repair saves.
- **Item Passport**: every repaired item gets a "second life" card with money saved and waste avoided.
- **Karigar profiles** (craft, years of experience, languages, reviews, price list) and a **real OpenStreetMap map** with the customer's home, karigar pins and the Saathi moving along the route. Customers can share their **live location** at sign-up or from Profile, and distances and pickup fees are measured from there.
- Warm, hand-drawn **doodle illustrations** with a light **three.js** scene, designed for everyday phones.
- **One website for everyone.** Customers get Home · My Repairs · Resolve Hub · Talk · Care. Karigars, Saathis and the Sudhaar team use the same site: their dashboards sit behind a partner login (the **Partners** menu), the menu changes to their role once they log in, and every API enforces the same rules. Each partner sees only their own work:
  - **Karigar app**: a desktop dashboard with earnings, this week, tips and rating; a **job board by stage** (coming to you → on your bench → ready to go back); inspect and start, **ask the customer to approve a new price** when the damage turns out bigger, after photo and AI check; a 7-day payouts chart; **verified reviews**; **My shop** to edit the rate card, bio and turnaround; earnings with a **"Check payout status with PayPal"** button (Payouts API); online/offline switch.
  - **Saathi app**: trips with OTP handovers, a **numbered route map** with directions, **live location sharing** (GPS or a labelled demo ride), earnings with the PayPal payout check, km ridden, a handover checklist, and a profile (area, vehicle used for ETAs).
  - **Admin console**: an **overview of where the money is** (held, captured, paid out, refunded, tips, discounts, Care billing) with every PayPal API in use and the latest PayPal calls; a **PayPal activity** log; orders, payouts, customers, karigars and Saathis (AG Grid); Resolve Hub refunds; Photo checks; partner applications; **coupons**; **Sudhaar Care members**; the **live Saathi fleet** map; webhooks; and the system check.
- **Profile**: edit your name, saved location, Sudhaar Care, PayPal payments and invoices, your impact, language and voice, and change your PIN (stored only as a hash).
- **A demo guide inside the app** (`/guide`, linked from the bar at the top and the footer): one-tap logins for all four roles, the whole journey step by step, and every page with what to try and the APIs behind it.

### 📦 Shiprocket-style live tracking
Every booking gets a tracking number and a **shareable tracking link** (`/track/<order>?t=…`) that a son or daughter can open without logging in. It shows a step-by-step timeline with times, the karigar shop, the Saathi and **the Saathi's live position with an ETA**. The Saathi app shares the phone's GPS while riding (or a clearly labelled **demo ride** so judges can watch it from a desk), and the ETA uses the Saathi's vehicle (walk, bicycle, scooter, motorbike). The page never shows OTPs, prices or the exact home address. The Saathi app plans the day as a **numbered route** (nearest stop first) on the map, with directions for each stop, and the admin console shows the **live fleet**.

### 💳 Sudhaar Care (PayPal Subscriptions)
A monthly plan (₹169, billed $1.99/month by PayPal in the sandbox) for homes that repair often: **free doorstep pickup on every repair** and a **30-day warranty** instead of 15 days. It uses the PayPal **Catalog Products → Billing Plans → Subscriptions** APIs: the customer approves on PayPal, comes back to Sudhaar, and the server **asks PayPal for the subscription status** before switching Care on (it never trusts the return link alone). Cancelling calls the Subscriptions cancel API, and **webhooks** (`BILLING.SUBSCRIPTION.*`, `PAYMENT.SALE.COMPLETED`) keep the membership in step. Members' bookings show the pickup fee as a PayPal **discount line**; Sudhaar still pays the Saathi their full share.

### 🎟️ Coupons
Codes such as `FIRSTFIX` (₹50 off a first repair), `DIWALI25` (₹25 off above ₹200) and `GHARSAFAI` (15% off baskets). Every code is checked on the server (first order only, baskets only, minimum order, once per customer, usage limit, expiry) when it's applied **and again when booking**. The discount comes out of **Sudhaar's own share** and is capped by it, so **the karigar and Saathi are always paid in full**; it reaches PayPal as `breakdown.discount` on the order and `invoice_discount` on the invoice. The admin console creates codes, switches them off and shows how often each was used.

### 📞 Phone line on Bolna (for people without a smartphone)
> **Status:** built and tested against Bolna's API, but **not switched on in the hosted demo** (it needs a paid Bolna phone number). The website hides the number and the "Call me" button until it is configured. Setup: [docs/BOLNA.md](docs/BOLNA.md).

A Hindi voice agent on [Bolna](https://www.bolna.ai) answers a phone number. It recognises returning callers by their number, quotes a repair with Gemini, books a pickup slot, tells callers where their repair is, cancels before pickup (voiding the PayPal hold) and files warranty claims into Resolve Hub. It does all of this through Sudhaar's own `/api/voice/*` functions, which are protected by a shared secret.

Bolna is used as a **voice layer on the whole repair**, in both directions. Inbound, the agent quotes, books, tracks, cancels, files claims, texts a forgotten OTP and hands callers to a person. Outbound, a background conductor has the same agent **call the family payer** when a phone booking isn't paid after 2 hours and **call the phone customer** before the pickup, alongside SMS reminders, expiry notices and job texts to the karigar and Saathi. The admin sees every call (transcripts), text and callback request per customer in **Admin → Phone line → Customer timeline**.

Payment never happens on the call. Each phone booking creates a PayPal order and a **Family Pay link**, which is **texted to the payer's mobile** (the caller's son or daughter, or the caller). Callers without a smartphone get their **pickup and delivery OTPs by SMS**, can answer a karigar's price change from the SMS link, hear the team's questions on their claim when they call, and can ask for a forgotten OTP to be texted again. A new caller also gets an account with a PIN, read out once, so they can use the website later. The agent never reads OTPs aloud. Customers can also press **"Ask Sudhaar to call me"** on the website, which uses Bolna's outbound call API. Bolna's post-call webhook logs each call (summary and transcript) in **Admin → Phone line**, where the team can send pay links. Setup: **[docs/BOLNA.md](docs/BOLNA.md)**; agent prompt and functions: [`bolna/`](bolna).

### 🧾 Fair price changes
A karigar sometimes finds more damage after opening the item. They can't just charge more: they send a new price with a reason, the customer approves or declines it in the app, and an increase is paid as a **second PayPal authorization** for only the difference. The repair can't be marked done while a price change is waiting. On delivery both holds are captured, and a later refund is split across both captures.

### 🇮🇳 UPI, cards and netbanking (Razorpay)
Most customers in India pay by UPI, so the booking page opens on **UPI · GPay · Cards**, with **PayPal (from abroad)** one tap away for family paying from another country.

- **Same promise, local rail:** the Razorpay order uses **manual capture**, so a successful UPI or card payment is only *authorized* (held). Sudhaar **captures it on the delivery OTP**, exactly like the PayPal authorization. If the final price came out lower, the difference is refunded straight after capture. Cancelling before pickup simply never captures, and Razorpay releases the hold automatically.
- **Never trusts the browser:** the checkout's HMAC signature is checked with the secret key, then the payment is fetched from Razorpay and must belong to this booking's Razorpay order, match the rupee bill to the paisa and be `authorized`. A forged or replayed payment is rejected.
- **The split:** after capture, **Razorpay Route** transfers the karigar's 88% and the Saathi's 73% of the pickup fee to their linked accounts. Ghar Safai baskets pay each karigar for their own items.
- **Price changes, tips and refunds** stay on the rail the customer chose: a higher price is a second UPI / card hold, a ₹50 tip goes in full to the karigar by Route, and Resolve Hub refunds go back through Razorpay.
- **Tab closed mid-payment?** The `payment.authorized` webhook (signature-checked, processed once per event id) completes the booking anyway.
- **Rupees end to end:** Razorpay charges the exact rupee bill the customer sees (each line rounded the way the bill shows it).
- Without Razorpay test keys, a clearly labelled stand-in sheet lets you pick **UPI (GPay)**, **Debit / credit card** or **Netbanking**, and the whole flow runs simulated.

## How PayPal is used

All calls go to the PayPal **sandbox**. Every PayPal id appears on the order page and in the admin grid, so you can verify each one in the sandbox dashboard.

| PayPal capability | Where | What Sudhaar does with it |
|---|---|---|
| **JavaScript SDK v6** (`paypal-payments`, `<paypal-button>`) | [`components/PayPalCheckout.tsx`](components/PayPalCheckout.tsx) | Checkout popup on the order page and inside the agent chat |
| **Orders v2, intent `AUTHORIZE`** | [`lib/paypal.ts`](lib/paypal.ts) `createAuthorizeOrder`, `authorizeOrder` | Holds the customer's money at booking, works like escrow. Coupons and Sudhaar Care are sent as `amount.breakdown.discount` against itemised lines |
| **Second authorization for a price increase** | `createTopUpOrder` | If the customer approves a karigar's higher price, only the difference is authorized as its own PayPal order and captured with the first |
| **Payments v2 capture / void** | `captureAuthorization`, `voidAuthorization` | Captures only after the delivery OTP; voids if the customer cancels before pickup |
| **Orders v2, intent `CAPTURE`** | `createTipOrder`, `captureOrder` | Thank-you tips are paid immediately (no hold), then paid out in full to the karigar in their own Payouts batch |
| **Payouts v1** | `sendPayouts`, `getPayoutBatch` | Instant split to the karigar(s) and the Saathi the moment the job is confirmed. A Ghar Safai basket pays several karigars from one payment. Partners press *Check payout status with PayPal* to refresh each batch's status |
| **Invoicing v2** | `createPaidInvoice` | Generates, sends and marks paid a PayPal invoice (with `invoice_discount` for coupons / Care): the "digital bill" used by Resolve Hub |
| **Catalog Products + Billing Plans v1** | `createCareProduct`, `createCarePlan` | Creates the Sudhaar Care product and monthly plan the first time anyone subscribes |
| **Subscriptions v1** | `createSubscription`, `getSubscription`, `cancelSubscription` ([`lib/care.ts`](lib/care.ts)) | Customer approves on PayPal; Sudhaar confirms the status with PayPal before activating; cancel from the app |
| **Refunds (Payments v2)** | `refundCapture` | Partial or full refunds from Resolve Hub (always approved by a person on the support desk), split across both captures when there was a price increase |
| **Webhooks** | [`app/api/paypal/webhook/route.ts`](app/api/paypal/webhook/route.ts) | Verifies signatures (`verify-webhook-signature`), logs events on the order, and (only when verified) updates Sudhaar Care from `BILLING.SUBSCRIPTION.*` and `PAYMENT.SALE.COMPLETED` |
| **Reauthorize (Payments v2)** | `reauthorizeAuthorization` | A hold older than PayPal's 3-day honor period is renewed once automatically, so long repairs can still be captured |
| **PayPal Agent Toolkit** | [`lib/agent.ts`](lib/agent.ts) | `get_order`, `get_invoice`, `list_invoices`, `get_refund`, `list_transactions`, `list_disputes` as agent tools |

## How Razorpay is used (India)

All calls use Razorpay **test mode** (keys starting `rzp_test_`; live keys are refused). Amounts are in paise.

| Razorpay capability | Where | What Sudhaar does with it |
|---|---|---|
| **Checkout.js** (UPI intent / collect, cards, netbanking) | [`components/RazorpayCheckout.tsx`](components/RazorpayCheckout.tsx) | The payment sheet on the order page and the Family Pay page, also for top-ups and tips |
| **Orders API, `payment.capture: manual`** | [`lib/razorpay.ts`](lib/razorpay.ts) `createRazorpayOrder` | Holds the customer's money at booking, like PayPal AUTHORIZE |
| **Signature check + Payments fetch** | `checkoutSignatureValid`, `fetchPayment` | Proves the payment is real, for this order, for this amount, and held |
| **Payments capture** | `capturePayment` | Only after the delivery OTP |
| **Refunds** | `refundPayment` | Lower final price, and Resolve Hub refunds (approved by a person) |
| **Route transfers** | `transferSplit`, `getTransfer` | Karigar and Saathi shares, and tips, to their linked accounts; partners can refresh the status |
| **Webhooks** | [`app/api/razorpay/webhook/route.ts`](app/api/razorpay/webhook/route.ts) | HMAC-verified, idempotent; completes a booking if the customer closed the tab after paying; keeps transfer statuses in step |

## How AI is used in the product

Google **Gemini** (`gemini-flash-latest` by default, via Google's official `@google/genai` SDK) with JSON-schema structured outputs and function calling ([`lib/llm.ts`](lib/llm.ts), [`lib/ai.ts`](lib/ai.ts)). A free API key from Google AI Studio is enough to run it:

1. **Snap & Quote**: vision → item, category, size, damage, repair price range, new price, turnaround, confidence.
2. **Completion check**: compares before/after photos **before the PayPal capture is allowed**. If the AI rejects a repair or is unavailable, the money stays held and the photos go to a person in **Admin console → Photo checks**. An error never releases a payment.
3. **Resolve Hub review**: reads the complaint, the PayPal invoice data and the photos, then recommends re-repair, partial refund or full refund under the warranty policy.
4. **Repair Agent**: multi-step tool use that books and pays (see above).

Without a `GEMINI_API_KEY`, features 1–3 fall back to a deterministic estimator that is clearly labelled "Simulated" in the UI. The agent needs a key. If Gemini is busy or over its usage limit, quotes fall back to the price table, photo checks go to a person, and the agent asks the customer to try again in a minute.

## Who built it

Built by **Meenakshi Satpathy**: the idea (from a real problem at home), research, product design, development, payments integration and testing.

**Built with:** Next.js and TypeScript, Razorpay (Orders with manual capture, Checkout, Refunds, Route, Webhooks), PayPal (Orders v2 authorize/capture, Payouts, Invoicing, Refunds, Subscriptions, Agent Toolkit), Google Gemini (vision quotes, photo checks, Repair Agent, text-to-speech), AG Grid, Leaflet/OpenStreetMap, Upstash Redis, Render.

## Design decisions (and why)

| Decision | Why |
|---|---|
| **Money is only held** (PayPal AUTHORIZE) until the delivery OTP | The customer's item leaves their home. They shouldn't pay for something they haven't got back, and the karigar shouldn't work for money that isn't there. Holding solves both. |
| **OTPs are never spoken on a call**, only texted to the registered number | Caller ID can be faked. Anyone who calls "as Kamla" could otherwise collect her item. A text only reaches the real phone. |
| **A person decides every refund**; Gemini only suggests | AI is good at reading a bill and photos, but taking money back from a karigar is a judgement about a person's livelihood. |
| **The family pays, the elder books** (Family Pay link by SMS) | In India the person who needs the repair and the person with a PayPal account are often different people in different cities. |
| **Voice first, app optional** | The people who repair most (older people, small towns) are the least likely to install an app. A phone call works on any phone. |
| **Street karigars, not our own staff** | They already have the skill and the shop; what they lack is customers and safe digital payment. Karigars keep 88% of the repair price. |
| **The karigar and Saathi get jobs by SMS** | They often don't watch an app either, so the voice-and-SMS layer serves both sides of the market. |

## Unit economics (one mixer repair, from the live pricing rules)

| | ₹ |
|---|---|
| Customer pays: repair ₹383 + pickup ₹85 | **468** |
| Karigar (88% of the repair) | 337 |
| Repair Saathi (73% of the pickup fee) | 62 |
| Sudhaar Protect item insurance (2% of repair + 2% of pickup) | 9 |
| **Sudhaar keeps** (10% of repair + 25% of pickup) | **60** |
| Phone-line cost for a phone booking: about 3 min of Bolna at $0.06/min (Bolna dashboard) | ≈ 15 |
| SMS: about 5 texts per order (pay link, OTPs, delivery). Twilio's India rate is per segment and must be checked in the Twilio console; an Indian DLT SMS provider is usually cheaper | a few ₹ to ≈ 30 |
| PayPal fees | per PayPal's rate for the market |

So a website booking keeps roughly ₹60, and a phone booking still covers its call and texts. Ghar Safai baskets (several items, one pickup) and Sudhaar Care (a monthly subscription) raise the margin per trip. These are prototype prices in the PayPal sandbox (USD shown as ₹ at 85).

## Sponsor tools

- **AG Grid**: the Admin console at `/admin` (partner side) (orders, payouts, karigars, PayPal webhooks) with sorting, filtering and pagination.
- **Render**: one-click deploy via [`render.yaml`](render.yaml).
- **Postman**: [`postman/Sudhaar.postman_collection.json`](postman/Sudhaar.postman_collection.json) drives the whole flow through the API.

## Trust and safety

| Guarantee | Where it is enforced |
|---|---|
| **Repair Trust Receipt**: AI quote → payment hold → pickup OTP → photo review → delivery OTP → capture → payouts, each with its PayPal reference. No false greens: a step is green only when its evidence exists | `components/TrustReceipt.tsx` (order page) |
| AI unavailable or unsure **never** auto-approves a repair: the payment stays held and a human reviewer compares the photos | `lib/ai.ts` `checkCompletion()`, admin review in `lib/orders.ts` |
| OTPs never appear in activity logs; partner and public views scrub any code from event text; SMS logs mask codes | `lib/orders.ts`, `lib/privacy.ts` `orderFor()`, `lib/sms.ts` |
| Repair photos are private: sign-in required (or the anonymous visitor who uploaded it), 128-bit opaque ids, file signature check, `private` cache + `nosniff` | `app/api/uploads/*` |
| Every refund is decided by a person; the AI agent can only recommend | `lib/agent.ts` (`issue_refund` always escalates) |
| The agent's PayPal Toolkit is limited to single-record lookups, and every id is checked against the customer's own orders before PayPal is called | `lib/agent.ts` `assertOwnPayPalArgs()` |
| PayPal webhooks: unsigned events never change data; a repeated event id is processed once | `app/api/paypal/webhook` |
| Phone cancellations need the caller's 4-digit PIN, not just caller ID | `lib/voice.ts` `voiceCancel()` |
| Gemini overload/timeouts switch to a lighter model for 5 minutes, so demos never hang | `lib/llm.ts` |
| Quotes, agent replies and **spoken replies in all 8 languages** (browser voice, else Gemini TTS) | `lib/ai.ts`, `app/api/tts`, `components/voice.ts` |
| **OTP guessing is stopped**: after 5 wrong tries the code is replaced, the customer is texted the new one and the handover pauses for 15 minutes (a 4-digit code can't be brute-forced) | `lib/orders.ts` `advance()` |
| **No silent failures in settlement**: a capture, payout or transfer that fails at delivery is retried by the background conductor (up to 5 times), then flagged for the team | `lib/orders.ts` `retrySettlements()`, `lib/symphony.ts` |
| **Long repairs keep their hold**: PayPal holds older than 3 days are reauthorized once | `lib/orders.ts` `renewOldHolds()` |
| **One-time coupons can't be used twice** by paying two unpaid bookings: the code is checked again at the moment of payment | `lib/orders.ts` `assertCouponStillValid()` |
| UPI / card payments are verified with Razorpay's signature **and** a server-side fetch (order, amount, status) before anything is held | `lib/orders.ts` `approveRazorpay()` |
| Capture only after delivery OTP; payouts only after capture; payout status reconciled from PayPal (`SUCCESS`/`PENDING`/`FAILED`), not assumed | `lib/orders.ts`, `app/api/partner/payouts` |
| One-tap judge logins are a **sandbox-only** convenience (synthetic data, test money). `DEMO_ADMIN=off` disables demo admin, `ALLOW_RESET=off` disables reset; reset is rate-limited | `app/api/auth/demo`, `app/api/reset` |

**Payments wording:** PayPal Orders v2 `intent=AUTHORIZE` and Razorpay manual capture are authorizations, not regulated escrow. Everything runs in the **PayPal sandbox (USD test money)**. INR amounts in the UI use a fixed, labelled demo rate (`INR_PER_USD=85`), not live FX. PayPal does not offer domestic payments inside India, so domestic orders run on **Razorpay (UPI, cards, netbanking, in rupees)** and PayPal covers cross-border (diaspora Family Pay) payments.

## Known limitations

- The phone line (Bolna) needs a Bolna account and number; without them the site hides it.
- PayPal holds are renewed once after 3 days (reauthorize). Razorpay releases an uncaptured hold after `RAZORPAY_HOLD_MINUTES` (default 5 days), so a repair longer than that would need the customer to pay again.
- The Razorpay rail is tested end to end in simulation (`npm run test:india`); run it once with real `rzp_test_` keys before showing it live. Route transfers need Route enabled on the Razorpay account and linked accounts for the partners.
- A photo can screen evidence but cannot prove an internal electrical or mechanical repair, so a human stays in the loop.
- JSON-file storage (with Upstash snapshot so data survives restarts) is for the demo. **Planned:** PostgreSQL with transactional settlement and a PayPal reconciliation job for production.

## Testing instructions

**Hosted demo:** open the *Website* link in this repository's About section. It runs against the PayPal sandbox. Log in to PayPal with the sandbox buyer account shown **right under the PayPal button**. It's a PayPal sandbox account with test money only. On the free hosting plan, the first load can take about a minute while the server wakes up.

**Fastest way in:** open **`/guide`** in the app (the green bar at the top links to it). It has one-tap logins for the customer, Saathi, karigar and admin, the whole journey step by step, and a table of every page. The full written version is **[docs/DEMO-GUIDE.md](docs/DEMO-GUIDE.md)**.

**Demo logins** (each role sees only its own app and data; real users sign up with their own phone + PIN):

| Role | Where | Phone | PIN | One tap |
|---|---|---|---|---|
| Customer (Anita) | any "Log in" | 9999999999 | 1234 | **Try the demo account** |
| Karigar | `/partner` | 9000000003 (Mohan) | 1111 | **Karigar** demo button: opens the karigar of the latest booking |
| Other sample karigars | `/partner` | 9000000001 … 9000000008 | 1111 | |
| Saathi (Vikas / Pooja) | `/partner` | 9100000001 / 9100000002 | 2222 | **Saathi** demo button: opens the Saathi of the latest booking |
| Admin | `/partner` | 9000000000 | 2026 | **Admin** demo button |

The demo buttons open the karigar and Saathi of the most recent booking that's waiting on them, so you always land on your own test order.

1. **Home** → tap a category (e.g. *Mixer & fan*), type or **speak** the problem (🎤) or upload a photo → **Get AI quote** → see the **Fix-or-Replace meter**. Use the **language picker** (EN ▾) at the top at any point to switch the whole app, e.g. to हिंदी or தமிழ்.
2. **Choose your karigar** (list or map) → **Book & pay with PayPal** → pay with the sandbox buyer. The status becomes **"Paid · on hold"** (authorization id shown) and live tracking starts.
3. In another browser (or a private window, so both logins stay active) open **`/partner`** and log in as the **Saathi** → enter the **pickup OTP** the customer reads out from their order page (Saathis never receive OTPs) → *Handed to karigar*.
4. **Karigar app** (`/partner`, Karigar demo button) → *Inspect & start repair* → optionally **Change price after inspection** with a reason (*Ask the customer*); the customer approves it on their order page and pays the difference in a second PayPal popup → upload an after photo → **Mark repaired** (the AI completion check runs). If the AI rejects the photo or is unavailable, the money stays held and the repair appears in **Admin console → Photo checks** for a person to approve or send back.
5. **Saathi app** → *Collect from karigar & go* → enter the **delivery OTP** → PayPal **captures**, sends **payouts** and issues the **invoice**. The order page shows the ids and an **Item Passport**.
6. **Resolve Hub** (top menu, or *Report an issue* on the order page) → pick the repair → a 3-step claim form: *what went wrong* (sets the priority and decision deadline) → *details and up to 5 photos* → *review and submit* (the PayPal invoice is attached). You land on the claim page `/resolve/RH-…`: status, stage stepper (Submitted → AI review → Investigation → Decision → Closed), SLA countdown, Gemini's suggestion, a **conversation** with the Sudhaar team and the karigar, photo evidence and the activity log. As admin, open the claim (bell icon or **Admin console → Resolve Hub**): assign it, change priority, ask the customer or karigar a question, then decide: **PayPal refund**, **free re-repair** or **close with a reason**. The customer gets a notification and sees the PayPal refund id.
7. **Ghar Safai Mode** (home page banner) → add 2–3 items (e.g. *school bag zip*, *chappal sole*, *mixer blade*) → see the one-trip saving → **Review & pay once**. Optionally tick **Someone else pays**, enter a name and open the shared `/pay/…` link to pay as the family member. In the Karigar app, switch between karigars to repair each one's items; after delivery the order shows **one capture and one payout per karigar**.
8. **Talk** tab → tap the mic or type "My school bag zip broke. Get it fixed under ₹400." → approve the PayPal payment inside the chat. Replies are read aloud.
9. **Admin console** (partner side) → AG Grid views of **orders, customers, karigars, Saathis, payouts and PayPal webhooks**, plus the **Resolve Hub claims desk** (report tiles: open, past SLA, resolution rate, average time to decide, refunded; filters; CSV export; quick AI-backed decisions), the **Photo checks** queue for repairs the AI could not pass, and **Applications** from new karigars. *Reset demo data* clears orders.
10. **Join as a karigar** (banner at the bottom of the home page, or `/join`) → apply → in **Admin console → Applications** tick the three KYC checks → **Approve and list karigar**, which shows the new karigar's login PIN → the new karigar appears in quotes with a **"New"** badge instead of a made-up rating and can log in at `/partner`. **Become a Repair Saathi** (`/join?as=saathi`) works the same way, with ID, training and trial-trip checks.
11. **After delivery** (order page): rate the karigar and leave a review, which appears on their profile as *Verified repair*. Tip ₹50 and pay it in the PayPal popup: the karigar's Earnings tab shows it, marked *Tip*. Tap **Book again** to start a new quote with the same karigar.
12. **Pickup time**: on the last booking step, choose when the Saathi comes; the Saathi app shows it on the trip.
13. **Live tracking**: on an order that's been paid, copy the **tracking link** and open it in another window. In the **Saathi app** press **Demo ride** (or **Share GPS** on a phone): the customer's order page and the tracking link show the Saathi moving with an ETA, and **Admin → Live fleet** shows them on the map. The Saathi's **Route map** tab numbers the day's stops.
14. **Coupons**: on the last booking step tap `FIRSTFIX` (or type a code). The bill and the PayPal order show the discount; try it again on a second booking to see it refused. In **Admin → Coupons**, create a new code or switch one off.
15. **Sudhaar Care**: open **Care** in the top menu → **Subscribe with PayPal** → approve with the sandbox buyer → you return to Sudhaar as a member. Your next booking shows *Sudhaar Care: free pickup* as a discount; **Admin → Sudhaar Care** lists members. Cancel from the Care page.
16. **Your location**: sign up with **Use my current location** (or set it later in **Profile**). The map, distances and pickup fees then start from your home. The sample karigars are placed around you, keeping their real distances, so the demo works wherever you are.

## Run it locally

Requirements: Node 20+.

```bash
git clone https://github.com/meenakshisatpathy20-del/sudhaar-iim-calcutta.git
cd sudhaar-iim-calcutta
npm install
cp .env.example .env      # fill in the values below
npm run smoke:paypal      # optional: checks your PayPal sandbox credentials
npm run dev               # http://localhost:3000
npm run test:flow -- http://localhost:3000    # PayPal lifecycle + security checks
npm run test:india -- http://localhost:3000   # UPI / card lifecycle, OTP lock, refunds, tips
```

The app also runs with an **empty `.env`**: PayPal and AI calls are then simulated and the header shows yellow "Simulated" badges. Add sandbox keys so the real PayPal flow runs.

### PayPal sandbox setup (5 minutes)
1. [developer.paypal.com](https://developer.paypal.com/) → **Apps & Credentials** → *Sandbox* → **Create App**. Copy the Client ID and Secret into `PAYPAL_CLIENT_ID` / `PAYPAL_CLIENT_SECRET`.
2. In the app's features, make sure **Payouts** and **Invoicing** are enabled.
3. **Sandbox → Accounts**: create two *Personal* accounts for the karigar and the Saathi. Put their emails in `PAYPAL_KARIGAR_EMAIL` / `PAYPAL_SAATHI_EMAIL`. Use the default sandbox *Personal* account as the buyer (`PAYPAL_CUSTOMER_EMAIL`).
4. Optional: add a webhook pointing to `https://<your-host>/api/paypal/webhook` and put its id in `PAYPAL_WEBHOOK_ID`.

### Razorpay test-mode setup (UPI, cards, netbanking)
1. [dashboard.razorpay.com](https://dashboard.razorpay.com/) → switch to **Test mode** → **Account & Settings → API keys** → generate a key. Put them in `RAZORPAY_KEY_ID` (`rzp_test_…`) and `RAZORPAY_KEY_SECRET`.
2. Optional: **Webhooks** → add `https://<your-host>/api/razorpay/webhook` with `payment.authorized`, `payment.captured`, `refund.processed`, `transfer.processed`; put its secret in `RAZORPAY_WEBHOOK_SECRET`.
3. Optional (the split): enable **Route**, create two linked accounts and put their ids in `RAZORPAY_KARIGAR_ACCOUNT` / `RAZORPAY_SAATHI_ACCOUNT`. Without them transfers are recorded as simulated.
4. Test payments: UPI ID `success@razorpay`, or card `4111 1111 1111 1111` with any future expiry and CVV.

### Environment variables
| Variable | Required | Purpose |
|---|---|---|
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` | for real PayPal | Sandbox REST app credentials |
| `PAYPAL_KARIGAR_EMAIL`, `PAYPAL_SAATHI_EMAIL` | for real payouts | Sandbox personal accounts that receive payouts |
| `PAYPAL_CUSTOMER_EMAIL` | optional | Invoice recipient fallback |
| `PAYPAL_WEBHOOK_ID` | optional | Enables webhook signature verification |
| `PAYPAL_DEMO_BUYER_EMAIL`, `PAYPAL_DEMO_BUYER_PASSWORD` | optional | A sandbox buyer login (test money) shown under the PayPal button for testers |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | for real UPI / cards | Razorpay **test** keys (`rzp_test_…`); live keys are refused |
| `RAZORPAY_WEBHOOK_SECRET` | optional | Verifies Razorpay webhooks |
| `RAZORPAY_KARIGAR_ACCOUNT`, `RAZORPAY_SAATHI_ACCOUNT` | optional | Route linked accounts (`acc_…`) that receive the split |
| `RAZORPAY_HOLD_MINUTES` | optional | How long Razorpay keeps an uncaptured payment (default 7200 = 5 days) |
| `GEMINI_API_KEY` | for real AI + agent | Gemini API key from [Google AI Studio](https://aistudio.google.com/) (free tier available) |
| `AI_MODEL` | optional | Defaults to `gemini-flash-latest` |
| `SESSION_SECRET` | recommended in production | Signs login cookies. Render generates it (see `render.yaml`); locally a random one is saved in `DATA_DIR` |
| `DEMO_CENTER_LAT/LNG`, `DATA_DIR` | optional | Demo location and data folder |

## Project structure

```
app/(customer)/     Customer app: home, fix flow, ghar-safai (basket), orders/[id] tracking, repairs, talk (agent), care (subscription), guide (demo guide), profile, karigars/[id], login, join (karigar and Saathi onboarding)
app/pay/[id]        Family Pay page the family member opens to pay with PayPal
app/track/[id]      Public, token-protected tracking page (timeline, live Saathi, ETA)
app/api/voice/      Bolna phone line functions (caller, quote, book, status, cancel, complaint, webhook, callback)
app/(partner)/      Partner side (phone + PIN login per role): karigar app, saathi app, admin console (AG Grid)
app/api/            auth, me, quote, baskets, orders (+approve/action/price/price-decision/complaint/resolve/review/rate/tip), partner (me/online/location/profile/payouts), track, care (+return), coupons, applications, agent, karigars, admin, uploads, paypal/webhook
components/         UI (shadcn/ui components, doodles, three.js hero, PayPal SDK v6 checkout, voice, map, Family Pay, Fix-or-Replace meter…)
lib/
  razorpay.ts       Razorpay client (Orders with manual capture, payment fetch/capture/refund, Route transfers, webhook signature)
  paypal.ts         PayPal REST client (Orders, Payments, Payouts, Invoicing, Catalog Products, Billing Plans, Subscriptions, Webhooks)
  care.ts           Sudhaar Care: plan setup, subscribe, confirm with PayPal, cancel, webhook updates
  coupons.ts        Coupon rules, capped at Sudhaar's share
  tracking.ts       Tracking timeline, the Saathi's live location and ETA
  voice.ts          Bolna phone line: caller lookup, quote, book, status, cancel, claim, call log
  bolna.ts          Bolna outbound call API ("Call me")
bolna/              Phone agent prompt and custom function definitions for Bolna
  llm.ts            Gemini client and structured outputs
  ai.ts             Gemini: quote, completion check, complaint review
  agent.ts          Repair Agent (Gemini function calling + PayPal Agent Toolkit)
  orders.ts         Order state machine, OTP checks, price changes, settlement, Resolve Hub, photo-check review
  claims.ts         Resolve Hub desk: conversation, evidence, status, assignment, notifications, reports
  claims-shared.ts  Claim statuses, priorities, SLA hours and stages (used by server and pages)
  auth.ts / pin.ts  Phone + PIN accounts, scrypt hashes, signed session cookies, lockout
  access.ts         Who may see and act on which order
  onboarding.ts     Karigar and Saathi applications and checks
  privacy.ts        What each role's APIs may show (no OTPs for partners, no payout emails, masked contacts)
  geo.ts            Customer location and placing the sample neighbourhood around it
  pricing.ts        Rate card (distance × size), split, haversine
  i18n.ts, locales/ Strings in 8 languages (English and Hindi in i18n.ts, the rest in locales/)
  db.ts / seed.ts   JSON-file store with seeded demo karigars
postman/            Postman collection for the full flow
scripts/            PayPal sandbox smoke test
```

## From prototype to startup

Sudhaar works end to end today as a demo on Razorpay test mode and the PayPal sandbox. This is our plan to make it work for millions of households, and the facts it rests on.

**Why now**
- The world generated a record **62 million tonnes of e-waste in 2022**, and only **22.3%** was documented as properly collected and recycled ([UN Global E-waste Monitor 2024](https://unitar.org/about/news-stories/press/global-e-waste-monitor-2024-electronic-waste-rising-five-times-faster-documented-e-waste-recycling)). Mixers, fans, phones and chargers are a big part of what Sudhaar repairs.
- India's Department of Consumer Affairs launched a national **Right to Repair portal** in 2022 to push repair over replacement ([ThePrint](https://theprint.in/india/govt-launches-right-to-repair-portal-to-promote-circular-economy-reduce-e-waste/1993903/)).
- Every Indian neighbourhood already has skilled cobblers, tailors and appliance repairers. What's missing is **trust, pickup and fair, on-time payment**, which is exactly what Sudhaar adds.

**How the money works (from the code, not a projection)**
- Karigar keeps **88% of the repair**, the Saathi keeps **73% of the pickup fee**, 2% + 2% goes to **Sudhaar Protect** (item insurance for the item's full value), and Sudhaar keeps the rest (`lib/pricing.ts`).
- Example from a demo order: chappal repair ₹253 + pickup ₹85 = ₹338 → karigar about ₹228, Saathi about ₹64, Sudhaar about ₹46.
- One order earns little, so growth comes from **bigger baskets** (Ghar Safai: several items, one trip) and **bulk drives** for housing societies, hostels and offices.

**Payments at scale: an honest plan**
- PayPal ended **domestic** payments inside India on 1 April 2021 and kept **cross-border** payments ([Business Today](https://www.businesstoday.in/amp/technology/story/paypal-says-to-shut-domestic-payments-business-in-india-286762-2021-02-05)). So for an Indian launch:
  - local payments run on **UPI, cards and netbanking through Razorpay** (built: manual-capture holds, Route split, refunds);
  - **PayPal powers Family Pay across borders**: a son in Dubai or a daughter in London pays for a parent's repair back home, with the same hold-until-delivery protection;
  - in countries where PayPal works domestically (the US, the UK, much of Europe), PayPal is the full rail, as built here. Every karigar then gets their own PayPal account through **PayPal's multiparty onboarding (Partner Referrals API)** instead of one platform payout account.

**Roadmap**

| Stage | What gets built |
|---|---|
| **1. Pilot: one neighbourhood, about 20 karigars** | SMS OTP to verify phone numbers, named staff accounts, Postgres and cloud photo storage instead of the JSON file, karigars' real shop locations and address search, a paid map-tile provider, WhatsApp and SMS updates at every step |
| **2. One city** | "Repair Points" at kirana shops for drop-off, smarter Saathi routes that combine pickups, DigiLocker ID checks with consent, transit insurance for items, voice-first Karigar and Saathi apps, translations reviewed by native speakers |
| **3. More cities and countries** | Bulk Ghar Safai for housing societies and offices, a booking line over WhatsApp or phone calls for people without smartphones, PayPal multiparty in PayPal-domestic markets |

**Risks we've designed for**
- **Trust:** verified karigars (ID, shop visit, trial repair), money held until the delivery OTP, a before/after photo check with a human fallback, and Resolve Hub with a 15-day warranty.
- **People skipping the app after the first visit:** karigars stay because Sudhaar brings steady jobs, payouts right after delivery and free pickup; customers stay for the warranty and the held payment.
- **Weak networks:** the app installs on a phone's home screen and shows a clear offline page and banner instead of empty or wrong screens.

## Notes
- **Rupees for people, USD for PayPal:** customers, karigars and Saathis see prices in **₹**, based on real street-repair rates in Indian cities. The PayPal sandbox settles in **USD**, so every total also shows the exact amount PayPal holds and captures, at ₹85 = $1 (`INR_PER_USD` in `lib/pricing.ts`). The Admin console and PayPal records stay in USD so they match the sandbox dashboard.
- **Accounts and roles:** customers, karigars, Saathis and admins log in with phone + PIN (PINs stored as scrypt hashes, sessions in signed HttpOnly cookies, wrong PINs lock the number for 15 minutes). Every API checks the role on the server: customers see only their own orders, karigars only their jobs, Saathis only their trips (and never the OTPs). The demo logins above are shared, so judges may see each other's test orders under "Anita"; *Reset demo data* in the Admin console clears them. A real launch would add SMS OTP.
- **Refund decisions are made by people:** customers raise issues in Resolve Hub; the AI recommends, and the support team approves in **Admin console → Resolve Hub**. The Repair Agent can only recommend and escalate; it has no path to issue a refund on its own.
- **Fair use:** AI endpoints are rate-limited per visitor so the public demo can't be used to burn AI credits.
- **Unpaid bookings expire** after 2 hours (24 hours for Family Pay links) and nothing is charged, like a checkout that times out.
- Uploaded photos are stored on the server's disk; on free hosting they reset when the server restarts.
- Talk conversations are kept in server memory for the session, so they reset when the server restarts.
- **Privacy:** customer-facing APIs never return payout emails and mask contact details. Partners never receive OTPs. Because the demo admin login is shared with every judge, applicant phone numbers and emails are masked in the admin view too.
- **Maps:** tiles come from OpenStreetMap's public tile server, which is fine for a demo; a launch would use a paid tile provider. The sample karigars are placed around each customer's location with their real offsets. Real karigars would have their real shop locations.
- **Languages:** the customer app, the Karigar and Saathi apps, the join forms and the Family Pay page are translated; the Admin console stays in English.
- Data lives in a JSON file (`data/db.json`) that is re-seeded automatically, so a fresh deploy always works.

## License
[MIT](LICENSE)

## Trust features (handover photos, repair video, eKYC certificate, Sudhaar Protect, Resolve Hub checks)

- **In-app camera only.** Proof photos and the repair video are taken live in the app (`components/CameraCapture.tsx`); there is no gallery option. Every frame is stamped with the order tag, the step, the date and the time.
- **Handover photos.** The Saathi must photograph the item in front of the customer at pickup and at delivery, along with the OTP. The server refuses the handover without it (`advance` in `lib/orders.ts`).
- **Repair video.** The karigar records the repair, showing the order tag first. "Mark repaired" is refused without it. Videos up to 40 MB are served with byte ranges.
- **eKYC certificate.** Every karigar and Saathi has a certificate id (`lib/cert.ts`) and a public page with a QR code: `/id/<id>`. It shows what was verified and any **red flags**: Resolve Hub claims proven against them. In the prototype the Sudhaar team does the eKYC; in the pilot a licensed eKYC provider does it.
- **Sudhaar Protect.** 2% of the karigar's and 2% of the Saathi's share go to an item-insurance fund. Each order is covered for the item's full value (the AI new price). Resolve Hub can pay that value out. The admin overview shows the fund (`lib/trust.ts`).
- **Resolve Hub verification.** Evidence from the order is shown automatically (handover photos, before/after photos, video, OTP times). The team works through a six-point checklist and can start a video call (Jitsi room), ask a second karigar to inspect, and see customer and partner claim history. Marking a partner at fault needs at least two checks and written remarks.
