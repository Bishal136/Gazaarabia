"use client";

import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  MapPin,
  Package,
  Search,
  ShieldCheck,
  Truck,
  X,
} from "lucide-react";
import { formatGBP } from "@/lib/utils/shipping";

// ============================================================================
// TYPES & CONSTANTS
// ============================================================================

interface TrackedOrderItem {
  title: string;
  image?: string | null;
  size?: string | null;
  color?: string | null;
  quantity: number;
  price: number;
}

interface TrackedOrderDeliverySummary {
  recipient?: string | null;
  city?: string | null;
  country?: string | null;
  maskedPostcode?: string | null;
}

interface TrackedOrderData {
  orderNumber: string;
  status: string;
  createdAt?: string | null;
  updatedAt?: string | null;
  paymentMethod?: string | null;
  subtotal: number;
  shippingCost: number;
  discountTotal?: number;
  charityAmount?: number;
  totalAmount: number;
  carrier?: string | null;
  trackingNumber?: string | null;
  invoiceUrl?: string | null;
  deliverySummary?: TrackedOrderDeliverySummary | null;
  items: TrackedOrderItem[];
}

const GUEST_ORDER_ID_REGEX =
  /^GA-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/;

const VIDEO_EXTENSIONS = /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i;

const TRACKING_STAGES = [
  { key: "received", label: "Order Received", caption: "Confirmed" },
  { key: "preparing", label: "Preparing", caption: "Being packed" },
  { key: "shipped", label: "Shipped", caption: "With courier" },
  { key: "delivered", label: "Delivered", caption: "Completed" },
] as const;

// ============================================================================
// HELPERS
// ============================================================================

