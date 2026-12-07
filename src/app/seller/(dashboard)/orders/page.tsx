"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import {
  Search,
  Eye,
  X,
  ShoppingBag,
  DollarSign,
  Clock,
  CheckCircle,
  Check,
  Copy,
  Package,
  ChevronDown,
  Loader2,
  ExternalLink,
} from "lucide-react";
import Pagination from "@/components/seller/Pagination";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { ROUTES } from "@/constants/routes";
import SellerLoader from "@/components/seller/SellerLoader";
import { orderSellerService } from "@/lib/services/seller/orderSellerService";
import PopupAlert from "@/components/PopupAlert";

interface Variant {
  sku?: string;
  imageUrl?: string | null;
  color?: { name: string; hexCode?: string };
  size?: { name: string };
}

interface Product {
  id?: number | null;
  slug?: string | null;
  title: string;
  productimage?: { url: string }[];
}

interface OrderReview {
  rating: number;
  comment?: string | null;
  createdAt: string;
  product?: Product;
  variant?: Variant;
  user?: { name?: string; email?: string };
}

interface OrderItem {
  id: number;
  quantity: number;
  price: number;
  product: Product;
  variant?: Variant;
  reviewed: boolean;
  review?: OrderReview | null;
  commissionValue: number;
  commissionAmount: number;
  sellerEarning: number;
  payoutDays: number;
  isPayoutEligible: boolean;
  isPaidOut: boolean;
}

interface User {
  id: number | null;
  name: string;
  email: string;
}

interface Order {
  id: number;
  orderNumber?: string | null; // Public guest order ID (GA-XXXX-XXXX) --antigravity
  isGuestOrder?: boolean;
  guestEmail?: string | null;
  guestName?: string | null;
  guestPhone?: string | null;
  deliveryNotes?: string | null;
  carrier?: string | null;
  customer?: {
    name: string;
    email: string;
    phone?: string | null;
    isGuest?: boolean;
  };
  subOrder?: {
    fulfillmentStatus?: string;
    deliveryStatus?: string;
    carrier?: string | null;
    trackingNumber?: string | null;
  } | null;
  transactionId: string | null;
  paymentMethod: string;
  itemsTotal: number;
  charityAmount: number;
  discountTotal: number;
  totalAmount: number;
  status: string;
  trackingNumber?: string | null;
  createdAt: string;
  user: User | null;
  firstName: string;
  lastName: string | null;
  company?: string | null;
  address1: string;
  address2?: string | null;
  city: string;
  country: string;
  postalCode: string;
  phone?: string | null;
  orderItems: OrderItem[];
  couponDiscount: number;
  referralDiscount: number;
  shippingCost?: number;
  taxTotal?: number;
  coupon?: {
    code: string;
    discountType: string;
    discountValue: number;
    affiliateId?: number | null;
  } | null;
  affiliate?: {
    user: { name: string; email: string };
  } | null;
  charityAnonymous?: boolean;
  charityName?: string;
  charityEmail?: string;
}

interface OrderModalProps {
  order: Order;
  onClose: () => void;
  getStatusClass: (status: string) => string;
}

interface OrderProductsModalProps {
  order: Order;
  onClose: () => void;
  formatGBP: (amount: number) => string;
  getStatusClass: (status: string) => string;
}

// Resilient product thumbnail helper (guards against video URLs & broken loads) --antigravity
function resolveOrderItemImage(item?: OrderItem | null): string | null {
  if (!item) return null;
  const candidates = [
    item.variant?.imageUrl,
    ...(item.product?.productimage || []).map((img) => img?.url),
  ];
  for (const url of candidates) {
    if (typeof url === "string" && url.trim()) {
      const lower = url.trim().toLowerCase();
      const isVideo =
        /\.(mp4|webm|ogg|mov|m4v)(\?.*)?$/i.test(lower) ||
        lower.includes("/uploads/variant-videos/") ||
        lower.includes("/uploads/videos/");
      if (!isVideo) return url.trim();
    }
  }
  return null;
}

