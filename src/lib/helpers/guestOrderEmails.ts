import fs from "fs";
import path from "path";
import nodemailer from "nodemailer";
import { prisma as rawPrisma } from "@/lib/prisma";
import { formatGBP } from "@/lib/utils/shipping";
import { isValidGuestOrderId } from "@/lib/helpers/guestOrderId";

const prisma: any = rawPrisma;

const BRAND_LOGO_URL = "https://gazaarabia.com/images/logo.png";
const SUPPORT_EMAIL = "info@gazaarabia.com";

function getBaseUrl(): string {
  const raw =
    process.env.DOMAIN ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXTAUTH_URL ||
    "https://gazaarabia.com";
  return raw.replace(/\/+$/, "");
}

function escapeHtml(input: unknown): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function createTransporter() {
  const smtpPort = parseInt(process.env.SMTP_PORT || "587", 10);
  const isSecure = smtpPort === 465;

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: smtpPort,
    secure: isSecure,
    auth: {
      user: process.env.SMTP_USER,
      pass: (process.env.SMTP_PASS || "").trim(),
    },
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    tls: {
      rejectUnauthorized: process.env.NODE_ENV === "production",
    },
  });
}

export interface GuestEmailResult {
  success: boolean;
  skipped?: boolean;
  messageId?: string;
  error?: string;
}

export interface GuestOrderEmailItem {
  title: string;
  quantity: number;
  price: number;
  subtotal?: number;
  size?: string | null;
  color?: string | null;
}

export interface GuestOrderConfirmationEmailParams {
  to: string;
  customerName?: string | null;
  orderNumber: string;
  orderId?: number | null;
  items: GuestOrderEmailItem[];
  subtotal: number;
  shippingCost: number;
  discountTotal?: number;
  charityAmount?: number;
  totalAmount: number;
  paymentMethod?: string | null;
  deliveryAddress: string;
  deliveryNotes?: string | null;
  invoiceNumber?: string | null;
  invoiceUrl?: string | null;
}

export type OrderLifecycleStatus =
  | "processing"
  | "confirmed"
  | "shipped"
  | "dispatched"
  | "delivered"
  | "completed"
  | "cancelled"
  | "refunded";

export interface OrderLifecycleStatusEmailParams {
  to?: string | null;
  order?: {
    id?: number | null;
    orderNumber?: string | null;
    userId?: number | null;
    isGuestOrder?: boolean | null;
    guestEmail?: string | null;
    guestName?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    carrier?: string | null;
    trackingNumber?: string | null;
    user?: { id?: number | null; name?: string | null; email?: string | null } | null;
  } | null;
  customerEmail?: string | null;
  customerName?: string | null;
  orderNumber?: string | null;
  orderId?: number | null;
  userId?: number | null;
  status: string;
  carrier?: string | null;
  trackingNumber?: string | null;
  note?: string | null;
}

function buildBrandedLayout(contentHtml: string): string {
  const year = new Date().getFullYear();
  return `
  <div style="margin:0;padding:40px 16px;background-color:#F8F9FA;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;color:#111111;">
    <table role="presentation" align="center" cellpadding="0" cellspacing="0" width="600" style="max-width:600px;width:100%;background-color:#ffffff;border:1px solid #e7e5e4;border-radius:8px;overflow:hidden;">
      <tr>
        <td style="background-color:#ffffff;text-align:center;padding:28px 32px;border-bottom:2px solid #b08a78;">
          <img
            src="${BRAND_LOGO_URL}"
            alt="Gazaarabia"
            width="180"
            style="display:block;margin:0 auto;max-width:180px;height:auto;"
          />
        </td>
      </tr>
      <tr>
        <td style="padding:36px 36px 32px;">
          ${contentHtml}
        </td>
      </tr>
      <tr>
        <td style="background-color:#111111;text-align:center;padding:24px 28px;color:#d6d3d1;">
          <p style="margin:0 0 6px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#ffffff;">
            GAZAARABIA
          </p>
          <p style="margin:0;font-size:12px;line-height:1.6;color:#a8a29e;">
            &copy; ${year} Gazaarabia &mdash; Modest Luxury Fashion<br/>
            Need assistance? Contact <a href="mailto:${SUPPORT_EMAIL}" style="color:#b08a78;text-decoration:none;">${SUPPORT_EMAIL}</a>
          </p>
        </td>
      </tr>
    </table>
  </div>`;
}