function normalizeOrderId(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

function getSafeImageUrl(url?: string | null): string {
  if (!url || typeof url !== "string") return "/placeholder.png";
  const trimmed = url.trim();
  if (!trimmed || VIDEO_EXTENSIONS.test(trimmed)) return "/placeholder.png";
  return trimmed;
}

function formatOrderDate(dateInput?: string | null): string {
  if (!dateInput) return "";
  const parsed = new Date(dateInput);
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(parsed);
}

function formatPaymentMethod(method?: string | null): string {
  const normalized = String(method || "").toLowerCase().trim();
  if (normalized === "stripe" || normalized === "card") return "Card Payment";
  if (normalized === "paypal") return "PayPal";
  if (normalized === "cod" || normalized === "cash_on_delivery") return "Cash on Delivery";
  if (!normalized) return "Confirmed";
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

function resolveOrderStage(status?: string | null): {
  stageIndex: number;
  isCancelled: boolean;
  isRefunded: boolean;
  label: string;
  pillClass: string;
} {
  const s = String(status || "").toLowerCase().trim();

  if (s === "cancelled" || s === "canceled") {
    return {
      stageIndex: -1,
      isCancelled: true,
      isRefunded: false,
      label: "Cancelled",
      pillClass: "bg-stone-100 text-stone-700 border-stone-300",
    };
  }

  if (s === "refunded") {
    return {
      stageIndex: -1,
      isCancelled: false,
      isRefunded: true,
      label: "Refunded",
      pillClass: "bg-stone-100 text-stone-700 border-stone-300",
    };
  }

  if (s === "delivered" || s === "completed") {
    return {
      stageIndex: 3,
      isCancelled: false,
      isRefunded: false,
      label: "Delivered",
      pillClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
    };
  }

  if (s === "shipped" || s === "dispatched" || s === "in_transit" || s === "out_for_delivery") {
    return {
      stageIndex: 2,
      isCancelled: false,
      isRefunded: false,
      label: "Shipped",
      pillClass: "bg-slate-100 text-slate-800 border-slate-300",
    };
  }

  if (s === "processing" || s === "confirmed" || s === "packed" || s === "preparing") {
    return {
      stageIndex: 1,
      isCancelled: false,
      isRefunded: false,
      label: "Preparing",
      pillClass: "bg-stone-100 text-[#0a0808] border-stone-300",
    };
  }

  return {
    stageIndex: 0,
    isCancelled: false,
    isRefunded: false,
    label: "Order Received",
    pillClass: "bg-stone-100 text-[#0a0808] border-stone-200",
  };
}

function getCarrierTrackingUrl(carrier?: string | null, trackingNumber?: string | null): string | null {
  const num = String(trackingNumber || "").trim();
  if (!num) return null;
  const encoded = encodeURIComponent(num);
  const c = String(carrier || "").toLowerCase().trim();

  if (c.includes("royal mail") || c.includes("royalmail")) {
    return `https://www.royalmail.com/track-your-item#/tracking-results/${encoded}`;
  }
  if (c.includes("evri") || c.includes("hermes")) {
    return `https://www.evri.com/track/parcel/${encoded}`;
  }
  if (c.includes("dpd")) {
    return `https://www.dpd.co.uk/apps/tracking/?reference=${encoded}`;
  }
  if (c.includes("dhl")) {
    return `https://www.dhl.com/gb-en/home/tracking/tracking-express.html?submit=1&tracking-id=${encoded}`;
  }
  if (c.includes("ups")) {
    return `https://www.ups.com/track?loc=en_GB&tracknum=${encoded}`;
  }
  if (c.includes("fedex") || c.includes("fed ex")) {
    return `https://www.fedex.com/fedextrack/?trknbr=${encoded}`;
  }
  if (c.includes("parcelforce") || c.includes("parcel force")) {
    return `https://www.parcelforce.com/track-trace?trackNumber=${encoded}`;
  }
  if (c.includes("yodel")) {
    return `https://www.yodel.co.uk/tracking/${encoded}`;
  }

  return `https://parcelsapp.com/en/tracking/${encoded}`;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    document.body.removeChild(textarea);
    return true;
  } catch {
    return false;
  }
}

// ============================================================================
// SUBCOMPONENTS
// ============================================================================

function OrderItemThumbnail({ src, alt }: { src?: string | null; alt: string }) {
  const [imgSrc, setImgSrc] = useState<string>(() => getSafeImageUrl(src));

  useEffect(() => {
    setImgSrc(getSafeImageUrl(src));
  }, [src]);

  return (
    <div className="relative h-20 w-16 shrink-0 overflow-hidden rounded-lg border border-gray-200 bg-[var(--surface-muted)]">
      <Image
        src={imgSrc}
        alt={alt}
        fill
        unoptimized
        sizes="64px"
        className="object-cover"
        onError={() => {
          if (imgSrc !== "/placeholder.png") setImgSrc("/placeholder.png");
        }}
      />
    </div>
  );
}

// ============================================================================
// MAIN CONTENT (wrapped in Suspense for useSearchParams)
// ============================================================================

function TrackOrderContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [orderIdInput, setOrderIdInput] = useState("");
  const [orderData, setOrderData] = useState<TrackedOrderData | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<"order" | "tracking" | null>(null);

  const lastFetchedIdRef = useRef<string | null>(null);
  const activeRequestRef = useRef(0);

  const fetchTrackedOrder = useCallback(async (rawOrderId: string) => {
    const normalized = normalizeOrderId(rawOrderId);
    if (!normalized) {
      setErrorMessage("Please enter your Order ID from your confirmation email.");
      setOrderData(null);
      return;
    }

    if (!GUEST_ORDER_ID_REGEX.test(normalized)) {
      setErrorMessage("Please enter a valid Gazaarabia Order ID (e.g. GA-84K9-2XM7).");
      setOrderData(null);
      return;
    }

    const requestId = ++activeRequestRef.current;
    lastFetchedIdRef.current = normalized;
    setLoading(true);
    setErrorMessage(null);

    try {
      const response = await fetch(
        `/api/front-end/orders/track?orderId=${encodeURIComponent(normalized)}`,
        {
          method: "GET",
          cache: "no-store",
        }
      );

      const json = await response.json().catch(() => null);
      if (requestId !== activeRequestRef.current) return;

      if (!response.ok || !json?.success || !json?.data) {
        setOrderData(null);
        if (response.status === 404) {
          setErrorMessage(
            json?.message ||
              "We couldn't find an order with that ID. Please double-check your confirmation email."
          );
        } else if (response.status === 429) {
          setErrorMessage(
            json?.message ||
              "Too many lookup attempts. Please wait a few minutes and try again."
          );
        } else {
          setErrorMessage(
            json?.message || "Please enter a valid Gazaarabia Order ID (e.g. GA-84K9-2XM7)."
          );
        }
        return;
      }

      setOrderData(json.data as TrackedOrderData);
    } catch {
      if (requestId !== activeRequestRef.current) return;
      setOrderData(null);
      setErrorMessage("Unable to check your order right now. Please try again shortly.");
    } finally {
      if (requestId === activeRequestRef.current) {
        setLoading(false);
      }
    }
  }, []);

  // Auto-lookup when `?id=GA-XXXX-XXXX` is present in the URL
  useEffect(() => {
    const urlId = searchParams.get("id") || searchParams.get("orderId");
    if (!urlId) return;

    const normalized = normalizeOrderId(urlId);
    setOrderIdInput(normalized);

    if (normalized && lastFetchedIdRef.current !== normalized) {
      fetchTrackedOrder(normalized);
    }
  }, [searchParams, fetchTrackedOrder]);

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const normalized = normalizeOrderId(orderIdInput);
    setOrderIdInput(normalized);

    if (!normalized) {
      setErrorMessage("Please enter your Order ID from your confirmation email.");
      setOrderData(null);
      return;
    }

    if (!GUEST_ORDER_ID_REGEX.test(normalized)) {
      setErrorMessage("Please enter a valid Gazaarabia Order ID (e.g. GA-84K9-2XM7).");
      setOrderData(null);
      return;
    }

    // Update URL cleanly without jumping scroll position
    const currentUrlId = normalizeOrderId(searchParams.get("id") || "");
    if (currentUrlId !== normalized) {
      router.replace(`/track-order?id=${encodeURIComponent(normalized)}`, { scroll: false });
    }

    fetchTrackedOrder(normalized);
  };

  const handleClearInput = () => {
    setOrderIdInput("");
    setErrorMessage(null);
    setOrderData(null);
    lastFetchedIdRef.current = null;
    if (searchParams.get("id") || searchParams.get("orderId")) {
      router.replace("/track-order", { scroll: false });
    }
  };

  const handleCopy = async (value: string, key: "order" | "tracking") => {
    const ok = await copyTextToClipboard(value);
    if (!ok) return;
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2000);
  };

  const stageInfo = orderData ? resolveOrderStage(orderData.status) : null;
  const trackingUrl = orderData
    ? getCarrierTrackingUrl(orderData.carrier, orderData.trackingNumber)
    : null;

  const deliveryParts = orderData?.deliverySummary
    ? [
        orderData.deliverySummary.recipient,
        orderData.deliverySummary.city,
        orderData.deliverySummary.maskedPostcode,
      ].filter((part): part is string => Boolean(part && part.trim()))
    : [];

  const placedDate = formatOrderDate(orderData?.createdAt);
  const updatedDate = formatOrderDate(orderData?.updatedAt);
  const hasCourierBox = Boolean(
    orderData && (orderData.carrier?.trim() || orderData.trackingNumber?.trim())
  );

  return (
    <div className="min-h-[calc(100vh-80px)] bg-[var(--background)] text-[#0a0808] font-sans pt-10 sm:pt-14 pb-20 sm:pb-24 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto">
        {/* 1-BOX LOOKUP CARD */}
        <section className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-10 shadow-[0_2px_20px_rgba(10,8,8,0.03)]">
          <div className="text-center max-w-xl mx-auto">
            <p className="text-[11px] font-medium uppercase tracking-[0.22em] text-[#b08a78] mb-2.5">
              Order Tracking
            </p>
            <h1 className="font-serif text-3xl sm:text-4xl font-normal tracking-tight text-[#0a0808]">
              Track Your Order
            </h1>
            <p className="mt-3 text-sm text-stone-600 leading-relaxed">
              Enter your Order ID from your confirmation email to check live delivery progress.
            </p>
          </div>

          <form onSubmit={handleSubmit} noValidate className="mt-7 max-w-xl mx-auto">
            <label htmlFor="track-order-id" className="sr-only">
              Order ID
            </label>
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search
                  size={17}
                  className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-stone-400"
                />
                <input
                  id="track-order-id"
                  name="orderId"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={orderIdInput}
                  onChange={(e) => {
                    setOrderIdInput(e.target.value.toUpperCase());
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="e.g. GA-84K9-2XM7"
                  aria-invalid={Boolean(errorMessage)}
                  aria-describedby={errorMessage ? "track-order-error" : undefined}
                  className={`no-focus-ring w-full h-12 rounded-xl border bg-[var(--background)] pl-11 pr-10 text-sm font-medium tracking-[0.08em] text-[#0a0808] placeholder:font-normal placeholder:tracking-normal placeholder:text-stone-400 transition-colors focus:bg-white ${
                    errorMessage
                      ? "border-rose-300 focus:border-rose-500"
                      : "border-stone-200 focus:border-[#0a0808]"
                  }`}
                />
                {orderIdInput && (
                  <button
                    type="button"
                    onClick={handleClearInput}
                    aria-label="Clear Order ID"
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-stone-400 hover:text-[#0a0808] transition-colors"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>

              <button
                type="submit"
                disabled={loading}
                className="h-12 px-7 rounded-xl bg-[#0a0808] hover:bg-[#1f1c1b] disabled:opacity-60 text-white text-xs font-semibold uppercase tracking-[0.16em] transition-colors inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
              >
                {loading ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    <span>Checking</span>
                  </>
                ) : (
                  <span>Track Order</span>
                )}
              </button>
            </div>

            {errorMessage && (
              <div
                id="track-order-error"
                role="alert"
                className="mt-3.5 flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 text-xs sm:text-sm text-rose-800"
              >
                <AlertCircle size={16} className="mt-0.5 shrink-0 text-rose-600" />
                <span>{errorMessage}</span>
              </div>
            )}
          </form>

          {!orderData && !loading && (
            <p className="mt-6 text-center text-xs text-stone-500">
              Can&apos;t find your Order ID? Check your spam folder or{" "}
              <Link
                href="/contact"
                className="text-[#0a0808] underline underline-offset-4 decoration-stone-300 hover:decoration-[#b08a78] hover:text-[#b08a78] transition-colors"
              >
                contact our team
              </Link>
              .
            </p>
          )}
        </section>

        {/* LOADING SKELETON */}
        {loading && !orderData && (
          <div className="mt-6 bg-white border border-stone-200 rounded-2xl p-6 sm:p-10 animate-pulse">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-stone-100">
              <div className="space-y-2">
                <div className="h-3 w-20 bg-stone-200 rounded" />
                <div className="h-6 w-44 bg-stone-200 rounded" />
              </div>
              <div className="h-7 w-28 bg-stone-200 rounded-full" />
            </div>
            <div className="py-8 grid grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="space-y-2">
                  <div className="h-8 w-8 rounded-full bg-stone-200 mx-auto" />
                  <div className="h-3 w-20 bg-stone-200 rounded mx-auto" />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* LIVE ORDER TRACKING RESULT VIEW */}
        {orderData && stageInfo && (
          <section className="mt-6 space-y-5">
            <div className="bg-white border border-stone-200 rounded-2xl overflow-hidden shadow-[0_2px_20px_rgba(10,8,8,0.03)]">
              {/* RESULT HEADER BAR */}
              <div className="px-6 sm:px-8 py-6 border-b border-gray-200 bg-[var(--background)] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <span className="text-[10px] font-medium uppercase tracking-[0.2em] text-stone-500">
                    Order Reference
                  </span>
                  <div className="mt-1 flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-lg sm:text-xl font-semibold tracking-[0.06em] text-[#0a0808]">
                      {orderData.orderNumber}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy(orderData.orderNumber, "order")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1 text-[11px] font-medium text-stone-700 hover:border-[#0a0808] hover:text-[#0a0808] transition-colors cursor-pointer"
                    >
                      {copiedKey === "order" ? (
                        <>
                          <Check size={12} className="text-emerald-700" />
                          <span className="text-emerald-700">Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy size={12} />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-stone-500">
                    {placedDate && <span>Placed {placedDate}</span>}
                    {placedDate && orderData.paymentMethod && (
                      <span className="text-stone-300" aria-hidden="true">
                        &bull;
                      </span>
                    )}
                    {orderData.paymentMethod && (
                      <span className="inline-flex items-center rounded-md border border-stone-200 bg-white px-2 py-0.5 text-[11px] font-medium text-stone-700">
                        {formatPaymentMethod(orderData.paymentMethod)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-col sm:items-end gap-1">
                  <span
                    className={`inline-flex items-center self-start sm:self-end rounded-full border px-3.5 py-1 text-xs font-medium tracking-wide ${stageInfo.pillClass}`}
                  >
                    {stageInfo.label}
                  </span>
                  {updatedDate && (
                    <span className="text-[11px] text-stone-400">
                      Updated {updatedDate}
                    </span>
                  )}
                </div>
              </div>

              {/* 4-STAGE VISUAL PROGRESS BAR OR CANCELLED/REFUNDED BANNER */}
              <div className="px-6 sm:px-8 py-7 border-b border-stone-100">
                {stageInfo.isCancelled || stageInfo.isRefunded ? (
                  <div className="rounded-xl border border-gray-200 bg-[var(--background)] p-5 flex items-start gap-3.5">
                    <div className="h-9 w-9 rounded-full bg-stone-200/80 text-stone-700 flex items-center justify-center shrink-0">
                      <AlertCircle size={18} />
                    </div>
                    <div>
                      <h2 className="font-serif text-lg text-[#0a0808]">
                        {stageInfo.isRefunded ? "Order Refunded" : "Order Cancelled"}
                      </h2>
                      <p className="mt-1 text-sm text-stone-600 leading-relaxed">
                        {stageInfo.isRefunded
                          ? "A refund has been issued for this order. Please allow 3–5 working days for funds to appear on your original payment method."
                          : "This order has been cancelled and will not be dispatched. Any eligible payment will be refunded to your original payment method."}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div>
                    {/* Desktop Horizontal 4-Stage Stepper */}
                    <div className="hidden sm:block">
                      <div className="relative">
                        {/* Connecting Rail */}
                        <div
                          className="absolute top-4 left-[12.5%] right-[12.5%] h-[2px] bg-stone-200"
                          aria-hidden="true"
                        />
                        <div
                          className="absolute top-4 left-[12.5%] h-[2px] bg-[#0a0808] transition-all duration-500"
                          style={{
                            width: `${(stageInfo.stageIndex / (TRACKING_STAGES.length - 1)) * 75}%`,
                          }}
                          aria-hidden="true"
                        />

                        <ol className="relative grid grid-cols-4 gap-2">
                          {TRACKING_STAGES.map((stage, idx) => {
                            const isCompleted = idx < stageInfo.stageIndex;
                            const isCurrent = idx === stageInfo.stageIndex;
                            const isReached = idx <= stageInfo.stageIndex;

                            return (
                              <li key={stage.key} className="flex flex-col items-center text-center">
                                <div
                                  className={`relative z-10 h-8 w-8 rounded-full flex items-center justify-center text-xs font-semibold transition-all ${
                                    isCompleted
                                      ? "bg-[#0a0808] text-white border border-[#0a0808]"
                                      : isCurrent
                                        ? "bg-[#0a0808] text-white ring-4 ring-[#b08a78]/25"
                                        : "bg-white text-stone-400 border border-stone-300"
                                  }`}
                                >
                                  {isCompleted || (isCurrent && idx === TRACKING_STAGES.length - 1) ? (
                                    <Check size={14} strokeWidth={2.5} />
                                  ) : (
                                    <span>{idx + 1}</span>
                                  )}
                                </div>
                                <span
                                  className={`mt-3 text-xs font-semibold tracking-wide ${
                                    isReached ? "text-[#0a0808]" : "text-stone-400"
                                  }`}
                                >
                                  {stage.label}
                                </span>
                                <span
                                  className={`mt-0.5 text-[11px] ${
                                    isCurrent ? "text-[#b08a78] font-medium" : "text-stone-400"
                                  }`}
                                >
                                  {stage.caption}
                                </span>
                              </li>
                            );
                          })}
                        </ol>
                      </div>
                    </div>

                    {/* Mobile Vertical 4-Stage Stepper */}
                    <ol className="sm:hidden space-y-4">
                      {TRACKING_STAGES.map((stage, idx) => {
                        const isCompleted = idx < stageInfo.stageIndex;
                        const isCurrent = idx === stageInfo.stageIndex;
                        const isReached = idx <= stageInfo.stageIndex;
                        const isLast = idx === TRACKING_STAGES.length - 1;

                        return (
                          <li key={stage.key} className="relative flex items-start gap-3.5">
                            {!isLast && (
                              <span
                                className={`absolute left-3.5 top-7 bottom-[-18px] w-[1.5px] ${
                                  idx < stageInfo.stageIndex ? "bg-[#0a0808]" : "bg-stone-200"
                                }`}
                                aria-hidden="true"
                              />
                            )}
                            <div
                              className={`relative z-10 h-7 w-7 rounded-full flex items-center justify-center text-[11px] font-semibold shrink-0 ${
                                isCompleted
                                  ? "bg-[#0a0808] text-white"
                                  : isCurrent
                                    ? "bg-[#0a0808] text-white ring-4 ring-[#b08a78]/25"
                                    : "bg-white text-stone-400 border border-stone-300"
                              }`}
                            >
                              {isCompleted || (isCurrent && isLast) ? (
                                <Check size={13} strokeWidth={2.5} />
                              ) : (
                                <span>{idx + 1}</span>
                              )}
                            </div>
                            <div className="pt-0.5">
                              <p
                                className={`text-sm font-medium ${
                                  isReached ? "text-[#0a0808]" : "text-stone-400"
                                }`}
                              >
                                {stage.label}
                              </p>
                              <p
                                className={`text-xs ${
                                  isCurrent ? "text-[#b08a78]" : "text-stone-400"
                                }`}
                              >
                                {stage.caption}
                              </p>
                            </div>
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                )}
              </div>

              {/* COURIER & TRACKING BOX (only when carrier or trackingNumber exists) */}
              {hasCourierBox && (
                <div className="px-6 sm:px-8 py-6 border-b border-gray-100 bg-[var(--background)]/70">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                    <div className="flex items-start gap-3.5">
                      <div className="h-10 w-10 rounded-xl border border-stone-200 bg-white flex items-center justify-center text-[#0a0808] shrink-0">
                        <Truck size={18} strokeWidth={1.75} />
                      </div>
                      <div>
                        <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-[#b08a78]">
                          Courier Tracking
                        </p>
                        <p className="mt-0.5 text-sm font-semibold text-[#0a0808]">
                          {orderData.carrier?.trim() || "Courier Assigned"}
                        </p>
                        {orderData.trackingNumber?.trim() ? (
                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs sm:text-sm text-stone-700 bg-white border border-stone-200 rounded-md px-2.5 py-0.5">
                              {orderData.trackingNumber.trim()}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                handleCopy(orderData.trackingNumber!.trim(), "tracking")
                              }
                              className="inline-flex items-center gap-1 text-xs font-medium text-stone-600 hover:text-[#0a0808] transition-colors cursor-pointer"
                            >
                              {copiedKey === "tracking" ? (
                                <>
                                  <Check size={12} className="text-emerald-700" />
                                  <span className="text-emerald-700">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy size={12} />
                                  <span>Copy number</span>
                                </>
                              )}
                            </button>
                          </div>
                        ) : (
                          <p className="mt-1 text-xs text-stone-500">
                            Tracking number will appear here once your parcel is scanned by the courier.
                          </p>
                        )}
                      </div>
                    </div>

                    {trackingUrl && (
                      <a
                        href={trackingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-xl bg-[#0a0808] hover:bg-[#1f1c1b] text-white text-xs font-semibold uppercase tracking-[0.14em] transition-colors shrink-0"
                      >
                        <span>
                          {orderData.carrier?.trim()
                            ? `Track with ${orderData.carrier.trim()}`
                            : "Track Parcel"}
                        </span>
                        <ExternalLink size={13} />
                      </a>
                    )}
                  </div>
                </div>
              )}

              {/* UK GDPR PRIVACY-MASKED DELIVERY SUMMARY */}
              <div className="px-6 sm:px-8 py-6 border-b border-stone-100">
                <div className="flex items-start gap-3.5">
                  <div className="h-9 w-9 rounded-xl border border-gray-200 bg-[var(--surface-muted)] flex items-center justify-center text-stone-700 shrink-0 mt-0.5">
                    <MapPin size={16} strokeWidth={1.75} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10px] font-medium uppercase tracking-[0.2em] text-stone-500">
                      Delivery Destination
                    </p>
                    <p className="mt-1 text-sm font-medium text-[#0a0808]">
                      Delivering to:{" "}
                      {deliveryParts.length > 0
                        ? deliveryParts.join(", ")
                        : orderData.deliverySummary?.country || "United Kingdom"}
                    </p>
                    {orderData.deliverySummary?.country &&
                      !deliveryParts.includes(orderData.deliverySummary.country) && (
                        <p className="mt-0.5 text-xs text-stone-500">
                          {orderData.deliverySummary.country}
                        </p>
                      )}
                    <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-stone-500">
                      <ShieldCheck size={13} className="text-[#b08a78] shrink-0" />
                      <span>
                        For your privacy, your full address and PDF invoice are kept in your
                        confirmation email.
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              {/* ITEMIZED ORDER LIST & GBP BREAKDOWN */}
              <div className="px-6 sm:px-8 py-6">
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-serif text-lg text-[#0a0808] flex items-center gap-2">
                    <Package size={17} strokeWidth={1.6} className="text-[#b08a78]" />
                    <span>Order Summary</span>
                  </h2>
                  <span className="text-xs text-stone-500">
                    {orderData.items.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0)}{" "}
                    {orderData.items.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0) ===
                    1
                      ? "item"
                      : "items"}
                  </span>
                </div>

                <ul className="divide-y divide-stone-100">
                  {orderData.items.map((item, idx) => {
                    const qty = Number(item.quantity) || 1;
                    const unitPrice = Number(item.price) || 0;
                    const variantMeta = [
                      item.size ? `Size ${item.size}` : null,
                      item.color ? item.color : null,
                    ].filter(Boolean);

                    return (
                      <li key={`${item.title}-${idx}`} className="py-4 first:pt-1 flex gap-4">
                        <OrderItemThumbnail src={item.image} alt={item.title} />
                        <div className="flex-1 min-w-0 flex flex-col justify-between">
                          <div>
                            <p className="text-sm font-medium text-[#0a0808] leading-snug">
                              {item.title}
                            </p>
                            {variantMeta.length > 0 && (
                              <p className="mt-1 text-xs text-stone-500">
                                {variantMeta.join(" · ")}
                              </p>
                            )}
                          </div>
                          <p className="mt-2 text-xs text-stone-500">
                            Qty {qty} &times; {formatGBP(unitPrice)}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-sm font-medium text-[#0a0808]">
                            {formatGBP(unitPrice * qty)}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {/* GBP TOTALS BREAKDOWN */}
                <div className="mt-4 pt-5 border-t border-stone-200 space-y-2.5 text-sm">
                  <div className="flex items-center justify-between text-stone-600">
                    <span>Subtotal</span>
                    <span>{formatGBP(orderData.subtotal)}</span>
                  </div>

                  {Number(orderData.discountTotal || 0) > 0 && (
                    <div className="flex items-center justify-between text-emerald-700">
                      <span>Discount</span>
                      <span>-{formatGBP(orderData.discountTotal)}</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-stone-600">
                    <span>Delivery</span>
                    <span>
                      {Number(orderData.shippingCost || 0) <= 0
                        ? "Free"
                        : formatGBP(orderData.shippingCost)}
                    </span>
                  </div>

                  {Number(orderData.charityAmount || 0) > 0 && (
                    <div className="flex items-center justify-between text-stone-600">
                      <span>The Ummah Fund Contribution</span>
                      <span>{formatGBP(orderData.charityAmount)}</span>
                    </div>
                  )}

                  <div className="pt-3 mt-1 border-t border-stone-200 flex items-baseline justify-between">
                    <span className="font-serif text-base text-[#0a0808]">Total Paid</span>
                    <span className="font-serif text-xl font-semibold text-[#0a0808]">
                      {formatGBP(orderData.totalAmount)}
                    </span>
                  </div>
                </div>
              </div>

              {/* SUPPORT FOOTER */}
              <div className="px-6 sm:px-8 py-4 bg-[var(--background)] border-t border-gray-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-stone-600">
                <span>Need assistance with your order or delivery?</span>
                <Link
                  href="/contact"
                  className="font-semibold uppercase tracking-[0.14em] text-[#0a0808] hover:text-[#b08a78] transition-colors underline underline-offset-4 decoration-stone-300"
                >
                  Contact Support
                </Link>
              </div>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

// ============================================================================
// SUSPENSE BOUNDARY PAGE EXPORT
// ============================================================================

function TrackOrderFallback() {
  return (
    <div className="min-h-[calc(100vh-80px)] bg-[var(--background)] pt-10 sm:pt-14 pb-20 px-4 sm:px-6">
      <div className="max-w-3xl mx-auto">
        <div className="bg-white border border-stone-200 rounded-2xl p-6 sm:p-10 animate-pulse">
          <div className="h-3 w-24 bg-stone-200 rounded mx-auto" />
          <div className="h-9 w-56 bg-stone-200 rounded mx-auto mt-3" />
          <div className="h-4 w-80 max-w-full bg-stone-200 rounded mx-auto mt-3" />
          <div className="mt-7 max-w-xl mx-auto flex flex-col sm:flex-row gap-3">
            <div className="h-12 flex-1 bg-stone-200 rounded-xl" />
            <div className="h-12 w-36 bg-stone-200 rounded-xl" />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function TrackOrderPage() {
  return (
    <Suspense fallback={<TrackOrderFallback />}>
      <TrackOrderContent />
    </Suspense>
  );
}
