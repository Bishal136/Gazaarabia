# Guest Checkout — Simple Direct Checkout, Order ID Tracking & Email Updates Blueprint (`docs/GUEST_CHECKOUT_FEATURE_SPEC.md`)

> **Document Class:** End-to-End Product & Engineering Specification  
> **Target Marketplace:** Gazaarabia UK (`https://gazaarabia.com` | Primary Currency: `GBP £`)  
> **Core Design Goal:** Keep Guest Checkout **ultra-simple, fast, and 100% account-free**:
> 1. **Direct 1-Click Entry:** Visitor clicks **"Buy Now / Guest Checkout"** on any product page (skipping Add to Bag and Cart Drawer completely).
> 2. **1-Page Delivery & Payment:** Enters Name, Email, Phone, and UK Delivery Address inline and pays via **Stripe / PayPal / Cash on Delivery (COD)**.
> 3. **Short Unguessable Order ID + Automatic Email Updates:** Receives a clean copyable Order ID (e.g., `GA-84K9-2XM7`) plus automatic email updates at every step (`Order Received` $\rightarrow$ `Preparing` $\rightarrow$ `Shipped` $\rightarrow$ `Delivered`) with PDF invoice.
> 4. **1-Box Order Tracking (`/track-order`):** Guest simply visits **Track Your Order**, pastes **only their Order ID (`GA-84K9-2XM7`)**, and immediately sees their live delivery progress & courier tracking—**no login, no account, no password, no long token URLs**.

---

## 1. Current Codebase Audit (What Exists vs. What Must Be Changed)

A line-by-line inspection of the Gazaarabia codebase shows that partial guest infrastructure already exists, so we build directly on top of it while fixing **8 concrete UX, security, and UK compliance gaps**.

### 1.1 What Already Works Today (Keep / No Rebuild Needed)