async function dispatchMail(options: {
  to: string;
  subject: string;
  html: string;
  userId?: number | null;
  logMessage: string;
  attachments?: Array<{ filename: string; path: string }>;
}): Promise<GuestEmailResult> {
  if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
    return { success: false, skipped: true, error: "SMTP credentials not configured" };
  }

  let result: GuestEmailResult;
  try {
    const transporter = createTransporter();
    const info = await transporter.sendMail({
      from: `"Gazaarabia" <${process.env.SMTP_USER}>`,
      to: options.to,
      subject: options.subject,
      html: options.html,
      attachments: options.attachments,
    });
    result = { success: true, messageId: info?.messageId };
  } catch (error: any) {
    console.error("Guest order email send failed:", error?.message || error);
    result = { success: false, error: error?.message || "Failed to send email" };
  }

  try {
    await prisma.notifications.create({
      data: {
        userId: options.userId ?? null,
        email: options.to,
        subject: options.subject,
        message: `${options.logMessage} — ${result.success ? "sent" : "failed"}.`,
        type: "email",
        status: result.success ? "sent" : "failed",
      },
    });
  } catch (logErr) {
    console.warn("Guest email notification log warning:", logErr);
  }

  return result;
}

/**
 * Sends the "Order Received" confirmation email for guest checkout orders.
 * Includes the copyable Order ID (`GA-XXXX-XXXX`), itemized summary, GBP breakdown,
 * delivery address, PDF invoice link/attachment, and 1-click Track Your Order button.
 * --antigravity
 */
