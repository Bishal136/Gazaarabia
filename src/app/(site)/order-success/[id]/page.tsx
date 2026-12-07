"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { orderService } from "@/lib/services/front-end/orderService";
import {
  CheckCircle,
  CheckCircle2,
  Package,
  ShoppingBag,
  Tag,
  MapPin,
  Phone,
  Copy,
  Check,
  Mail,
  ArrowRight,
  FileText,
} from "lucide-react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import Loader from "@/components/Loader";
import PopupAlert from "@/components/PopupAlert";
import { PopUpInterface } from "@/lib/types";
import Image from "next/image";
import { fbEvent } from "@/components/analytics/FacebookPixel";
import { gaEvent } from "@/components/analytics/GoogleAnalytics";
import { formatGBP } from "@/lib/utils/shipping";

// Public guest order confirmation support --antigravity
const GUEST_ORDER_ID_REGEX =
  /^GA-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/i;

interface SelectedVariantData {
  id: number;
  sizeId?: number;
  colorId?: number;
  sizeName?: string | null;
  colorName?: string | null;
  hexCode?: string | null;
  price: number;
  imageUrl?: string | null;
  sku?: string | null;
  variantImages: any | [];
}

interface OrderItem {
  id: number;
  productId: number;
  quantity: number;
  price: number;
  selectedVariantData?: SelectedVariantData | null;
  product?: {
    id: number;
    title: string;
    productimage?: { url: string }[];
  };
}

interface Order {
  id: number;
  orderNumber?: string | null;
  subtotal: number;
  discountTotal: number;
  totalAmount: number;
  shippingCost: number;
  couponCode?: string | null;
  couponDiscount?: number | null;
  referralDiscount?: number | null;
  charityAmount?: number;
  status: string;
  paymentMethod: string;
  createdAt: string;
  orderItems: OrderItem[];
  firstName?: string;
  lastName?: string;
  address1?: string;
  address2?: string;
  city?: string;
  country?: string;
  postalCode?: string;
  phone?: string;
  affiliateId?: number | null;
  couponId?: number | null;
}

interface GuestTrackedOrderItem {
  title: string;
  image?: string | null;
  size?: string | null;
  color?: string | null;
  quantity: number;
  price: number;
}

interface GuestTrackedOrder {
  orderNumber: string;
  status: string;
  createdAt?: string | null;
  updatedAt?: string | null;
  paymentMethod?: string | null;
  subtotal: number;
  shippingCost: number;
  discountTotal: number;
  charityAmount?: number;
  totalAmount: number;
  carrier?: string | null;
  trackingNumber?: string | null;
  invoiceUrl?: string | null;
  deliverySummary?: {
    recipient?: string | null;
    city?: string | null;
    country?: string | null;
    maskedPostcode?: string | null;
  } | null;
  items: GuestTrackedOrderItem[];
}

const VIDEO_EXT_RE = /\.(mp4|mov|webm|avi|mkv|m4v)(\?.*)?$/i;

// Resilient Order Item image thumbnail with video guard & automatic fallback --antigravity
function OrderSuccessItemImage({
  candidates,
  alt,
  className = "object-cover object-top",
  sizes = "80px",
}: {
  candidates: Array<string | null | undefined>;
  alt: string;
  className?: string;
  sizes?: string;
}) {
  const validList = candidates
    .map((u) => (typeof u === "string" ? u.trim() : ""))
    .filter((u) => Boolean(u) && !VIDEO_EXT_RE.test(u));
  const firstSrc = validList[0] || "/placeholder.png";
  const [idx, setIdx] = useState(0);

  const key = validList.join("|");
  useEffect(() => {
    setIdx(0);
  }, [key]);

  const activeSrc =
    idx < validList.length ? validList[idx] : "/placeholder.png";

  return (
    <Image
      src={activeSrc || firstSrc}
      alt={alt}
      fill
      unoptimized
      sizes={sizes}
      className={className}
      onError={() => {
        if (idx <= validList.length) {
          setIdx((prev) => prev + 1);
        }
      }}
    />
  );
}

function formatPaymentMethodLabel(method?: string | null): string {
  const m = String(method || "").toLowerCase();
  if (m === "cod") return "Cash on Delivery";
  if (m === "paypal") return "PayPal";
  if (m === "stripe" || m === "card") return "Card Payment";
  return method || "Paid";
}