| Area | Existing Files | Current Status |
| :--- | :--- | :--- |
| **Direct "Buy Now" to Checkout** | [`src/app/(site)/products/[slug]/ProductDetails.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/(site)/products/%5Bslug%5D/ProductDetails.tsx#L880-L905), [`src/middleware.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/middleware.ts#L138-L151) | Guests can navigate directly to `/checkout` without logging in (only Admin/Seller/Affiliate roles are blocked from customer checkout). |
| **Atomic Stock Validation** | [`src/lib/helpers/stockHelper.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/lib/helpers/stockHelper.ts) | `validateStockInTransaction()` checks live variant stock directly from submitted `orderItems[]` without requiring login or a persisted cart. |
| **Guest Payment Gateways** | [`src/app/api/stripe/create-payment-intent/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/stripe/create-payment-intent/route.ts), [`src/components/StripePaymentModal.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/components/StripePaymentModal.tsx), [`src/app/api/front-end/paypal/create-order/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/front-end/paypal/create-order/route.ts), [`src/components/CODConfirmationModal.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/components/CODConfirmationModal.tsx) | Stripe Card, PayPal, and Cash on Delivery (COD) all operate cleanly without a logged-in user session. |
| **Guest Coupons** | [`src/app/api/front-end/coupons/validate/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/front-end/coupons/validate/route.ts) | Validates active promo codes without requiring a JWT token. |
| **Seller Sub-Orders & Financial Ledger** | [`src/app/api/seller/orders/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/seller/orders/route.ts#L84-L91), [`src/app/api/orders/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/orders/route.ts), [`src/lib/services/ledgerService.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/lib/services/ledgerService.ts) | Seller sub-orders (`seller_orders`) and double-entry accounting work out of the box using order delivery snapshots (`firstName`, `lastName`, `phone`, `address1`...). |

---

### 1.2 Critical Problems Found in Current Code (Must Be Fixed)

| ID | Severity | Issue Found in Current Codebase | Exact File & Line Numbers | Impact |
| :--- | :---: | :--- | :--- | :--- |
| **GC-01** | **Critical (Security)** | **IDOR Data Leak via Sequential `?userId=`:** `/api/front-end/orders/[id]` allows anyone to read another buyer's address, phone, and order by passing sequential `?userId=123`. | [`src/app/api/front-end/orders/[id]/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/front-end/orders/%5Bid%5D/route.ts#L22-L34) & L88 | Severe PII / UK GDPR breach risk. |
| **GC-02** | **Critical (Logic & Security)** | **Forced Silent Account Creation + Admin Role Fallback Bug:** `guest-checkout/route.ts` silently creates a `users` account with a weak random password, emails the plaintext password, falls back to `roleId: defaultRole?.id ?? 1` (**Role `1` = Admin!**), and attaches orders/addresses onto existing users' accounts if an existing email is entered without login. | [`src/app/api/front-end/guest-checkout/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/front-end/guest-checkout/route.ts#L230-L255) & L864–L893 | Breaks true guest checkout; risks privilege escalation & account tampering. |
| **GC-03** | **Critical (Broken Tracking)** | **Broken Email Tracking Link & Missing Public `/track-order` Page:** Confirmation email links guests to `/orders/{id}`, which blocks unauthenticated users with `"Please login to view your order details"`. | [`src/app/api/front-end/guest-checkout/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/front-end/guest-checkout/route.ts#L896)<br>[`src/app/(site)/orders/[id]/page.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/(site)/orders/%5Bid%5D/page.tsx#L125-L133) | Guests have no working way to track their order status. |
| **GC-04** | **Critical (Crash on Status Update)** | **Admin/Seller Status Update Emails Break or Skip Guest Orders:** `orders/update/route.ts` accesses `updatedOrder.user.email` directly (crashes if `userId: null`), and neither Admin nor Seller status routes send automatic emails for `processing` or `delivered` updates. | [`src/app/api/orders/update/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/orders/update/route.ts#L55-L62)<br>[`src/app/api/seller/orders/status/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/seller/orders/status/route.ts#L98-L120) | Guests stop receiving delivery updates when Admin/Seller updates the order. |
| **GC-05** | **High (Delivery Failure)** | **Missing Required Delivery Validation & Modal Friction:** `GuestAddressModal.tsx` does NOT require `city`, `country`, or `postalCode`, uses a free-text `Country` input (breaking UK shipping calculation if user types `"UK"`), and backend doesn't require `phone`, `city`, `country`, or `postalCode`. | [`src/components/GuestAddressModal.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/components/GuestAddressModal.tsx#L48-L65) & L175–L198<br>[`src/app/api/front-end/guest-checkout/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/front-end/guest-checkout/route.ts#L43-L54) | Couriers receive incomplete UK addresses with missing postcodes or phone numbers. |
| **GC-06** | **High (Price Tampering)** | **Server Trusts Client `shippingCost`, `referral.discount`, and `item.price`:** Backend reads client-supplied `payment.shippingCost`, `referral.discount`, and saves `item.price`/`item.subtotal` instead of server-computed values. | [`src/app/api/front-end/guest-checkout/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/front-end/guest-checkout/route.ts#L115-L117), L168, L432–L433 | Allows shipping fee bypass or price manipulation. |
| **GC-07** | **High (UK GDPR)** | **Forced Newsletter Subscription Without Consent:** Every guest checkout silently subscribes the buyer to marketing emails (`subscriber` collection) without an opt-in checkbox. | [`src/app/api/front-end/guest-checkout/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/front-end/guest-checkout/route.ts#L708-L740) | Violates UK PECR / UK GDPR consent rules. |
| **GC-08** | **High (Abuse & Branding)** | **No Rate Limit / Idempotency + Broken Email Logo:** Guest checkout & Stripe PaymentIntent have zero rate limiting or double-submit protection; guest confirmation email uses a fragile Google Drive logo URL (`drive.google.com/uc?...`) instead of `https://gazaarabia.com/images/logo.png`. | [`src/app/api/front-end/guest-checkout/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/front-end/guest-checkout/route.ts#L806-L808)<br>[`src/app/api/stripe/create-payment-intent/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/stripe/create-payment-intent/route.ts) | Vulnerable to fake COD bot spam, double-click orders, and broken email images. |

---

## 2. Simplified 4-Step Direct Guest Checkout Architecture

> **Zero Friction, Zero Bag/Drawer, Zero Accounts:** Visitors move from Product Page $\rightarrow$ Checkout $\rightarrow$ Copyable Order ID (`GA-84K9-2XM7`) $\rightarrow$ 1-Box Order Tracking (`/track-order`), with automatic email updates sent at every fulfillment stage.

```mermaid
flowchart LR
    S1["1. Product Page\n(/products/[slug])\nSelect Size, Color, Qty\nClick 'Buy Now / Guest Checkout'\n(Skips Add to Bag & Cart Drawer)"]
    --> S2["2. 1-Page Checkout\n(/checkout?mode=guest)\nInline Contact & UK Address Form\nInline Qty (+/-) + Coupon\nPay via Stripe / PayPal / COD"]
    --> S3["3. Order Received!\n(/order-success?orderId=GA-84K9-2XM7)\nBig Copyable Order ID: GA-84K9-2XM7\n+ Instant Confirmation Email\n+ Auto Status Update Emails"]
    --> S4["4. Track Your Order\n(/track-order)\nGuest enters ONLY Order ID\nSees Live 4-Step Status Bar\n& Royal Mail / Evri / DPD Tracking"]
```

---

## 3. Detailed Feature Specification

### 3.1 Step 1: Direct Product-to-Checkout Entry (No Bag / No Cart Drawer)
* On [`ProductDetails.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/(site)/products/%5Bslug%5D/ProductDetails.tsx), unauthenticated visitors see a clear **"Buy Now / Guest Checkout"** CTA.
* Clicking saves the selected item (`productId`, `variantId`, `quantity`, title, image, color/size, unit price) to `sessionStorage` (`gaza_guest_express_item`) and routes straight to `/checkout?mode=guest`—never opening `CartDrawer` or requiring `/cart`.
* Inside `/checkout`, guests can adjust quantity (`-` / `+`) inline directly inside the Order Summary.

### 3.2 Step 2: Inline Guest Contact & Delivery Form (On `/checkout`)
Replace the popup-only [`GuestAddressModal.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/components/GuestAddressModal.tsx) with a clean **inline 2-section form directly on `/checkout`**, auto-saved in `sessionStorage` until order completion (and cleared upon order success). Include a subtle header link: *"Already have an account? Sign in"*.

| Section | Field Name | Required? | Validation Rule | Purpose |
| :--- | :--- | :---: | :--- | :--- |
| **1. Contact Details** | `email` | **Yes** | Valid RFC email regex, trimmed & lowercased | Receives Order ID, PDF invoice, and automatic status update emails. |
| | `phone` | **Yes** | 8–16 digits (supports `+44`, spaces, hyphens) | Required by UK couriers (Royal Mail, DPD, Evri) & COD delivery calls. |
| **2. Delivery Address** | `firstName` | **Yes** | Min 2 chars | Recipient first name on parcel label. |
| | `lastName` | **Yes** | Min 1 char | Recipient surname on parcel label. |
| | `company` | No | Optional (max 100 chars) | Workplace / office deliveries. |
| | `address1` | **Yes** | Min 4 chars (House/Flat # & street) | Primary shipping line. |
| | `address2` | No | Optional | Secondary address line. |
| | `city` | **Yes** | Min 2 chars | Required for UK & international delivery. |
| | `country` | **Yes** | **Dropdown select** (Default: `"United Kingdom"`) | Exact match for server-side shipping calculation (`£0` UK over `£60`). |
| | `postalCode` | **Yes** | Required; UK postcode check when `United Kingdom` | Prevents undeliverable UK parcels. |
| | `deliveryNotes` | No | Optional (max 250 chars) | Passed to seller packing slip / courier instructions. |
| **3. UK GDPR Opt-In** | `marketingOptIn` | No | **Unchecked by default** | Only subscribes guest to newsletter if explicitly ticked. |

### 3.3 Step 3: Short, Unguessable Guest Order ID (`GA-XXXX-XXXX`) & Clean Confirmation Screen
* **Why `GA-84K9-2XM7` instead of `#1054` + `?token=...`:**
  - Sequential integers (`1054, 1055, 1056`) are trivially guessable, which forced ugly `?userId=` or `?token=` parameters.
  - Generating a compact **8-character cryptographic random Order ID** (`GA-XXXX-XXXX`, using unambiguous uppercase alphabet `23456789ABCDEFGHJKLMNPQRSTUVWXYZ`—over 1.2 trillion combinations) makes the **Order ID itself both easy to copy AND impossible to guess**!
* **Ultra-Clean `/order-success` Page:**
  - Green confirmation banner: **"Order Received!"**
  - Prominent boxed **Order ID (`GA-84K9-2XM7`)** with a 1-click **"Copy Order ID"** button.
  - Clear summary note: *"We've emailed your Order ID and invoice to `amina@example.co.uk`. You will automatically receive email updates as your order is packed, shipped, and delivered."*
  - Single primary button: **"Track My Order"** (links straight to `/track-order?id=GA-84K9-2XM7`) + **"Continue Shopping"**.
  - **Zero forced account creation, zero temporary passwords, and zero "Create Account" clutter.**

### 3.4 Step 4: 1-Box Public "Track Your Order" Page (`/track-order`)
* Linked prominently in the website **Header** & **Footer** (`"Track Your Order"`).
* **How it works:**
  1. Guest pastes **ONLY their Order ID** (e.g., `GA-84K9-2XM7`) into a single input box and clicks **"Track Order"** (or clicks the button in their email which opens `/track-order?id=GA-84K9-2XM7` pre-filled).
  2. Immediately displays:
     - **4-Stage Visual Progress Bar:**  
       `1. Order Received` $\rightarrow$ `2. Preparing / Packed` $\rightarrow$ `3. Shipped` $\rightarrow$ `4. Delivered` *(plus Cancelled/Refunded badge if applicable)*.
     - **Courier & Tracking Box (once shipped):** Carrier name (Royal Mail / Evri / DPD / DHL) + tracking number + clickable external carrier tracking button.
     - **Itemized Order List:** Product thumbnail, title, size/color, quantity, and GBP subtotal/shipping/total.
     - **UK GDPR Privacy Masking:** Displays masked destination (`Delivering to: Amina R., London, E1 ***`) rather than exposing raw street address or full phone publicly on a single-field lookup—keeping customer privacy 100% UK-GDPR compliant while their full PDF invoice lives safely in their inbox!

### 3.5 Automatic Lifecycle Email Updates (Sent to Guest's Email)
Every status milestone sends a short, cleanly branded email (using `https://gazaarabia.com/images/logo.png`) containing the **Order ID (`GA-84K9-2XM7`)** and a 1-click **"Track Your Order"** button pointing to `https://gazaarabia.com/track-order?id=GA-84K9-2XM7`:

| Event / Trigger | Email Subject | Key Contents |
| :--- | :--- | :--- |
| **1. Order Placed** (`guest-checkout/route.ts`) | `Order Received — GA-84K9-2XM7 \| Gazaarabia` | Order ID (`GA-84K9-2XM7`), itemized summary, GBP total, delivery address, PDF Invoice download/attachment, and 1-click **"Track Your Order"** button. |
| **2. Preparing / Confirmed** (`orders/update` & `seller/orders/status`) | `We're Preparing Your Order — GA-84K9-2XM7` | Short update letting the guest know the boutique seller has confirmed and is packing their items + Track button. |
| **3. Shipped / Dispatched** (`orders/update` & `seller/orders/status`) | `Your Order Is On The Way! — GA-84K9-2XM7` | Courier name, tracking number, estimated delivery, and Track button. |
| **4. Delivered** (`orders/update` & `seller/orders/status`) | `Order Delivered — GA-84K9-2XM7 \| Gazaarabia` | Delivery confirmation + friendly Contact Support link if anything needs attention. |
| **5. Cancelled / Refunded** (`orders/cancel` & `orders/update`) | `Order Update (Cancelled) — GA-84K9-2XM7` | Clear cancellation & refund notice. |

---

## 4. Database Schema & API Contracts

### 4.1 `orders` Collection Fields for True Guest Orders
Do **not** create a `users` document during guest checkout. Store guest data cleanly on `orders`:

```typescript
{
  id: 1054,                         // Internal sequential ID (admin/joins)
  orderNumber: "GA-84K9-2XM7",      // Unique, non-guessable public Order ID (indexed, unique)
  userId: null,                     // NULL for true guest orders (zero fake user rows!)
  isGuestOrder: true,               // Displays "Guest" badge in Admin & Seller dashboards

  // Guest Contact Info (stored directly on order)
  guestEmail: "amina@example.co.uk",// Lowercased, indexed
  guestPhone: "+44 7700 900123",
  guestName: "Amina Rahman",

  // Delivery Address Snapshot
  firstName: "Amina",
  lastName: "Rahman",
  company: null,
  address1: "24 Brick Lane",
  address2: "Flat 3B",
  city: "London",
  country: "United Kingdom",
  postalCode: "E1 6RF",
  phone: "+44 7700 900123",
  deliveryNotes: "Leave in safe place",

  // Fulfillment & Tracking
  status: "paid",                   // paid -> processing -> shipped -> delivered
  carrier: "Royal Mail",
  trackingNumber: "GB123456789",

  // Idempotency & Financials (100% server-computed)
  idempotencyKey: "uuid-v4",        // Unique sparse index to block duplicate orders
  subtotal: 75.00,
  shippingCost: 0.00,
  discountTotal: 0.00,
  charityAmount: 2.00,
  totalAmount: 77.00,
  paymentMethod: "stripe",          // "stripe" | "paypal" | "cod"
  transactionId: "pi_3Qx..."
}
```

### 4.2 API Endpoints Specification

#### A. `POST /api/front-end/guest-checkout` (Upgraded & Hardened)
* **Rate Limit:** 8 requests / 15 min per IP via [`src/lib/rateLimit.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/lib/rateLimit.ts).
* **Idempotency:** Checks `Idempotency-Key` header (or `payment.transactionId`); returns existing order if already processed.
* **Server-Side Calculations:** Recomputes item prices from DB, coupon/referral discounts, and `calculateShipping(subtotal, address.country)` strictly on the server.
* **Generates Unique `orderNumber`:** `GA-XXXX-XXXX` via `crypto.randomBytes` (retried on rare collision).
* **No User Creation:** Inserts `orders` with `userId: null, isGuestOrder: true`, partitions `seller_orders`, posts `ledgerService.recordOrderCapture()`, generates PDF invoice, and sends the **Order Received** email.
* **Response (`201 Created`):**
  ```json
  {
    "success": true,
    "message": "Order received successfully",
    "data": {
      "order": {
        "id": 1054,
        "orderNumber": "GA-84K9-2XM7",
        "status": "paid",
        "totalAmount": 77.00,
        "guestEmail": "amina@example.co.uk"
      },
      "invoiceUrl": "/uploads/invoices/INV-001054.pdf"
    }
  }
  ```

#### B. `GET /api/front-end/orders/track?orderId=GA-84K9-2XM7` (NEW — Simple 1-Field Public Tracking API)
* **Rate Limit:** 20 lookups / 15 min per IP via [`rateLimit.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/lib/rateLimit.ts) to prevent brute-force scanning.
* **Lookup Rule:** Normalizes `orderId` (`trim().toUpperCase()`), enforces exact `GA-XXXX-XXXX` pattern (rejects raw numeric IDs like `1054` so sequential internal IDs can never be guessed!).
* **Sanitized Privacy-Safe Response (`200 OK`):**
  ```json
  {
    "success": true,
    "data": {
      "orderNumber": "GA-84K9-2XM7",
      "status": "shipped",
      "createdAt": "2026-12-07T10:15:00.000Z",
      "updatedAt": "2026-12-08T14:22:00.000Z",
      "paymentMethod": "stripe",
      "subtotal": 75.00,
      "shippingCost": 0.00,
      "discountTotal": 0.00,
      "totalAmount": 77.00,
      "carrier": "Royal Mail",
      "trackingNumber": "GB123456789",
      "deliverySummary": {
        "recipient": "Amina R.",
        "city": "London",
        "country": "United Kingdom",
        "maskedPostcode": "E1 ***"
      },
      "items": [
        {
          "title": "Black Nidha Pleated Open Abaya",
          "image": "/uploads/products/abaya.webp",
          "size": "54",
          "color": "Black",
          "quantity": 1,
          "price": 75.00
        }
      ]
    }
  }
  ```

#### C. `GET /api/front-end/orders/[id]` (Security Fix)
* Restrict strictly to **authenticated JWT users** (`order.userId === userIdFromToken`) and remove the insecure `?userId=` query parameter completely! Guest tracking now uses `/api/front-end/orders/track?orderId=GA-XXXX-XXXX` exclusively.

---

## 5. Exact File-by-File Change Matrix

### 5.1 Files to MODIFY

| File Path | Action | Exact Changes Needed |
| :--- | :---: | :--- |
| [`src/app/(site)/products/[slug]/ProductDetails.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/(site)/products/%5Bslug%5D/ProductDetails.tsx) | **MODIFY** | Update **"Buy Now"** button for unauthenticated users to **"Buy Now / Guest Checkout"**: store selected item in `sessionStorage` (`gaza_guest_express_item`) and navigate straight to `/checkout?mode=guest` (bypassing Add to Bag & Cart Drawer). |
| [`src/app/(site)/checkout/page.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/(site)/checkout/page.tsx) | **MODIFY** | 1. Support direct `?mode=guest` reading `gaza_guest_express_item` with inline qty (`-`/`+`) adjuster.<br>2. Render inline Guest Contact & Delivery Form directly on page (remove mandatory popup modal).<br>3. Add Country dropdown (`United Kingdom` default), required `city`/`postalCode`/`phone`, optional `deliveryNotes`, and unchecked UK GDPR `marketingOptIn`.<br>4. Send `Idempotency-Key` header; redirect to `/order-success/${orderNumber}` on completion and clear express session storage. |
| [`src/app/api/front-end/guest-checkout/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/front-end/guest-checkout/route.ts) | **MODIFY** | 1. Remove forced `users` account creation, plaintext password email, and dangerous `roleId ?? 1` fallback.<br>2. Generate unguessable `orderNumber` (`GA-XXXX-XXXX`) and save `isGuestOrder: true, userId: null, guestEmail, guestPhone, guestName, deliveryNotes` on `orders`.<br>3. Enforce required UK fields, rate limiting, idempotency, and 100% server-side item/shipping/discount math.<br>4. Gate `subscriber` creation behind `marketingOptIn === true`.<br>5. Upgrade **Order Received** email: fix logo URL (`https://gazaarabia.com/images/logo.png`), show `GA-XXXX-XXXX`, attach/link PDF invoice, and point **"Track Your Order"** button to `/track-order?id=GA-XXXX-XXXX`. |
| [`src/app/api/front-end/orders/[id]/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/front-end/orders/%5Bid%5D/route.ts) | **MODIFY** | Remove insecure `?userId=` bypass; require authenticated JWT matching `order.userId`. |
| [`src/app/api/orders/update/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/orders/update/route.ts) & [`src/app/api/seller/orders/status/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/seller/orders/status/route.ts) | **MODIFY** | 1. Safely resolve recipient via `order.guestEmail || order.user?.email` (fixes null crash on guest orders!).<br>2. Trigger automatic lifecycle update emails for **`processing`**, **`shipped` / `dispatched`**, **`delivered`**, and **`cancelled`** containing `order.orderNumber` (`GA-XXXX-XXXX`) and the 1-click `/track-order?id=...` link. |
| [`src/app/(site)/order-success/[id]/page.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/(site)/order-success/%5Bid%5D/page.tsx) | **MODIFY** | For guest orders (`id` matching `GA-XXXX-XXXX`), fetch via `/api/front-end/orders/track?orderId=...` and render a clean confirmation view: big copyable **Order ID**, confirmation email notice, and **"Track My Order"** button. |
| [`src/app/api/stripe/create-payment-intent/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/stripe/create-payment-intent/route.ts) | **MODIFY** | Add `rateLimit()` guard + pass guest `receipt_email` when provided. |
| [`src/app/api/orders/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/orders/route.ts) & [`src/app/api/seller/orders/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/seller/orders/route.ts) | **MODIFY (Minor)** | Include `orderNumber`, `isGuestOrder`, and fallback `order.guestEmail` so Admin & Seller order panels show a clean **"Guest"** badge + `GA-XXXX-XXXX` ID + full delivery info. |
| [`src/lib/utils/generateCustomerInvoice.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/lib/utils/generateCustomerInvoice.ts) | **MODIFY (Minor)** | Ensure PDF invoice renders `order.orderNumber`, `order.guestEmail`, `order.firstName`, `order.lastName`, and `order.phone` cleanly when `order.userId === null`. |
| [`src/components/Header.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/components/Header.tsx) & [`src/components/Footer.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/components/Footer.tsx) | **MODIFY (Minor)** | Add a clear **"Track Your Order"** link pointing to `/track-order`. |
| [`scripts/ensure-indexes.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/scripts/ensure-indexes.ts) | **MODIFY (Minor)** | Add MongoDB indexes on `orders`: `{ orderNumber: 1 }` (unique, sparse), `{ guestEmail: 1, createdAt: -1 }`, and `{ idempotencyKey: 1 }` (unique, sparse). |

### 5.2 New Files to CREATE (Only 4 Clean Files!)

| New File Path | Purpose |
| :--- | :--- |
| `src/lib/helpers/guestOrderId.ts` | Generates collision-checked, non-guessable `GA-XXXX-XXXX` Order IDs + postcode/name privacy masking helper. |
| `src/lib/helpers/guestOrderEmails.ts` | Clean email templates for all 4 automatic guest lifecycle updates (**Order Received**, **Preparing**, **Shipped + Courier Tracking**, **Delivered**), each with Order ID & `/track-order?id=...` button. |
| `src/components/checkout/GuestCheckoutForm.tsx` | Inline Guest Contact & UK Delivery Form component (Name, Email, Phone, Address, City, Country dropdown, Postcode, Delivery Notes, unchecked UK GDPR opt-in). |
| `src/app/api/front-end/orders/track/route.ts` & `src/app/(site)/track-order/page.tsx` | 1-box public **Track Your Order** API + UI page where guests paste `GA-XXXX-XXXX` to see their live 4-step delivery timeline. |

### 5.3 Files That Require NO Changes
* [`src/middleware.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/middleware.ts) — Already allows unauthenticated access to `/checkout`, `/order-success/*`, and `/track-order`.
* [`src/components/CartDrawer.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/components/CartDrawer.tsx), [`src/app/(site)/cart/page.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/(site)/cart/page.tsx), [`src/lib/services/front-end/localCartService.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/lib/services/front-end/localCartService.ts), & [`src/app/context/CartContext.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/context/CartContext.tsx) — Not part of Direct Guest Checkout (bypasses Add to Bag and Cart Drawer).
* [`src/app/(site)/orders/[id]/page.tsx`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/(site)/orders/%5Bid%5D/page.tsx) — Stays cleanly dedicated to logged-in customer accounts (while guests use `/track-order`).
* [`src/app/api/front-end/coupons/validate/route.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/app/api/front-end/coupons/validate/route.ts), [`src/lib/services/ledgerService.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/lib/services/ledgerService.ts), & [`src/lib/helpers/stockHelper.ts`](file:///home/bishal/BishalHome/Cours/Ecommarce/Gazaarabia/src/lib/helpers/stockHelper.ts) — Already work seamlessly with guest orders.

---

## 6. Recommended Phased Implementation Plan

| Phase | Scope | Outcome |
| :--- | :--- | :--- |
| **Phase 1: Backend Core, Order ID Generator & Security Fixes** | Create `guestOrderId.ts` & `guestOrderEmails.ts`; harden `guest-checkout/route.ts` (true `userId: null` guest orders, server-side pricing/shipping, rate limit, idempotency, UK GDPR checkbox); remove IDOR `?userId=` in `orders/[id]/route.ts`; fix guest email lookup + lifecycle emails in `orders/update` & `seller/orders/status`. | 100% secure true guest orders + automatic status update emails. |
| **Phase 2: Direct Express Checkout UI** | Update `ProductDetails.tsx` ("Buy Now / Guest Checkout" $\rightarrow$ `/checkout?mode=guest`), create `GuestCheckoutForm.tsx`, upgrade `/checkout` with inline guest form + Country dropdown + inline qty adjuster, and simplify `/order-success` with copyable `GA-XXXX-XXXX` Order ID. | Super-fast 1-page guest checkout without Add to Bag or Cart Drawer. |
| **Phase 3: 1-Box "Track Your Order" Page & Dashboard Polish** | Build `/api/front-end/orders/track` + `/track-order` page (with 4-step live timeline & UK privacy masking), add **"Track Your Order"** link to Header/Footer, and display `"Guest"` badge + `GA-XXXX-XXXX` in Admin/Seller order tables. | Complete, effortless self-service tracking for guests. |

---

## 7. Verification & QA Checklist (Post-Implementation)

1. **Direct Guest Checkout (Incognito Browser — Zero Login, Zero Bag/Drawer):**
   - Open any product $\rightarrow$ pick size/color $\rightarrow$ click **"Buy Now / Guest Checkout"** $\rightarrow$ confirm direct navigation to `/checkout?mode=guest` with zero Cart Drawer popup.
   - Fill inline Guest Form (`First Name`, `Last Name`, `Email`, `UK Phone`, `Address`, `London`, `United Kingdom`, `E1 6RF`), leave marketing checkbox unchecked, complete Stripe/PayPal/COD checkout.
   - Confirm `/order-success` displays copyable **`GA-XXXX-XXXX`** Order ID, MongoDB `orders` has `isGuestOrder: true` & `userId: null`, and **zero new rows** were created in `users` or `subscriber`.
2. **1-Box Order Tracking & Privacy Check (`/track-order`):**
   - Paste `GA-XXXX-XXXX` on `/track-order` in a fresh incognito window $\rightarrow$ confirms live 4-step progress bar, items, and masked postcode (`E1 ***`) with no raw street address leak.
   - Pass a sequential numeric ID (`?orderId=1054`) to `/api/front-end/orders/track` $\rightarrow$ rejected (`400`).
   - Pass `?userId=1` to `/api/front-end/orders/1054` without JWT $\rightarrow$ rejected (`401`).
3. **Automatic Lifecycle Email Updates Check:**
   - Update the guest order in Admin (`/api/orders/update`) and Seller (`/api/seller/orders/status`) from `paid` $\rightarrow$ `processing` $\rightarrow$ `shipped` (with tracking number) $\rightarrow$ `delivered`.
   - Verify zero null-user crashes and verify each status triggers the matching guest email with the 1-click `/track-order?id=GA-XXXX-XXXX` button.
4. **Production Build Check:**
   - Run `npm run build` and verify zero TypeScript or Turbopack compilation errors.