export async function sendGuestOrderConfirmationEmail(
  params: GuestOrderConfirmationEmailParams
): Promise<GuestEmailResult> {
  const recipient = String(params.to || "").trim().toLowerCase();
  if (!recipient) {
    return { success: false, skipped: true, error: "Missing recipient email" };
  }

  const baseUrl = getBaseUrl();
  const displayName = escapeHtml(params.customerName || "Valued Customer");
  const safeOrderNumber = escapeHtml(params.orderNumber);
  const trackUrl = `${baseUrl}/track-order?id=${encodeURIComponent(params.orderNumber)}`;

  const normalizedInvoicePath = params.invoiceUrl
    ? params.invoiceUrl.startsWith("/")
      ? params.invoiceUrl
      : `/${params.invoiceUrl}`
    : null;
  const invoiceLink = normalizedInvoicePath ? `${baseUrl}${normalizedInvoicePath}` : null;

  const attachments: Array<{ filename: string; path: string }> = [];
  if (normalizedInvoicePath) {
    const diskPath = path.join(process.cwd(), normalizedInvoicePath.replace(/^\/+/, ""));
    if (fs.existsSync(diskPath)) {
      attachments.push({
        filename: `${params.invoiceNumber || params.orderNumber}.pdf`,
        path: diskPath,
      });
    }
  }

  const itemsRowsHtml = (params.items || [])
    .map((item) => {
      const lineTotal =
        typeof item.subtotal === "number" ? item.subtotal : item.price * item.quantity;
      const variantMeta = [item.size ? `Size: ${item.size}` : null, item.color ? `Color: ${item.color}` : null]
        .filter(Boolean)
        .join(" &middot; ");

      return `
        <tr>
          <td style="padding:12px 0;border-bottom:1px solid #f0ede8;vertical-align:top;">
            <div style="font-size:14px;font-weight:600;color:#111111;">${escapeHtml(item.title)}</div>
            ${
              variantMeta
                ? `<div style="font-size:12px;color:#78716c;margin-top:3px;">${escapeHtml(variantMeta)}</div>`
                : ""
            }
          </td>
          <td style="padding:12px 8px;border-bottom:1px solid #f0ede8;text-align:center;font-size:13px;color:#57534e;vertical-align:top;">
            &times;${Number(item.quantity) || 1}
          </td>
          <td style="padding:12px 0;border-bottom:1px solid #f0ede8;text-align:right;font-size:14px;font-weight:500;color:#111111;vertical-align:top;">
            ${formatGBP(lineTotal)}
          </td>
        </tr>`;
    })
    .join("");

  const paymentLabel =
    (params.paymentMethod || "").toLowerCase() === "cod"
      ? "Cash on Delivery"
      : (params.paymentMethod || "").toLowerCase() === "paypal"
        ? "PayPal"
        : (params.paymentMethod || "").toLowerCase() === "stripe"
          ? "Card (Stripe)"
          : escapeHtml(params.paymentMethod || "Online Payment");

  const contentHtml = `
    <p style="margin:0 0 6px;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#b08a78;font-weight:600;">
      Order Confirmed
    </p>
    <h1 style="margin:0 0 16px;font-size:24px;font-weight:600;color:#111111;font-family:Georgia,'Times New Roman',serif;">
      Thank you for your order, ${displayName}
    </h1>
    <p style="margin:0 0 24px;font-size:14px;line-height:1.7;color:#44403c;">
      We have received your order and sent it to our boutique team. You will automatically receive email updates as your order is prepared, shipped, and delivered.
    </p>

    <div style="background-color:#F8F9FA;border:1px solid #e5e7eb;border-radius:6px;padding:18px 20px;margin:0 0 26px;text-align:center;">
      <div style="font-size:11px;letter-spacing:0.12em;text-transform:uppercase;color:#78716c;margin-bottom:6px;">
        Your Order ID
      </div>
      <div style="font-size:22px;font-weight:700;letter-spacing:0.1em;color:#111111;font-family:'Courier New',Courier,monospace;">
        ${safeOrderNumber}
      </div>
      <div style="font-size:12px;color:#78716c;margin-top:6px;">
        Keep this ID handy to track your parcel anytime without creating an account.
      </div>
    </div>

    <h2 style="margin:0 0 12px;font-size:13px;letter-spacing:0.08em;text-transform:uppercase;color:#111111;border-bottom:1px solid #e7e5e4;padding-bottom:8px;">
      Order Summary
    </h2>
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;margin-bottom:18px;">
      ${itemsRowsHtml}
    </table>

    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse;font-size:14px;margin-bottom:26px;">
      <tr>
        <td style="padding:5px 0;color:#57534e;">Subtotal</td>
        <td style="padding:5px 0;text-align:right;color:#111111;">${formatGBP(params.subtotal)}</td>
      </tr>
      ${
        params.discountTotal && params.discountTotal > 0
          ? `<tr>
              <td style="padding:5px 0;color:#57534e;">Discount</td>
              <td style="padding:5px 0;text-align:right;color:#15803d;">-${formatGBP(params.discountTotal)}</td>
            </tr>`
          : ""
      }
      <tr>
        <td style="padding:5px 0;color:#57534e;">Delivery</td>
        <td style="padding:5px 0;text-align:right;color:#111111;">${
          params.shippingCost > 0 ? formatGBP(params.shippingCost) : "Free"
        }</td>
      </tr>
      ${
        params.charityAmount && params.charityAmount > 0
          ? `<tr>
              <td style="padding:5px 0;color:#57534e;">Charity Donation</td>
              <td style="padding:5px 0;text-align:right;color:#111111;">${formatGBP(params.charityAmount)}</td>
            </tr>`
          : ""
      }
      <tr>
        <td style="padding:12px 0 4px;border-top:1px solid #d6d3d1;font-weight:700;font-size:15px;color:#111111;">Total</td>
        <td style="padding:12px 0 4px;border-top:1px solid #d6d3d1;text-align:right;font-weight:700;font-size:15px;color:#111111;">
          ${formatGBP(params.totalAmount)}
        </td>
      </tr>
      <tr>
        <td style="padding:4px 0;font-size:12px;color:#78716c;">Payment Method</td>
        <td style="padding:4px 0;text-align:right;font-size:12px;color:#78716c;">${paymentLabel}</td>
      </tr>
    </table>

    <div style="background-color:#F8F9FA;border:1px solid #e5e7eb;border-radius:6px;padding:16px 18px;margin-bottom:28px;">
      <div style="font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:#78716c;margin-bottom:6px;font-weight:600;">
        Delivery Address
      </div>
      <div style="font-size:14px;line-height:1.6;color:#292524;">
        ${escapeHtml(params.deliveryAddress)}
      </div>
      ${
        params.deliveryNotes
          ? `<div style="margin-top:8px;font-size:12px;color:#57534e;"><strong>Delivery Note:</strong> ${escapeHtml(params.deliveryNotes)}</div>`
          : ""
      }
    </div>

    <div style="text-align:center;margin:28px 0 12px;">
      <a
        href="${trackUrl}"
        style="display:inline-block;padding:13px 28px;background-color:#111111;color:#ffffff;text-decoration:none;border-radius:4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;margin:6px;"
      >
        Track Your Order
      </a>
      ${
        invoiceLink
          ? `<a
              href="${invoiceLink}"
              target="_blank"
              style="display:inline-block;padding:13px 24px;background-color:#ffffff;color:#111111;text-decoration:none;border:1px solid #111111;border-radius:4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;margin:6px;"
            >
              Download Invoice
            </a>`
          : ""
      }
    </div>
  `;

  const subject = `Order Received — ${params.orderNumber} | Gazaarabia`;

  return dispatchMail({
    to: recipient,
    subject,
    html: buildBrandedLayout(contentHtml),
    userId: null,
    logMessage: `Guest order confirmation (${params.orderNumber}) to ${recipient}`,
    attachments: attachments.length > 0 ? attachments : undefined,
  });
}