function OrderSuccessContent() {
  const params = useParams();
  const rawId = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const normalizedId = String(rawId || "").trim();
  const isGuestOrderId = GUEST_ORDER_ID_REGEX.test(normalizedId);

  const searchParams = useSearchParams();
  const { data: session, status } = useSession();

  const [order, setOrder] = useState<Order | null>(null);
  const [guestOrder, setGuestOrder] = useState<GuestTrackedOrder | null>(null);
  const [guestEmailHint, setGuestEmailHint] = useState<string | null>(null);
  const [guestInvoiceHint, setGuestInvoiceHint] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [hasTracked, setHasTracked] = useState(false);
  const [popUpAlertData, setPopUpAlertData] = useState<PopUpInterface>({
    isOpen: false,
    type: "",
    message: "",
  });

  // Load recent guest confirmation email hint from sessionStorage (same-session UX only) --antigravity
  useEffect(() => {
    if (!isGuestOrderId || typeof window === "undefined") return;
    try {
      const raw = sessionStorage.getItem("gaza_last_guest_order");
      if (raw) {
        const parsed = JSON.parse(raw);
        if (
          parsed?.orderNumber &&
          String(parsed.orderNumber).toUpperCase() === normalizedId.toUpperCase()
        ) {
          if (parsed.guestEmail) setGuestEmailHint(String(parsed.guestEmail));
          if (parsed.invoiceUrl) setGuestInvoiceHint(String(parsed.invoiceUrl));
        }
      }
    } catch {
      // Ignore storage parsing issues
    }
  }, [isGuestOrderId, normalizedId]);

  /**
   * Fetch Order Logic (Guest GA-XXXX-XXXX via /api/front-end/orders/track, Auth numeric via orderService.getById)
   * --antigravity
   */
  useEffect(() => {
    if (!normalizedId) return;
    if (!isGuestOrderId && status === "loading") return;

    const fetchOrder = async () => {
      setLoading(true);
      try {
        if (isGuestOrderId) {
          const upperOrderId = normalizedId.toUpperCase();
          const res = await fetch(
            `/api/front-end/orders/track?orderId=${encodeURIComponent(upperOrderId)}`,
            { cache: "no-store" }
          );
          const json = await res.json().catch(() => null);

          if (res.ok && json?.success && json?.data) {
            const data: GuestTrackedOrder = json.data;
            setGuestOrder(data);

            const trackingKey = `gaza_order_tracked_${data.orderNumber}`;
            const alreadyTracked =
              typeof window !== "undefined" && localStorage.getItem(trackingKey);

            if (!hasTracked && !alreadyTracked) {
              fbEvent("Purchase", {
                value: Number(data.totalAmount || 0),
                currency: "GBP",
                content_ids: [data.orderNumber],
                content_type: "product",
              });
              gaEvent(
                "purchase",
                "Ecommerce",
                `Order ${data.orderNumber}`,
                Number(data.totalAmount || 0)
              );
              try {
                localStorage.setItem(trackingKey, "true");
              } catch {}
              setHasTracked(true);
            }
          } else {
            setGuestOrder(null);
            setPopUpAlertData({
              isOpen: true,
              type: "error",
              message: json?.message || "We could not find an order matching this Order ID.",
            });
          }
          return;
        }

        // Logged-in numeric order lookup
        const token = session?.user?.token || null;
        const numericId = Number(normalizedId);
        if (!Number.isFinite(numericId) || numericId <= 0) {
          setOrder(null);
          return;
        }

        const response = await orderService.getById(token, numericId);

        if (response?.success && response.data) {
          setOrder(response.data);

          const trackingKey = `gaza_order_tracked_${response.data.id}`;
          const alreadyTracked =
            typeof window !== "undefined" && localStorage.getItem(trackingKey);

          if (!hasTracked && !alreadyTracked) {
            fbEvent("Purchase", {
              value: Number(response.data.totalAmount || 0),
              currency: "GBP",
              content_ids: (response.data.orderItems || []).map(
                (item: any) => item.productId || item.product?.id
              ),
              content_type: "product",
            });
            gaEvent(
              "purchase",
              "Ecommerce",
              `Order #${response.data.id}`,
              Number(response.data.totalAmount || 0)
            );
            try {
              localStorage.setItem(trackingKey, "true");
            } catch {}
            setHasTracked(true);
          }
        } else {
          setPopUpAlertData({
            isOpen: true,
            type: "error",
            message: response?.message || "Failed to fetch order details.",
          });
        }
      } catch (err) {
        console.error("Order fetch error:", err);
        setPopUpAlertData({
          isOpen: true,
          type: "error",
          message: "Something went wrong while fetching your order.",
        });
      } finally {
        setLoading(false);
      }
    };

    fetchOrder();
  }, [normalizedId, isGuestOrderId, status, session?.user?.token, searchParams]);

  const handleCopyOrderId = async (orderNumber: string) => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(orderNumber);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = orderNumber;
        textArea.style.position = "fixed";
        textArea.style.opacity = "0";
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  };

  if (loading)
    return (
      <section className="flex justify-center items-center min-h-[60vh] bg-[var(--background)]">
        <Loader />
      </section>
    );

  // ========================== GUEST ORDER CONFIRMATION VIEW (GA-XXXX-XXXX) ========================== --antigravity
  if (isGuestOrderId && guestOrder) {
    const isCOD = String(guestOrder.paymentMethod || "").toLowerCase() === "cod";
    const resolvedInvoiceUrl = guestOrder.invoiceUrl || guestInvoiceHint || null;
    const deliveryLine = [
      guestOrder.deliverySummary?.city,
      guestOrder.deliverySummary?.country,
      guestOrder.deliverySummary?.maskedPostcode,
    ]
      .filter(Boolean)
      .join(", ");

    return (
      <div className="min-h-[75vh] bg-[var(--background)] py-10 sm:py-14 px-4 sm:px-6 lg:px-8 font-sans">
        <section className="max-w-4xl mx-auto space-y-6">
          {/* Top Editorial Confirmation Card */}
          <div className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-10 text-center">
            <div className="inline-flex items-center justify-center w-12 h-12 rounded-full bg-[var(--surface-muted)] border border-gray-200 mb-5">
              <CheckCircle2 size={24} className="text-[#0a0808]" strokeWidth={1.75} />
            </div>

            <h1 className="font-serif text-3xl sm:text-4xl font-normal text-[#0a0808] tracking-tight">
              Order Received
            </h1>

            <p className="text-sm text-stone-600 mt-3 max-w-xl mx-auto leading-relaxed">
              {guestEmailHint ? (
                <>
                  We&apos;ve emailed your Order ID and PDF invoice to{" "}
                  <span className="font-medium text-[#0a0808]">{guestEmailHint}</span>.
                </>
              ) : (
                <>We&apos;ve emailed your Order ID and PDF invoice to your email address.</>
              )}{" "}
              You will automatically receive email updates as your order moves through{" "}
              <span className="text-[#0a0808]">Preparing</span>,{" "}
              <span className="text-[#0a0808]">Shipped</span>, and{" "}
              <span className="text-[#0a0808]">Delivered</span>.
            </p>

            {/* Prominent Boxed Copyable Order ID */}
            <div className="mt-7 inline-flex flex-col sm:flex-row items-center gap-3 sm:gap-5 px-6 py-4 rounded-xl bg-[var(--background)] border border-gray-200">
              <div className="text-center sm:text-left">
                <p className="text-[11px] uppercase tracking-[0.14em] text-stone-500 font-medium">
                  Order ID
                </p>
                <p
                  data-testid="guest-order-id"
                  className="font-mono text-xl sm:text-2xl font-semibold tracking-[0.08em] text-[#0a0808] mt-0.5 select-all"
                >
                  {guestOrder.orderNumber}
                </p>
              </div>

              <button
                type="button"
                onClick={() => handleCopyOrderId(guestOrder.orderNumber)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-stone-300 bg-white hover:border-[#0a0808] text-xs font-medium text-[#0a0808] transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check size={14} className="text-emerald-700" />
                    <span className="text-emerald-700">Copied!</span>
                  </>
                ) : (
                  <>
                    <Copy size={14} className="text-stone-600" />
                    <span>Copy Order ID</span>
                  </>
                )}
              </button>
            </div>

            {isCOD && (
              <div className="mt-5 max-w-lg mx-auto px-4 py-3 rounded-lg bg-[var(--background)] border border-gray-200 text-xs text-stone-700">
                Cash on Delivery selected — please keep{" "}
                <span className="font-semibold text-[#0a0808]">
                  {formatGBP(guestOrder.totalAmount)}
                </span>{" "}
                ready in cash upon delivery.
              </div>
            )}

            {/* Primary & Secondary Actions */}
            <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
              <Link
                href={`/track-order?id=${encodeURIComponent(guestOrder.orderNumber)}`}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-lg bg-[#0a0808] hover:bg-[#221f1e] text-white text-sm font-medium transition-colors"
              >
                <span>Track My Order</span>
                <ArrowRight size={15} />
              </Link>

              <Link
                href="/"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-lg border border-stone-300 bg-white hover:border-[#0a0808] text-[#0a0808] text-sm font-medium transition-colors"
              >
                <span>Continue Shopping</span>
              </Link>
            </div>
          </div>

          {/* Order Details & Summary Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Itemized Order + Masked Delivery Summary */}
            <div className="lg:col-span-7 space-y-6">
              <div className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-7">
                <div className="flex items-center justify-between pb-4 border-b border-stone-200">
                  <h2 className="font-serif text-lg font-normal text-[#0a0808]">
                    Order Items
                  </h2>
                  <span className="text-xs text-stone-500">
                    {guestOrder.items?.length || 0}{" "}
                    {(guestOrder.items?.length || 0) === 1 ? "item" : "items"}
                  </span>
                </div>

                <ul className="divide-y divide-stone-200">
                  {(guestOrder.items || []).map((item, idx) => (
                    <li
                      key={`${item.title}-${idx}`}
                      className="py-4 flex items-start justify-between gap-4"
                    >
                      <div className="flex items-start gap-4 min-w-0">
                        <div className="relative w-20 h-24 rounded-lg overflow-hidden border border-gray-200 bg-[var(--surface-muted)] shrink-0 flex items-center justify-center">
                          <OrderSuccessItemImage
                            candidates={[item.image]}
                            alt={item.title || "Product"}
                            sizes="80px"
                            className="object-cover object-top"
                          />
                        </div>

                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#0a0808] leading-snug line-clamp-2">
                            {item.title}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-xs text-stone-500">
                            {item.size && <span>Size: {item.size}</span>}
                            {item.color && <span>Color: {item.color}</span>}
                            <span>Qty: {item.quantity}</span>
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-sm font-medium text-[#0a0808]">
                          {formatGBP(Number(item.price || 0) * Number(item.quantity || 1))}
                        </p>
                        {item.quantity > 1 && (
                          <p className="text-[11px] text-stone-400 mt-0.5">
                            {formatGBP(item.price)} each
                          </p>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Masked Delivery Summary (UK GDPR privacy-safe) */}
              {guestOrder.deliverySummary && (
                <div className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-7">
                  <div className="flex items-center gap-2 mb-3">
                    <MapPin size={16} className="text-[#b08a78]" />
                    <h2 className="font-serif text-lg font-normal text-[#0a0808]">
                      Delivery Destination
                    </h2>
                  </div>
                  <div className="text-sm text-stone-600 space-y-1">
                    {guestOrder.deliverySummary.recipient && (
                      <p className="font-medium text-[#0a0808]">
                        {guestOrder.deliverySummary.recipient}
                      </p>
                    )}
                    {deliveryLine && <p>{deliveryLine}</p>}
                  </div>
                  <p className="text-[11px] text-stone-400 mt-3 flex items-center gap-1.5">
                    <Mail size={12} className="shrink-0" />
                    <span>
                      Your full delivery address and itemized PDF invoice are included in your confirmation email.
                    </span>
                  </p>
                </div>
              )}
            </div>

            {/* Right: GBP Summary */}
            <div className="lg:col-span-5 bg-white border border-stone-200 rounded-2xl p-6 sm:p-7 space-y-5">
              <h2 className="font-serif text-lg font-normal text-[#0a0808] pb-4 border-b border-stone-200">
                Payment Summary
              </h2>

              <div className="space-y-3 text-sm">
                <div className="flex justify-between text-stone-600">
                  <span>Payment Method</span>
                  <span className="font-medium text-[#0a0808]">
                    {formatPaymentMethodLabel(guestOrder.paymentMethod)}
                  </span>
                </div>

                <div className="flex justify-between text-stone-600">
                  <span>Subtotal</span>
                  <span className="text-[#0a0808]">{formatGBP(guestOrder.subtotal)}</span>
                </div>

                {Number(guestOrder.discountTotal || 0) > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span>-{formatGBP(guestOrder.discountTotal)}</span>
                  </div>
                )}

                <div className="flex justify-between text-stone-600">
                  <span>Shipping</span>
                  <span className="text-[#0a0808]">
                    {Number(guestOrder.shippingCost || 0) > 0
                      ? formatGBP(guestOrder.shippingCost)
                      : "Free"}
                  </span>
                </div>

                {Number(guestOrder.charityAmount || 0) > 0 && (
                  <div className="flex justify-between text-stone-600">
                    <span>Charity Donation</span>
                    <span className="text-[#0a0808]">
                      +{formatGBP(guestOrder.charityAmount)}
                    </span>
                  </div>
                )}

                <div className="pt-4 border-t border-stone-200 flex justify-between items-baseline">
                  <span className="text-sm font-medium text-[#0a0808]">
                    {isCOD ? "Total Due on Delivery" : "Total Paid"}
                  </span>
                  <span className="text-lg font-semibold text-[#0a0808]">
                    {formatGBP(guestOrder.totalAmount)}
                  </span>
                </div>
              </div>

              {resolvedInvoiceUrl && (
                <a
                  href={resolvedInvoiceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-stone-200 hover:border-[#b08a78] text-xs font-medium text-[#0a0808] hover:text-[#967262] transition-colors"
                >
                  <FileText size={14} />
                  <span>Download PDF Invoice</span>
                </a>
              )}
            </div>
          </div>
        </section>
      </div>
    );
  }

  // ========================== NOT FOUND STATE ==========================
  if (!order)
    return (
      <section className="flex flex-col justify-center items-center min-h-[60vh] text-center p-6 bg-[var(--background)]">
        <ShoppingBag size={44} className="text-[#b08a78] mb-4" strokeWidth={1.5} />
        <h2 className="font-serif text-2xl font-normal text-[#0a0808] mb-2">
          Order not found
        </h2>
        <p className="text-sm text-stone-500 mb-6 max-w-sm">
          We couldn&apos;t find the order you&apos;re looking for. If you checked out as a guest, you can look up your order using your Order ID.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/track-order"
            className="px-6 py-3 bg-[#0a0808] text-white rounded-lg text-sm font-medium hover:bg-[#221f1e] transition-colors"
          >
            Track an Order
          </Link>
          <Link
            href="/"
            className="px-6 py-3 border border-stone-300 bg-white text-[#0a0808] rounded-lg text-sm font-medium hover:border-[#0a0808] transition-colors"
          >
            Back to Shop
          </Link>
        </div>

        <PopupAlert
          type={popUpAlertData.type as any}
          message={popUpAlertData.message}
          confirmText="OK"
          onConfirm={() =>
            setPopUpAlertData((prev) => ({ ...prev, isOpen: false }))
          }
          show={popUpAlertData.isOpen}
        />
      </section>
    );

  // ========================== AUTHENTICATED ACCOUNT ORDER CONFIRMATION VIEW ==========================
  return (
    <section className="max-w-7xl mx-auto px-5 lg:px-10 py-16 bg-[var(--soft-gray)]/30 rounded-2xl">
      {/* Hero Section */}
      <div className="text-center mb-8">
        <div className="flex justify-center mb-3">
          <div className="bg-white shadow-sm rounded-full p-3 border border-[var(--soft-gray)] flex items-center justify-center">
            <CheckCircle2 size={48} className="text-[var(--brand-secondary)]" />
          </div>
        </div>

        <h1 className="text-2xl md:text-3xl font-bold text-[var(--text-primary)] leading-tight mb-1">
          Order Confirmed
        </h1>
        <p className="text-[var(--text-secondary)] text-base">
          Thank you for your purchase!
        </p>
        <p className="text-[var(--text-muted)] text-sm mt-1">
          Your order{" "}
          <span className="font-medium text-[var(--brand-primary)]">
            {order.orderNumber || `#${order.id}`}
          </span>{" "}
          has been successfully placed.
        </p>

        {order?.paymentMethod?.toLowerCase() === "cod" && (
          <div className="mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-medium shadow-2xs">
            <CheckCircle size={16} className="text-emerald-600 shrink-0" />
            <span>
              Cash on Delivery (COD) — Please keep <b>£{Number(order.totalAmount || 0).toFixed(2)}</b> ready in cash upon delivery.
            </span>
          </div>
        )}
        {order?.couponCode && (order.couponDiscount ?? 0) > 0 && (
          <p className="mt-3 text-sm text-green-600 flex items-center justify-center gap-2">
            <CheckCircle size={16} className="text-green-500" />
            You saved <b>£{Number(order.couponDiscount || 0).toFixed(2)}</b> using coupon{" "}
            <b>{order.couponCode}</b>!
          </p>
        )}

        {(order.referralDiscount ?? 0) > 0 && (
          <p className="mt-3 text-sm text-green-600 flex items-center justify-center gap-2">
            <CheckCircle size={16} className="text-green-500" />
            You saved <b>£{Number(order.referralDiscount).toFixed(2)}</b> with a referral discount!
          </p>
        )}
      </div>

      {/* Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-10">
        {/* Items */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-[var(--soft-gray)] p-6 md:p-8 shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-6 tracking-tight">
            Items in your order
          </h2>

          <ul className="divide-y divide-[var(--soft-gray)]">
            {(order.orderItems || []).map((item, index) => {
              const itemCandidates = [
                item?.selectedVariantData?.imageUrl,
                item?.selectedVariantData?.variantImages?.[0]?.url,
                item?.product?.productimage?.[0]?.url,
              ];

              return (
                <li
                  key={item.id || index}
                  className="flex justify-between items-start gap-4 py-5"
                >
                  <div className="flex gap-4">
                    <div className="relative w-28 aspect-square rounded-xl overflow-hidden border border-[var(--soft-gray)] bg-white flex-shrink-0">
                      <OrderSuccessItemImage
                        candidates={itemCandidates}
                        alt={item.product?.title || "Product"}
                        sizes="112px"
                        className="object-contain p-2"
                      />
                    </div>

                    <div className="flex flex-col justify-center">
                      <p className="font-medium text-[var(--text-primary)] text-base line-clamp-2">
                        {item.product?.title || "Product"}
                      </p>

                      {(item.selectedVariantData?.colorName ||
                        item.selectedVariantData?.sizeName) && (
                        <div className="text-xs text-[var(--text-secondary)] mt-1.5 flex flex-wrap items-center gap-2">
                          {item.selectedVariantData?.colorName && (
                            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-gray-50 border border-gray-200 font-medium text-gray-700">
                              Color: {item.selectedVariantData.colorName}
                              {item.selectedVariantData.hexCode && (
                                <span
                                  className="inline-block w-3 h-3 rounded-full border border-gray-300 shadow-2xs"
                                  style={{
                                    backgroundColor:
                                      item.selectedVariantData.hexCode,
                                  }}
                                />
                              )}
                            </span>
                          )}
                          {item.selectedVariantData?.sizeName && (
                            <span className="px-2 py-0.5 rounded-md bg-gray-50 border border-gray-200 font-medium text-gray-700">
                              Size: {item.selectedVariantData.sizeName}
                            </span>
                          )}
                        </div>
                      )}
                      <p className="text-[var(--text-muted)] text-sm mt-1.5">
                        Qty:{" "}
                        <span className="font-semibold text-[var(--text-primary)]">
                          {item.quantity}
                        </span>
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    <div className="font-semibold text-base text-[var(--brand-primary)] whitespace-nowrap">
                      £{Number(item.price || 0).toFixed(2)}
                    </div>
                    {item.quantity > 1 && (
                      <div className="text-xs text-[var(--text-muted)]">
                        £{(Number(item.price || 0) * item.quantity).toFixed(2)} total
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>

          {/* Delivery Address Card */}
          {order.address1 && (
            <div className="mt-8 pt-6 border-t border-[var(--soft-gray)]">
              <h3 className="text-base font-semibold text-[var(--text-primary)] mb-3 flex items-center gap-2">
                <MapPin size={18} className="text-[var(--brand-primary)]" />
                Delivery Address
              </h3>
              <div className="text-sm text-[var(--text-secondary)] space-y-1 bg-[var(--soft-gray)]/20 p-4 rounded-xl border border-[var(--soft-gray)]">
                <p className="font-medium text-[var(--text-primary)]">
                  {order.firstName} {order.lastName}
                </p>
                <p>{order.address1}</p>
                {order.address2 && <p>{order.address2}</p>}
                <p>
                  {order.city}, {order.country} {order.postalCode}
                </p>
                {order.phone && (
                  <p className="flex items-center gap-1.5 pt-1 text-xs text-[var(--text-muted)]">
                    <Phone size={13} /> {order.phone}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Summary */}
        <div className="bg-white rounded-2xl border border-[var(--soft-gray)] p-6 md:p-8 lg:sticky lg:top-20 h-fit shadow-sm">
          <h2 className="text-lg font-semibold text-[var(--text-primary)] mb-6 tracking-tight">
            Order Summary
          </h2>

          <div className="space-y-4 text-[var(--text-primary)]">
            <div className="flex justify-between">
              <span>Subtotal</span>
              <span>£{Number(order.subtotal ?? order.totalAmount ?? 0).toFixed(2)}</span>
            </div>
            {order.couponCode && (order.couponDiscount ?? 0) > 0 && (
              <div className="flex justify-between text-[var(--brand-secondary)]">
                <span className="flex items-center gap-1">
                  <Tag size={14} /> Coupon ({order.couponCode})
                </span>
                <span>-£{Number(order.couponDiscount || 0).toFixed(2)}</span>
              </div>
            )}

            {Number(order.referralDiscount) > 0 && (
              <div className="flex justify-between text-green-700 text-sm">
                <span className="flex items-center gap-1">
                  <Tag size={14} /> Referral Discount
                </span>
                <span>-£{Number(order.referralDiscount).toFixed(2)}</span>
              </div>
            )}

            <div className="flex justify-between text-sm">
              <span>Shipping</span>
              <span>
                {Number(order.shippingCost || 0) > 0 ? (
                  `£${Number(order.shippingCost).toFixed(2)}`
                ) : (
                  <span className="text-[var(--text-muted)]">Free</span>
                )}
              </span>
            </div>

            {Number(order?.charityAmount || 0) > 0 && (
              <div className="flex justify-between text-sm text-[var(--text-primary)]">
                <span>Charity Donation</span>
                <span className="text-green-700 font-medium">
                  +£{Number(order?.charityAmount).toFixed(2)}
                </span>
              </div>
            )}

            <div className="border-t border-[var(--soft-gray)] pt-3 flex justify-between font-semibold text-lg text-[var(--brand-primary)]">
              <span>
                {order?.paymentMethod?.toLowerCase() === "cod"
                  ? "Total Due on Delivery"
                  : "Total Paid"}
              </span>
              <span>£{Number(order.totalAmount || 0).toFixed(2)}</span>
            </div>
          </div>

          <div className="mt-8 flex flex-col gap-3">
            <Link
              href="/"
              className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 bg-[var(--brand-primary)] text-white rounded-full font-semibold hover:bg-[var(--brand-secondary)] transition"
            >
              <ShoppingBag size={20} />
              Continue Shopping
            </Link>

            {session?.user?.token && (
              <Link
                href={`/orders/${order.id}`}
                className="w-full inline-flex items-center justify-center gap-2 px-6 py-3 border border-[var(--brand-primary)] text-[var(--brand-primary)] rounded-full font-semibold hover:bg-[var(--brand-primary)] hover:text-white transition"
              >
                View Order Details
              </Link>
            )}
          </div>
        </div>
      </div>

      <PopupAlert
        type={popUpAlertData.type as any}
        message={popUpAlertData.message}
        confirmText="OK"
        onConfirm={() =>
          setPopUpAlertData((prev) => ({ ...prev, isOpen: false }))
        }
        show={popUpAlertData.isOpen}
      />
    </section>
  );
}

export default function OrderSuccessPage() {
  return (
    <Suspense
      fallback={
        <section className="flex justify-center items-center min-h-[60vh] bg-[var(--background)]">
          <Loader />
        </section>
      }
    >
      <OrderSuccessContent />
    </Suspense>
  );
}