function ProductThumb({
  src,
  alt,
  sizeClass = "w-10 h-10",
  iconSize = 18,
}: {
  src: string | null;
  alt: string;
  sizeClass?: string;
  iconSize?: number;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        className={`${sizeClass} rounded-xl bg-gray-100 border border-gray-200/80 flex items-center justify-center text-gray-400 shrink-0`}
      >
        <Package size={iconSize} />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} rounded-xl bg-gray-50 border border-gray-200/80 overflow-hidden shrink-0`}
    >
      <img
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
}

export default function OrdersPage() {
  const router = useRouter();
  const { data: session, status } = useSession();
  const token = session?.user?.token;

  const [mounted, setMounted] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [orders, setOrders] = useState<Order[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [initialLoading, setInitialLoading] = useState(true);
  const [searchLoading, setSearchLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [selectedProductsOrder, setSelectedProductsOrder] = useState<Order | null>(null);
  const [updatingOrderId, setUpdatingOrderId] = useState<number | null>(null);
  const [popup, setPopup] = useState<{
    isOpen: boolean;
    message: string;
    type: "success" | "error" | "warning" | "";
  }>({
    isOpen: false,
    message: "",
    type: "",
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  // Auth redirects in effect to avoid router updates during render --antigravity
  useEffect(() => {
    if (status === "loading") return;
    if (status === "unauthenticated") {
      router.replace(ROUTES.SELLER.LOGIN);
    } else if (status === "authenticated" && session?.user?.role !== "seller") {
      router.replace(ROUTES.HOME);
    }
  }, [status, session?.user?.role, router]);

  // Lock body scroll while any modal portal is open --antigravity
  const isAnyModalOpen = Boolean(selectedOrder || selectedProductsOrder);
  useEffect(() => {
    if (!isAnyModalOpen || typeof document === "undefined") return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [isAnyModalOpen]);

  // Support optional carrier alongside trackingNumber when updating order status --antigravity
  const handleUpdateStatus = async (
    orderId: number,
    newStatus: string,
    trackingNumber?: string,
    carrier?: string
  ) => {
    if (status !== "authenticated") return;
    setUpdatingOrderId(orderId);
    try {
      let res: any;
      if (carrier !== undefined) {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
        const fetchRes = await fetch(`/api/seller/orders/status`, {
          method: "PATCH",
          headers,
          body: JSON.stringify({ orderId, status: newStatus, trackingNumber, carrier }),
        });
        res = await fetchRes.json().catch(() => ({}));
        if (!fetchRes.ok || res.success === false) {
          throw new Error(res.message || "Failed to update order status");
        }
      } else {
        res = await orderSellerService.updateStatus(
          token || "",
          orderId,
          newStatus,
          trackingNumber
        );
      }
      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                status: newStatus,
                trackingNumber: trackingNumber !== undefined ? trackingNumber : o.trackingNumber,
                carrier: carrier !== undefined ? carrier : o.carrier,
              }
            : o
        )
      );
      setSelectedOrder((prev) =>
        prev && prev.id === orderId
          ? {
              ...prev,
              status: newStatus,
              trackingNumber: trackingNumber !== undefined ? trackingNumber : prev.trackingNumber,
              carrier: carrier !== undefined ? carrier : prev.carrier,
            }
          : prev
      );
      setPopup({
        isOpen: true,
        type: "success",
        message: res.message || `Order #${orderId} status updated to ${newStatus.toUpperCase()}`,
      });
    } catch (err: any) {
      console.error("Failed to update status:", err);
      setPopup({
        isOpen: true,
        type: "error",
        message: err?.message || "Failed to update order status",
      });
    } finally {
      setUpdatingOrderId(null);
    }
  };

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
      setCurrentPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  useEffect(() => {
    if (status !== "authenticated" || session?.user?.role !== "seller") return;
    const isInitial = debouncedSearch === "";
    (async () => {
      try {
        if (isInitial) setInitialLoading(true);
        else setSearchLoading(true);
        const res = await orderSellerService.getAll(
          token || "",
          debouncedSearch,
          currentPage,
          pageSize
        );
        setOrders(res.data || []);
        setTotalCount(res.total || 0);
      } catch (error) {
        console.error("Failed to fetch orders:", error);
      } finally {
        if (isInitial) setInitialLoading(false);
        else setSearchLoading(false);
      }
    })();
  }, [status, session?.user?.role, token, debouncedSearch, currentPage, pageSize]);

  const formatGBP = useCallback(
    (amount: number) =>
      new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(amount),
    []
  );

  const stats = useMemo(() => {
    const totalOrders = totalCount || orders.length;
    const totalEarnings = orders.reduce(
      (acc, order) =>
        acc +
        (order.orderItems || []).reduce(
          (a, i) => a + (i.sellerEarning || 0) * (i.quantity || 1),
          0
        ),
      0
    );
    const pendingOrders = orders.filter(
      (o) => (o.status || "").toLowerCase() === "pending"
    ).length;

    return [
      {
        label: "Total Orders",
        value: totalOrders,
        icon: ShoppingBag,
        bg: "bg-blue-50",
        text: "text-blue-600",
      },
      {
        label: "Earnings",
        value: formatGBP(totalEarnings),
        icon: DollarSign,
        bg: "bg-emerald-50",
        text: "text-emerald-600",
      },
      {
        label: "Pending Orders",
        value: pendingOrders,
        icon: Clock,
        bg: "bg-orange-50",
        text: "text-orange-600",
      },
    ];
  }, [orders, totalCount, formatGBP]);

  const totalPages = Math.ceil(totalCount / pageSize);
  const paginatedOrders = orders; // Already paginated from API

  const getStatusClass = useCallback((orderStatus: string) => {
    switch (orderStatus?.toLowerCase()) {
      case "completed":
      case "delivered":
        return "bg-emerald-50 text-emerald-700 border-emerald-200";
      case "pending":
        return "bg-amber-50 text-amber-700 border-amber-200";
      case "cancelled":
        return "bg-rose-50 text-rose-700 border-rose-200";
      case "processing":
        return "bg-indigo-50 text-indigo-700 border-indigo-200";
      case "shipped":
      case "dispatched":
        return "bg-blue-50 text-blue-700 border-blue-200";
      default:
        return "bg-slate-50 text-slate-700 border-slate-200";
    }
  }, []);

  const handleCloseOrderModal = useCallback(() => setSelectedOrder(null), []);
  const handleCloseProductsModal = useCallback(() => setSelectedProductsOrder(null), []);

  if (
    status === "loading" ||
    (status === "authenticated" && session?.user?.role === "seller" && initialLoading)
  ) {
    return <SellerLoader />;
  }
  if (status !== "authenticated" || session?.user?.role !== "seller") {
    return null;
  }

  return (
    /* Avoid CSS transform animations (e.g. animate-fadeIn) on page root so fixed elements aren't trapped --antigravity */
    <div className="px-1 py-4 sm:px-3 lg:px-4 sm:py-6 max-w-7xl mx-auto space-y-6">
      {/* Header & Search */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl sm:text-3xl font-bold text-gray-900 tracking-tight">
            Order Management
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Monitor and manage your sales and order fulfillment.
          </p>
        </div>
        <div className="relative group w-full md:w-80 lg:w-96 shrink-0">
          <div className="absolute inset-y-0 left-0 pl-4 flex items-center pointer-events-none">
            <Search
              size={18}
              className="text-gray-400 group-focus-within:text-[var(--brand-primary)] transition-colors"
            />
          </div>
          <input
            type="text"
            placeholder="Search by Order ID (GA-...), customer..."
            aria-label="Search orders by Order ID or customer"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="no-focus-ring w-full bg-white border border-gray-200 rounded-2xl pl-11 pr-10 py-3 text-sm text-gray-900 placeholder:text-gray-400
                       focus:outline-none focus:ring-4 focus:ring-[var(--brand-primary)]/10 focus:border-[var(--brand-primary)]
                       transition-all duration-200 shadow-sm"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm("")}
              aria-label="Clear search"
              className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-gray-400 hover:text-gray-700 transition-colors"
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {/* Stats Cards — 3 balanced columns without blank 4th slot --antigravity */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
        {stats.map((stat, idx) => (
          <div
            key={idx}
            className="bg-white p-5 sm:p-6 rounded-2xl sm:rounded-3xl border border-gray-100 shadow-sm hover:shadow-md transition-all duration-200 group flex items-center justify-between gap-4"
          >
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-medium text-gray-500">{stat.label}</p>
              <h3 className="text-2xl sm:text-3xl font-bold text-gray-900 mt-1 tracking-tight tabular-nums truncate">
                {stat.value}
              </h3>
            </div>
            <div
              className={`p-3.5 rounded-2xl ${stat.bg} ${stat.text} shrink-0 group-hover:scale-105 transition-transform`}
            >
              <stat.icon size={22} />
            </div>
          </div>
        ))}
      </div>

      {/* Orders Table Container */}
      <div className="bg-white rounded-2xl sm:rounded-3xl shadow-xl shadow-gray-200/40 border border-gray-100 overflow-hidden relative">
        {searchLoading && (
          <div className="absolute inset-0 bg-white/70 backdrop-blur-[2px] flex items-center justify-center z-20">
            <div className="flex flex-col items-center gap-3">
              <div className="w-8 h-8 border-4 border-[var(--brand-primary)] border-t-transparent rounded-full animate-spin" />
              <span className="text-gray-600 text-sm font-semibold">Updating results...</span>
            </div>
          </div>
        )}

        {/* Tuned widths & cell padding fit 1280px+ cleanly without horizontal clipping --antigravity */}
        <div className="overflow-x-auto w-full">
          <table className="w-full min-w-[840px] xl:min-w-0 text-left border-collapse">
            <thead>
              <tr className="bg-gray-50/80 border-b border-gray-100">
                <th className="py-4 pl-3 pr-1.5 2xl:pl-5 2xl:pr-3 text-[10px] 2xl:text-[11px] font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">
                  Order ID
                </th>
                <th className="py-4 px-1.5 2xl:px-3 text-[10px] 2xl:text-[11px] font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">
                  Product
                </th>
                <th className="py-4 px-1.5 2xl:px-3.5 text-[10px] 2xl:text-[11px] font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">
                  Customer
                </th>
                <th className="py-4 px-1.5 2xl:px-3.5 text-[10px] 2xl:text-[11px] font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">
                  Commission
                </th>
                <th className="py-4 px-1.5 2xl:px-3.5 text-[10px] 2xl:text-[11px] font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">
                  Total Amt.
                </th>
                <th className="py-4 px-1.5 2xl:px-3.5 text-[10px] 2xl:text-[11px] font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">
                  Earnings
                </th>
                <th className="py-4 px-1.5 2xl:px-3.5 text-[10px] 2xl:text-[11px] font-bold text-gray-500 uppercase tracking-wider text-center whitespace-nowrap">
                  Payout
                </th>
                <th className="py-4 px-1.5 2xl:px-3.5 text-[10px] 2xl:text-[11px] font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">
                  Status
                </th>
                <th className="py-4 px-1.5 2xl:px-3.5 text-[10px] 2xl:text-[11px] font-bold text-gray-500 uppercase tracking-wider whitespace-nowrap">
                  Date
                </th>
                <th className="py-4 pl-1.5 pr-3 2xl:pl-3 2xl:pr-5 text-[10px] 2xl:text-[11px] font-bold text-gray-500 uppercase tracking-wider text-right whitespace-nowrap">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100/80">
              {paginatedOrders.length > 0 ? (
                paginatedOrders.map((order) => {
                  const items = order.orderItems || [];
                  const customerName =
                    order.user?.name ||
                    order.customer?.name ||
                    order.guestName ||
                    ([order.firstName, order.lastName].filter(Boolean).join(" ").trim() ||
                      "Customer");
                  const customerEmail =
                    order.guestEmail || order.user?.email || order.customer?.email || "";
                  const totalCommission = items.reduce(
                    (acc, item) => acc + (item.commissionAmount || 0) * (item.quantity || 1),
                    0
                  );
                  const commissionRates = Array.from(
                    new Set(items.map((i) => i.commissionValue ?? 0))
                  );
                  const totalOrderAmount = items.reduce(
                    (acc, item) => acc + (item.price || 0) * (item.quantity || 1),
                    0
                  );
                  const totalSellerEarnings = items.reduce(
                    (acc, item) => acc + (item.sellerEarning || 0) * (item.quantity || 1),
                    0
                  );
                  const isPaidOut = items.some((i) => i.isPaidOut);
                  const maxPayoutDays =
                    items.length > 0 ? Math.max(...items.map((i) => i.payoutDays || 0)) : 0;
                  const leadItem = items[0] || null;
                  const leadThumb = resolveOrderItemImage(leadItem);
                  const extraItemsCount = Math.max(0, items.length - 1);
                  const leadProductTitle = leadItem?.product?.title || "Ordered product";

                  return (
                    <tr key={order.id} className="group hover:bg-gray-50/70 transition-colors">
                      <td className="py-3.5 pl-3 pr-1.5 2xl:pl-5 2xl:pr-3 whitespace-nowrap align-middle">
                        {/* Display public orderNumber (GA-XXXX-XXXX) cleanly alongside internal ID --antigravity */}
                        {order.orderNumber ? (
                          <div className="flex flex-col items-start gap-1">
                            <span className="inline-block font-mono font-bold text-gray-900 bg-gray-100 border border-gray-200/80 px-2 py-1 rounded-lg text-[11px] 2xl:text-xs leading-none">
                              {order.orderNumber}
                            </span>
                            <span className="text-[11px] font-medium text-gray-400 pl-0.5 leading-none">
                              #{order.id}
                            </span>
                          </div>
                        ) : (
                          <span className="inline-block font-mono font-bold text-gray-900 bg-gray-100 border border-gray-200/80 px-2 py-1 rounded-lg text-[11px] 2xl:text-xs leading-none">
                            #{order.id}
                          </span>
                        )}
                      </td>

                      {/* Clickable Product Thumbnail — opens ordered products list modal --antigravity */}
                      <td className="py-3.5 px-1.5 2xl:px-3 whitespace-nowrap align-middle">
                        <button
                          type="button"
                          onClick={() => setSelectedProductsOrder(order)}
                          aria-label={`View ordered products for ${order.orderNumber || `#${order.id}`}`}
                          title={
                            extraItemsCount > 0
                              ? `${leadProductTitle} (+${extraItemsCount} more) — Click to view product list`
                              : `${leadProductTitle} — Click to view product list`
                          }
                          className="relative inline-flex items-center justify-center rounded-xl focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]/40 hover:scale-105 active:scale-95 transition-transform cursor-pointer group/thumb"
                        >
                          <ProductThumb
                            src={leadThumb}
                            alt={leadProductTitle}
                            sizeClass="w-10 h-10 group-hover/thumb:border-[var(--brand-primary)] transition-colors"
                            iconSize={17}
                          />
                          {extraItemsCount > 0 && (
                            <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-gray-900 text-white text-[9px] font-bold flex items-center justify-center ring-2 ring-white shadow-sm">
                              +{extraItemsCount}
                            </span>
                          )}
                        </button>
                      </td>

                      <td className="py-3.5 px-1.5 2xl:px-3.5 align-middle">
                        <div className="flex flex-col gap-0.5 min-w-0 max-w-[115px] 2xl:max-w-[185px]">
                          <div className="flex items-center gap-1 min-w-0">
                            <span
                              className="font-semibold text-[13px] 2xl:text-sm text-gray-900 truncate"
                              title={customerName}
                            >
                              {customerName}
                            </span>
                            {order.isGuestOrder && (
                              <span className="shrink-0 inline-flex items-center px-1.5 py-0.5 rounded-md text-[9px] 2xl:text-[10px] font-semibold uppercase tracking-wide bg-stone-100 text-stone-700 border border-stone-200 leading-none">
                                Guest
                              </span>
                            )}
                          </div>
                          {customerEmail && (
                            <span
                              className="text-[11px] 2xl:text-xs text-gray-500 truncate block"
                              title={customerEmail}
                            >
                              {customerEmail}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-1.5 2xl:px-3.5 whitespace-nowrap align-middle">
                        <div className="inline-flex flex-col items-start gap-1">
                          <span className="text-[11px] 2xl:text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200/70 px-2 py-0.5 rounded-full leading-tight tabular-nums">
                            {formatGBP(totalCommission)}
                          </span>
                          <span className="text-[10px] 2xl:text-[11px] text-gray-500 pl-0.5 leading-none">
                            {commissionRates.length > 0 ? commissionRates.join(", ") : 0}% Avg
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-1.5 2xl:px-3.5 whitespace-nowrap align-middle">
                        <span className="text-[13px] 2xl:text-sm font-bold text-gray-900 tabular-nums">
                          {formatGBP(totalOrderAmount)}
                        </span>
                      </td>

                      <td className="py-3.5 px-1.5 2xl:px-3.5 whitespace-nowrap align-middle">
                        <span className="text-[13px] 2xl:text-sm font-bold text-[var(--brand-primary)] tabular-nums">
                          {formatGBP(totalSellerEarnings)}
                        </span>
                      </td>

                      {/* Clean stacked Payout badge with gap-1.5 & readable tracking (prevents crushed/overlapped PENDING) --antigravity */}
                      <td className="py-3.5 px-1.5 2xl:px-3.5 text-center whitespace-nowrap align-middle">
                        <div className="inline-flex flex-col items-center justify-center gap-1">
                          <span
                            className={`inline-flex items-center justify-center px-2 py-0.5 rounded-full text-[10px] 2xl:text-[11px] font-bold uppercase tracking-wide leading-none border ${
                              isPaidOut
                                ? "bg-blue-50 text-blue-700 border-blue-200"
                                : "bg-gray-100 text-gray-700 border-gray-200"
                            }`}
                          >
                            {isPaidOut ? "Paid" : "Pending"}
                          </span>
                          <span className="text-[10px] 2xl:text-[11px] font-medium text-gray-500 leading-none">
                            {maxPayoutDays}d Cycle
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-1.5 2xl:px-3.5 whitespace-nowrap align-middle">
                        <div className="relative inline-block">
                          <select
                            disabled={updatingOrderId === order.id}
                            value={order.status?.toLowerCase() || "pending"}
                            onChange={(e) => handleUpdateStatus(order.id, e.target.value)}
                            aria-label={`Status for order ${order.orderNumber || `#${order.id}`}`}
                            className={`no-focus-ring appearance-none cursor-pointer pl-2 pr-5 py-1 text-[10px] 2xl:text-[11px] font-bold uppercase tracking-wide rounded-full border transition-all focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-[var(--brand-primary)] ${getStatusClass(
                              order.status
                            )} ${updatingOrderId === order.id ? "opacity-60 cursor-not-allowed" : ""}`}
                            title="Click to update order status"
                          >
                            <option value="pending">PENDING</option>
                            <option value="processing">PROCESSING</option>
                            <option value="shipped">SHIPPED</option>
                            <option value="delivered">DELIVERED</option>
                            <option value="cancelled">CANCELLED</option>
                          </select>
                          <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-1.5">
                            {updatingOrderId === order.id ? (
                              <Loader2 size={11} className="animate-spin text-gray-500" />
                            ) : (
                              <ChevronDown size={11} className="text-gray-500" />
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-1.5 2xl:px-3.5 whitespace-nowrap text-xs 2xl:text-sm text-gray-500 tabular-nums align-middle">
                        {new Date(order.createdAt).toLocaleDateString("en-GB", {
                          day: "2-digit",
                          month: "short",
                          year: "numeric",
                        })}
                      </td>

                      <td className="py-3.5 pl-1.5 pr-3 2xl:pl-3 2xl:pr-5 text-right whitespace-nowrap align-middle">
                        <button
                          type="button"
                          onClick={() => setSelectedOrder(order)}
                          aria-label={`View details for order ${order.orderNumber || `#${order.id}`}`}
                          title="View order details"
                          className="inline-flex items-center justify-center bg-white hover:bg-[var(--brand-primary)] text-gray-500 hover:text-white p-1.5 2xl:p-2 rounded-xl border border-gray-200 hover:border-[var(--brand-primary)] transition-all duration-200 shadow-sm hover:shadow-md active:scale-95"
                        >
                          <Eye size={16} />
                        </button>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={10} className="py-24 text-center">
                    <div className="flex flex-col items-center gap-4">
                      <div className="w-16 h-16 bg-gray-50 rounded-full flex items-center justify-center border border-gray-100">
                        <Package size={32} className="text-gray-300" />
                      </div>
                      <div>
                        <p className="text-gray-900 font-semibold">No orders found</p>
                        <p className="text-gray-400 text-sm mt-1">
                          Adjust your search or filters to see more results.
                        </p>
                      </div>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination sits cleanly outside horizontal table scroll --antigravity */}
        {orders.length > 0 && (
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={totalCount}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
          />
        )}
      </div>

      {/* Order Details Modal Portal */}
      {mounted && selectedOrder && (
        <OrderModal
          order={selectedOrder}
          onClose={handleCloseOrderModal}
          getStatusClass={getStatusClass}
        />
      )}

      {/* Ordered Products List Modal Portal (triggered by clicking product thumbnail) --antigravity */}
      {mounted && selectedProductsOrder && (
        <OrderProductsModal
          order={selectedProductsOrder}
          onClose={handleCloseProductsModal}
          formatGBP={formatGBP}
          getStatusClass={getStatusClass}
        />
      )}

      {/* Portal PopupAlert above OrderModal (z-[10010]) so status save feedback is visible while modal is open --antigravity */}
      {mounted && popup.isOpen && typeof document !== "undefined"
        ? createPortal(
            <div className="fixed inset-0 z-[10010]">
              <PopupAlert
                type={popup.type}
                message={popup.message}
                confirmText="OK"
                onConfirm={() => setPopup((p) => ({ ...p, isOpen: false }))}
                show={popup.isOpen}
              />
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

/* ---------------------------------------------------
    Order Modal Component (Shipping Destination & Promotions only;
    removed Product Manifest and Fulfillment & Status Management per request --antigravity)
--------------------------------------------------- */
function OrderModal({ order, onClose, getStatusClass }: OrderModalProps) {
  const [copiedAddress, setCopiedAddress] = useState(false);

  // Close on Escape key --antigravity
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  if (typeof document === "undefined") return null;

  const recipientName =
    [order.firstName, order.lastName].filter(Boolean).join(" ").trim() ||
    order.guestName ||
    order.customer?.name ||
    order.user?.name ||
    "Customer";
  const customerEmail = order.guestEmail || order.customer?.email || order.user?.email || "";
  const customerPhone = order.guestPhone || order.phone || order.customer?.phone || "";
  const companyName = order.company?.trim() || "";
  const addressLine1 = order.address1?.trim() || "";
  const addressLine2 = order.address2?.trim() || "";
  const city = order.city?.trim() || "";
  const country = order.country?.trim() || "";
  const postalCode = order.postalCode?.trim() || "";
  const deliveryNotes = order.deliveryNotes?.trim() || "";

  const handleCopyAddress = async () => {
    const lines = [
      `Recipient Name: ${recipientName}`,
      companyName ? `Company Name: ${companyName}` : null,
      customerPhone ? `Phone: ${customerPhone}` : null,
      customerEmail ? `Email: ${customerEmail}` : null,
      addressLine1 ? `Address Line 1: ${addressLine1}` : null,
      addressLine2 ? `Address Line 2: ${addressLine2}` : null,
      city ? `City / Town: ${city}` : null,
      country ? `Country: ${country}` : null,
      postalCode ? `Postal / ZIP Code: ${postalCode}` : null,
      deliveryNotes ? `Delivery Notes: ${deliveryNotes}` : null,
    ].filter(Boolean);

    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopiedAddress(true);
      setTimeout(() => setCopiedAddress(false), 2000);
    } catch {
      // Ignore clipboard failure in restricted contexts
    }
  };

  // Portal directly to document.body at z-[9999] to escape main/header stacking contexts --antigravity
  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-black/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-modal-title"
      onClick={onClose}
    >
      <div
        className="relative bg-white rounded-2xl sm:rounded-3xl w-full max-w-2xl shadow-2xl border border-gray-200/80 overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Fixed Header (shrink-0) */}
        <div className="shrink-0 flex justify-between items-start sm:items-center gap-4 px-5 sm:px-7 py-4 sm:py-5 border-b border-gray-100 bg-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
              <h2
                id="order-modal-title"
                className="text-lg sm:text-2xl font-black text-gray-900 tracking-tight"
              >
                Order{" "}
                <span className="text-[var(--brand-primary)]">
                  {order.orderNumber || `#${order.id}`}
                </span>
              </h2>
              {order.isGuestOrder && (
                <span className="px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded-md bg-stone-100 text-stone-700 border border-stone-200">
                  Guest
                </span>
              )}
              <span
                className={`px-2.5 sm:px-3.5 py-0.5 sm:py-1 text-[10px] font-bold uppercase tracking-wide rounded-full border ${getStatusClass(
                  order.status
                )}`}
              >
                {(order.status || "pending").toUpperCase()}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-gray-400 mt-1 font-medium">
              {order.orderNumber ? `Internal #${order.id} · ` : ""}
              {new Date(order.createdAt).toLocaleString("en-GB", {
                dateStyle: "medium",
                timeStyle: "short",
              })}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close order details"
            className="shrink-0 bg-gray-100 hover:bg-rose-50 text-gray-500 hover:text-[var(--brand-primary)] p-2 sm:p-2.5 rounded-xl transition-colors group"
          >
            <X
              size={20}
              className="group-hover:rotate-90 transition-transform duration-300"
            />
          </button>
        </div>

        {/* Scrollable Middle Body (flex-1 min-h-0) */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-7 py-5 sm:py-6 space-y-5">
          {/* Delivery & Shipping Destination — explicitly labeled fields matching checkout inputs for courier dispatch --antigravity */}
          <section className="bg-gray-50/80 rounded-2xl p-4 sm:p-5 border border-gray-100 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-xs font-bold text-gray-500 uppercase tracking-widest flex items-center gap-2">
                <Package size={14} className="text-[var(--brand-primary)]" /> Shipping Destination
              </h3>
              <button
                type="button"
                onClick={handleCopyAddress}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-semibold bg-white border border-gray-200 text-gray-600 hover:text-gray-900 hover:border-gray-300 transition-colors cursor-pointer"
              >
                {copiedAddress ? (
                  <>
                    <Check size={12} className="text-emerald-600" />
                    <span className="text-emerald-700">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy size={12} />
                    <span>Copy Address</span>
                  </>
                )}
              </button>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="bg-white rounded-xl border border-gray-200/70 px-3.5 py-2.5">
                <dt className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Recipient Name
                </dt>
                <dd className="text-sm font-bold text-gray-900 mt-0.5 break-words">
                  {recipientName}
                </dd>
              </div>

              <div className="bg-white rounded-xl border border-gray-200/70 px-3.5 py-2.5">
                <dt className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Company Name
                </dt>
                <dd className={`text-sm mt-0.5 break-words ${companyName ? "font-semibold text-gray-800" : "text-gray-400 italic"}`}>
                  {companyName || "Not provided"}
                </dd>
              </div>

              {(customerPhone || customerEmail) && (
                <>
                  <div className="bg-white rounded-xl border border-gray-200/70 px-3.5 py-2.5">
                    <dt className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      Phone Number
                    </dt>
                    <dd className={`text-sm mt-0.5 break-words ${customerPhone ? "font-semibold text-gray-800 tabular-nums" : "text-gray-400 italic"}`}>
                      {customerPhone || "Not provided"}
                    </dd>
                  </div>

                  <div className="bg-white rounded-xl border border-gray-200/70 px-3.5 py-2.5">
                    <dt className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      Email Address
                    </dt>
                    <dd className={`text-[13px] mt-0.5 break-all ${customerEmail ? "font-medium text-gray-800" : "text-gray-400 italic"}`}>
                      {customerEmail || "Not provided"}
                    </dd>
                  </div>
                </>
              )}

              <div className="sm:col-span-2 bg-white rounded-xl border border-gray-200/70 px-3.5 py-2.5">
                <dt className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Address Line 1
                </dt>
                <dd className={`text-sm mt-0.5 break-words ${addressLine1 ? "font-semibold text-gray-900" : "text-gray-400 italic"}`}>
                  {addressLine1 || "Not provided"}
                </dd>
              </div>

              <div className="sm:col-span-2 bg-white rounded-xl border border-gray-200/70 px-3.5 py-2.5">
                <dt className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                  Address Line 2
                </dt>
                <dd className={`text-sm mt-0.5 break-words ${addressLine2 ? "font-medium text-gray-800" : "text-gray-400 italic"}`}>
                  {addressLine2 || "Not provided"}
                </dd>
              </div>

              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="bg-white rounded-xl border border-gray-200/70 px-3.5 py-2.5">
                  <dt className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    City / Town
                  </dt>
                  <dd className={`text-sm mt-0.5 break-words ${city ? "font-semibold text-gray-800" : "text-gray-400 italic"}`}>
                    {city || "Not provided"}
                  </dd>
                </div>

                <div className="bg-white rounded-xl border border-gray-200/70 px-3.5 py-2.5">
                  <dt className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Country
                  </dt>
                  <dd className={`text-sm mt-0.5 break-words ${country ? "font-semibold text-gray-800" : "text-gray-400 italic"}`}>
                    {country || "Not provided"}
                  </dd>
                </div>

                <div className="bg-white rounded-xl border border-gray-200/70 px-3.5 py-2.5">
                  <dt className="text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Postal / ZIP Code
                  </dt>
                  <dd className={`text-sm mt-0.5 break-words ${postalCode ? "font-mono font-bold text-gray-900" : "text-gray-400 italic"}`}>
                    {postalCode || "Not provided"}
                  </dd>
                </div>
              </div>

              {deliveryNotes && (
                <div className="sm:col-span-2 bg-amber-50/60 rounded-xl border border-amber-200/70 px-3.5 py-2.5">
                  <dt className="text-[10px] font-bold uppercase tracking-wider text-amber-700">
                    Delivery Notes
                  </dt>
                  <dd className="text-sm font-medium text-gray-800 mt-0.5 break-words">
                    {deliveryNotes}
                  </dd>
                </div>
              )}
            </dl>
          </section>

          {/* Discounts & Affiliate */}
          {(order.coupon || order.couponDiscount > 0 || order.affiliate) && (
            <section className="bg-indigo-50/40 rounded-2xl p-5 border border-indigo-100">
              <h3 className="text-xs font-bold text-indigo-500 uppercase tracking-widest mb-4">
                Promotions & Partners
              </h3>
              <div className="space-y-3">
                {order.coupon && (
                  <div className="flex items-center justify-between p-3 bg-white rounded-xl shadow-sm border border-indigo-50">
                    <div className="flex items-center gap-3">
                      <div className="p-2 bg-indigo-100 rounded-lg text-indigo-600">
                        <CheckCircle size={16} />
                      </div>
                      <div>
                        <p className="text-xs font-bold text-gray-400 uppercase tracking-tight">
                          Coupon
                        </p>
                        <p className="text-sm font-black text-indigo-600">
                          {order.coupon.code}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-bold bg-indigo-600 text-white px-2.5 py-0.5 rounded-lg">
                      {order.coupon.discountType === "percentage"
                        ? `${order.coupon.discountValue}%`
                        : `£${order.coupon.discountValue}`}
                    </span>
                  </div>
                )}
                {order.affiliate && (
                  <div className="flex items-center gap-3 p-3 bg-white rounded-xl shadow-sm border border-indigo-50">
                    <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-500 font-bold">
                      {(order.affiliate.user?.name || "A").charAt(0)}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-gray-400 uppercase tracking-tight">
                        Referred By
                      </p>
                      <p className="text-sm font-bold text-gray-900">
                        {order.affiliate.user?.name || "Affiliate"}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>

        {/* Solid Bottom Footer (shrink-0) */}
        <div className="shrink-0 px-5 sm:px-7 py-4 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-8 py-2.5 sm:py-3 bg-gray-900 hover:bg-black text-white rounded-xl sm:rounded-2xl font-bold text-sm tracking-wide transition-all duration-200 shadow-sm hover:shadow-md active:scale-95"
          >
            DISMISS
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/* ---------------------------------------------------
    Ordered Products Modal Component (opens on clicking product thumbnail) --antigravity
--------------------------------------------------- */
function OrderProductsModal({
  order,
  onClose,
  formatGBP,
  getStatusClass,
}: OrderProductsModalProps) {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  if (typeof document === "undefined") return null;

  const items = order.orderItems || [];
  const totalQuantity = items.reduce((acc, item) => acc + (item.quantity || 1), 0);
  const totalAmount = items.reduce(
    (acc, item) => acc + (item.price || 0) * (item.quantity || 1),
    0
  );

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 bg-black/50 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="order-products-modal-title"
      onClick={onClose}
    >
      <div
        className="relative bg-white rounded-2xl sm:rounded-3xl w-full max-w-2xl shadow-2xl border border-gray-200/80 overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 flex justify-between items-start sm:items-center gap-4 px-5 sm:px-7 py-4 sm:py-5 border-b border-gray-100 bg-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
              <h2
                id="order-products-modal-title"
                className="text-lg sm:text-xl font-black text-gray-900 tracking-tight"
              >
                Ordered Products{" "}
                <span className="text-[var(--brand-primary)]">
                  {order.orderNumber || `#${order.id}`}
                </span>
              </h2>
              <span
                className={`px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide rounded-full border ${getStatusClass(
                  order.status
                )}`}
              >
                {(order.status || "pending").toUpperCase()}
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-1 font-medium">
              {items.length} {items.length === 1 ? "product" : "products"} · Total Qty:{" "}
              {totalQuantity}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close ordered products list"
            className="shrink-0 bg-gray-100 hover:bg-rose-50 text-gray-500 hover:text-[var(--brand-primary)] p-2 rounded-xl transition-colors group"
          >
            <X
              size={20}
              className="group-hover:rotate-90 transition-transform duration-300"
            />
          </button>
        </div>

        {/* Scrollable Products List */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-7 py-5 space-y-3">
          {items.length > 0 ? (
            items.map((item, idx) => {
              const thumbSrc = resolveOrderItemImage(item);
              const title = item.product?.title || "Product";
              const slug = item.product?.slug;

              return (
                <div
                  key={item.id ?? idx}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-2xl bg-gray-50/70 border border-gray-200/70 hover:bg-white transition-colors"
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <ProductThumb
                      src={thumbSrc}
                      alt={title}
                      sizeClass="w-16 h-16"
                      iconSize={22}
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <h3 className="text-sm sm:text-base font-bold text-gray-900 leading-snug break-words">
                          {title}
                        </h3>
                        {slug && (
                          <a
                            href={`/products/${slug}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            title="View product page"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-gray-400 hover:text-[var(--brand-primary)] transition-colors"
                          >
                            <ExternalLink size={13} />
                          </a>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {item.variant?.sku && (
                          <span className="text-[10px] font-mono font-bold bg-white border border-gray-200 text-gray-600 px-2 py-0.5 rounded-md">
                            SKU: {item.variant.sku}
                          </span>
                        )}
                        {item.variant?.color?.name && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold bg-white border border-gray-200 text-gray-700 px-2 py-0.5 rounded-md">
                            {item.variant.color.hexCode && (
                              <span
                                className="inline-block w-2.5 h-2.5 rounded-full border border-gray-300 shrink-0"
                                style={{ backgroundColor: item.variant.color.hexCode }}
                              />
                            )}
                            {item.variant.color.name}
                          </span>
                        )}
                        {item.variant?.size?.name && (
                          <span className="text-[10px] font-bold bg-white border border-gray-200 text-gray-700 px-2 py-0.5 rounded-md">
                            Size: {item.variant.size.name}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center gap-1 pt-2 sm:pt-0 border-t sm:border-t-0 border-gray-200/60 shrink-0">
                    <span className="text-xs font-semibold text-gray-500 tabular-nums">
                      {formatGBP(item.price)} × {item.quantity}
                    </span>
                    <span className="text-sm sm:text-base font-black text-gray-900 tabular-nums">
                      {formatGBP((item.price || 0) * (item.quantity || 1))}
                    </span>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="py-12 text-center text-sm text-gray-500">
              No ordered products found for this order.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="shrink-0 px-5 sm:px-7 py-4 bg-gray-50 border-t border-gray-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs sm:text-sm">
            <span className="text-gray-500 font-semibold">Order Subtotal:</span>
            <span className="text-base font-black text-gray-900 tabular-nums">
              {formatGBP(totalAmount)}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-7 py-2.5 bg-gray-900 hover:bg-black text-white rounded-xl font-bold text-sm tracking-wide transition-all duration-200 shadow-sm hover:shadow-md active:scale-95"
          >
            CLOSE
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