/**
 * Sends automatic order lifecycle update emails for both guest and registered orders.
 * Supported statuses: `processing`/`confirmed`, `shipped`/`dispatched`, `delivered`/`completed`, `cancelled`/`refunded`.
 * Safely resolves recipient email from `to`, `order.guestEmail`, `customerEmail`, or `order.user?.email`.
 * --antigravity
 */
export async function sendOrderLifecycleStatusEmail(
  params: OrderLifecycleStatusEmailParams
): Promise<GuestEmailResult> {
  const normalizedStatus = String(params.status || "").trim().toLowerCase();

  const recipient = String(
    params.to ||
      params.order?.guestEmail ||
      params.customerEmail ||
      params.order?.user?.email ||
      ""
  )
    .trim()
    .toLowerCase();

  if (!recipient) {
    return { success: false, skipped: true, error: "No recipient email found on order" };
  }

  const orderId = params.orderId ?? params.order?.id ?? null;
  const orderNumber = params.orderNumber || params.order?.orderNumber || null;
  const displayOrderRef = orderNumber || (orderId ? `#${orderId}` : "Your Order");
  const safeOrderRef = escapeHtml(displayOrderRef);

  const rawName =
    params.customerName ||
    params.order?.guestName ||
    [params.order?.firstName, params.order?.lastName].filter(Boolean).join(" ").trim() ||
    params.order?.user?.name ||
    "there";
  const displayName = escapeHtml(rawName);

  const carrier = (params.carrier ?? params.order?.carrier ?? "").trim() || null;
  const trackingNumber =
    (params.trackingNumber ?? params.order?.trackingNumber ?? "").trim() || null;
  const userId = params.userId ?? params.order?.userId ?? params.order?.user?.id ?? null;

  const baseUrl = getBaseUrl();
  const trackUrl =
    orderNumber && isValidGuestOrderId(orderNumber)
      ? `${baseUrl}/track-order?id=${encodeURIComponent(orderNumber)}`
      : orderNumber
        ? `${baseUrl}/track-order?id=${encodeURIComponent(orderNumber)}`
        : orderId && userId
          ? `${baseUrl}/orders/${orderId}`
          : `${baseUrl}/track-order`;

  let subject = "";
  let eyebrow = "";
  let heading = "";
  let bodyParagraph = "";
  let extraBlockHtml = "";

  if (normalizedStatus === "processing" || normalizedStatus === "confirmed") {
    subject = `We're Preparing Your Order — ${displayOrderRef}`;
    eyebrow = "Preparing Your Parcel";
    heading = "Your order is being prepared";
    bodyParagraph = `Hi <strong>${displayName}</strong>, our boutique team has confirmed your order <strong>${safeOrderRef}</strong> and is carefully preparing your items for dispatch. We'll email you again with courier tracking details as soon as it leaves us.`;
  } else if (normalizedStatus === "shipped" || normalizedStatus === "dispatched") {
    subject = `Your Order Is On The Way! — ${displayOrderRef}`;
    eyebrow = "Dispatched";
    heading = "Your order is on its way";
    bodyParagraph = `Hi <strong>${displayName}</strong>, great news — your Gazaarabia order <strong>${safeOrderRef}</strong> has been dispatched and is heading to you.`;
    if (carrier || trackingNumber) {
      extraBlockHtml = `
        <div style="background-color:#F8F9FA;border-left:3px solid #b08a78;border-radius:4px;padding:16px 18px;margin:20px 0;">
          ${
            carrier
              ? `<div style="font-size:13px;color:#44403c;margin-bottom:6px;"><strong>Courier:</strong> ${escapeHtml(carrier)}</div>`
              : ""
          }
          ${
            trackingNumber
              ? `<div style="font-size:13px;color:#44403c;"><strong>Tracking Number:</strong> <span style="font-family:'Courier New',Courier,monospace;font-weight:700;color:#111111;">${escapeHtml(trackingNumber)}</span></div>`
              : ""
          }
        </div>`;
    }
    extraBlockHtml += `
      <p style="margin:14px 0 0;font-size:13px;line-height:1.6;color:#57534e;">
        <strong>Estimated UK Delivery:</strong> 2&ndash;5 working days (International: 5&ndash;10 working days).
      </p>`;
  } else if (normalizedStatus === "delivered" || normalizedStatus === "completed") {
    subject = `Order Delivered — ${displayOrderRef} | Gazaarabia`;
    eyebrow = "Delivered";
    heading = "Your order has been delivered";
    bodyParagraph = `Hi <strong>${displayName}</strong>, your Gazaarabia order <strong>${safeOrderRef}</strong> has been marked as delivered. We hope you love your pieces. If anything needs our attention, simply reply to this email or reach us at <a href="mailto:${SUPPORT_EMAIL}" style="color:#111111;">${SUPPORT_EMAIL}</a>.`;
  } else if (normalizedStatus === "cancelled" || normalizedStatus === "refunded") {
    const label = normalizedStatus === "refunded" ? "Refunded" : "Cancelled";
    subject = `Order Update (${label}) — ${displayOrderRef}`;
    eyebrow = `Order ${label}`;
    heading = `Your order has been ${label.toLowerCase()}`;
    bodyParagraph = `Hi <strong>${displayName}</strong>, this is to confirm that your Gazaarabia order <strong>${safeOrderRef}</strong> has been ${label.toLowerCase()}. If a payment was captured online, any applicable refund will return to your original payment method within 5&ndash;10 working days.`;
    if (params.note) {
      extraBlockHtml = `
        <div style="background-color:#F8F9FA;border:1px solid #e5e7eb;border-radius:4px;padding:14px 16px;margin:18px 0;font-size:13px;color:#44403c;">
          <strong>Note:</strong> ${escapeHtml(params.note)}
        </div>`;
    }
  } else {
    return {
      success: false,
      skipped: true,
      error: `Lifecycle status '${normalizedStatus}' does not trigger an email`,
    };
  }

  const contentHtml = `
    <p style="margin:0 0 6px;font-size:12px;letter-spacing:0.12em;text-transform:uppercase;color:#b08a78;font-weight:600;">
      ${eyebrow}
    </p>
    <h1 style="margin:0 0 16px;font-size:24px;font-weight:600;color:#111111;font-family:Georgia,'Times New Roman',serif;">
      ${heading}
    </h1>
    <p style="margin:0 0 18px;font-size:14px;line-height:1.7;color:#44403c;">
      ${bodyParagraph}
    </p>
    ${extraBlockHtml}
    <div style="background-color:#F8F9FA;border:1px solid #e5e7eb;border-radius:6px;padding:14px 18px;margin:22px 0;text-align:center;">
      <span style="font-size:11px;letter-spacing:0.1em;text-transform:uppercase;color:#78716c;display:block;margin-bottom:4px;">Order ID</span>
      <span style="font-size:18px;font-weight:700;letter-spacing:0.08em;color:#111111;font-family:'Courier New',Courier,monospace;">${safeOrderRef}</span>
    </div>
    <div style="text-align:center;margin:26px 0 8px;">
      <a
        href="${trackUrl}"
        style="display:inline-block;padding:13px 28px;background-color:#111111;color:#ffffff;text-decoration:none;border-radius:4px;font-size:13px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;"
      >
        Track Your Order
      </a>
    </div>
  `;

  return dispatchMail({
    to: recipient,
    subject,
    html: buildBrandedLayout(contentHtml),
    userId,
    logMessage: `Order lifecycle (${normalizedStatus}) email for ${displayOrderRef} to ${recipient}`,
  });
}
