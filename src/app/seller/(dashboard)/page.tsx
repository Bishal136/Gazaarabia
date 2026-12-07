"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, RefreshCw } from "lucide-react";
import SellerLoader from "@/components/seller/SellerLoader";
import { ROUTES } from "@/constants/routes";
import {
  AttentionTask,
  dashboardService,
  SellerAiAttentionResponse,
  SellerDashboardData,
} from "@/lib/services/seller/dashboardService";

function formatGBP(amount: number): string {
  const num = Number(amount || 0);
  return num.toLocaleString("en-GB", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function formatRelativeTime(dateString: string | null | undefined): string {
  if (!dateString) return "Never synced";
  const date = new Date(dateString);
  if (isNaN(date.getTime())) return "Recently";

  const now = new Date();
  const diffSec = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} ${diffMin === 1 ? "minute" : "minutes"} ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} ${diffHours === 1 ? "hour" : "hours"} ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return "Yesterday";
  return `${diffDays} days ago`;
}

const PRIORITY_META: Record<
  NonNullable<AttentionTask["priority"]>,
  { label: string; badgeClass: string; dotClass: string }
> = {
  critical: {
    label: "Urgent",
    badgeClass: "bg-rose-50 text-rose-700 border-rose-200/80",
    dotClass: "bg-rose-500",
  },
  high: {
    label: "High",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200/80",
    dotClass: "bg-amber-500",
  },
  medium: {
    label: "Medium",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200/80",
    dotClass: "bg-sky-500",
  },
  low: {
    label: "Tip",
    badgeClass: "bg-gray-100 text-gray-600 border-gray-200/80",
    dotClass: "bg-gray-400",
  },
};

const CATEGORY_LABEL: Record<NonNullable<AttentionTask["category"]>, string> = {
  orders: "Orders",
  returns: "Returns",
  inventory: "Inventory",
  products: "Products",
  messages: "Messages",
  reviews: "Reviews",
  finance: "Finance",
  integrations: "Integrations",
  profile: "Store Profile",
};

const SESSION_CACHE_KEY = "gaza_seller_ai_attention_v1";
const CLIENT_CACHE_TTL_MS = 5 * 60 * 1000;

export default function SellerDashboardPage() {
  const router = useRouter();
  const { data: session, status } = useSession();
  const [data, setData] = useState<SellerDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  // AI attention analysis state with browser sessionStorage cache to prevent redundant calls on navigation --antigravity
  const [aiAttention, setAiAttention] = useState<SellerAiAttentionResponse | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  // Authentication & authorization redirect
  useEffect(() => {
    if (status === "loading") return;
    if (status === "unauthenticated") {
      router.replace(ROUTES.SELLER.LOGIN);
    } else if (status === "authenticated" && session?.user?.role !== "seller") {
      router.replace(ROUTES.HOME);
    }
  }, [status, session?.user?.role, router]);

  const fetchAiAttention = useCallback(
    async (token: string, refresh = false) => {
      if (!refresh && typeof window !== "undefined") {
        try {
          const raw = sessionStorage.getItem(SESSION_CACHE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw) as {
              expiresAt: number;
              payload: SellerAiAttentionResponse;
            };
            if (parsed?.payload && Date.now() < parsed.expiresAt) {
              setAiAttention(parsed.payload);
              return;
            }
          }
        } catch {
          // Ignore storage read errors
        }
      }

      try {
        setAiLoading(true);
        const res = await dashboardService.getAiAttention(token, refresh);
        if (res && Array.isArray(res.tasks)) {
          setAiAttention(res);
          if (typeof window !== "undefined") {
            try {
              sessionStorage.setItem(
                SESSION_CACHE_KEY,
                JSON.stringify({
                  expiresAt: Date.now() + CLIENT_CACHE_TTL_MS,
                  payload: res,
                })
              );
            } catch {
              // Ignore storage quota errors
            }
          }
        }
      } catch (err) {
        console.error("Seller AI attention fetch error:", err);
      } finally {
        setAiLoading(false);
      }
    },
    []
  );

  // Fetch real seller dashboard data + AI attention insights in parallel
  useEffect(() => {
    if (status !== "authenticated" || !session?.user?.token) return;
    const token = session.user.token;

    const fetchDashboard = async () => {
      try {
        setLoading(true);
        const result = await dashboardService.getDashboard(token);
        setData(result);
      } catch (err) {
        console.error("Seller dashboard fetch error:", err);
      } finally {
        setLoading(false);
      }
    };

    fetchDashboard();
    fetchAiAttention(token, false);
  }, [status, session?.user?.token, fetchAiAttention]);

  if (loading) {
    return <SellerLoader />;
  }

  if (!data) {
    return (
      <div className="p-8 max-w-4xl mx-auto my-12 bg-white rounded-2xl border border-gray-200 text-center shadow-xs">
        <h2 className="text-lg font-semibold text-gray-800 mb-2">Unable to load dashboard</h2>
        <p className="text-sm text-gray-500 mb-6">
          There was an issue fetching your store metrics. Please refresh or try again later.
        </p>
        <button
          onClick={() => window.location.reload()}
          className="px-5 py-2 bg-[var(--brand-primary)] text-white text-xs font-semibold rounded-lg hover:bg-[var(--brand-secondary)] transition"
        >
          Reload Dashboard
        </button>
      </div>
    );
  }

  const liveCount = data.products?.live ?? 0;
  const draftCount = data.products?.drafts ?? 0;
  const totalProducts = data.products?.total ?? (liveCount + draftCount);

  const reviewsCount = data.reviews?.count ?? 0;
  const avgRating = data.reviews?.avgRating ?? 0;

  const netSales = data.netSales ?? 0;
  const paidOrdersCount = data.paidOrdersCount ?? 0;

  const ordersCount = data.orders ?? 0;
  const ordersSubtitle = data.ordersSubtitle || (data.ordersPendingPayment > 0 ? "Payment pending" : "All fulfilled");

  const availableBalance = data.balances?.available ?? 0;
  const pendingBalance = data.balances?.pending ?? 0;
  const paidOutBalance = data.balances?.paidOut ?? 0;

  const storeConnection = data.storeConnection;
  const isStoreConnected = storeConnection?.connected ?? false;
  const storeTypeDisplay = storeConnection?.storeType
    ? storeConnection.storeType === "woocommerce"
      ? "WooCommerce connected"
      : storeConnection.storeType === "shopify"
      ? "Shopify connected"
      : `${storeConnection.storeType} connected`
    : "No store connected";

  const attentionTasks: AttentionTask[] = aiAttention
    ? aiAttention.tasks
    : data.attentionTasks ?? [];

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1400px] mx-auto w-full space-y-6">
      {/* ── TOP STATS ROW (4 Cards) ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        {/* 1. Net Sales Card */}
        <div className="bg-white rounded-2xl p-5 sm:p-6 border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-gray-800 tracking-tight">Net sales</h3>
            <p className="text-2xl sm:text-3xl font-bold text-gray-950 tracking-tight mt-1.5 mb-1">
              GBP {formatGBP(netSales)}
            </p>
          </div>
          <p className="text-xs text-gray-400 font-normal">
            {netSales > 0
              ? `From ${paidOrdersCount} paid ${paidOrdersCount === 1 ? "order" : "orders"}`
              : "No paid sales yet"}
          </p>
        </div>

        {/* 2. Orders Card */}
        <div className="bg-white rounded-2xl p-5 sm:p-6 border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-gray-800 tracking-tight">Orders</h3>
            <p className="text-2xl sm:text-3xl font-bold text-gray-950 tracking-tight mt-1.5 mb-1">
              {ordersCount}
            </p>
          </div>
          <p className="text-xs text-gray-400 font-normal">{ordersSubtitle}</p>
        </div>

        {/* 3. Products Card */}
        <div className="bg-white rounded-2xl p-5 sm:p-6 border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-gray-800 tracking-tight">Products</h3>
            <p className="text-2xl sm:text-3xl font-bold text-gray-950 tracking-tight mt-1.5 mb-1">
              {totalProducts}
            </p>
          </div>
          <p className="text-xs text-gray-400 font-normal">
            {liveCount} live / {draftCount} {draftCount === 1 ? "draft" : "drafts"}
          </p>
        </div>

        {/* 4. Reviews Card */}
        <div className="bg-white rounded-2xl p-5 sm:p-6 border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-gray-800 tracking-tight">Reviews</h3>
            <p className="text-2xl sm:text-3xl font-bold text-gray-950 tracking-tight mt-1.5 mb-1">
              {reviewsCount > 0 ? `${avgRating} ★ (${reviewsCount})` : "No reviews"}
            </p>
          </div>
          <p className="text-xs text-gray-400 font-normal">
            {reviewsCount > 0
              ? `Based on ${reviewsCount} customer ${reviewsCount === 1 ? "review" : "reviews"}`
              : "Your first review appears here"}
          </p>
        </div>
      </div>

      {/* ── MIDDLE ROW: Needs your attention & Available balance ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left: Needs your attention — AI-prioritized store action center (2 Columns Wide on Desktop) --antigravity */}
        <div className="lg:col-span-2 bg-white rounded-2xl p-5 sm:p-6 border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-bold text-gray-900 tracking-tight">
                Needs your attention
              </h3>

              <button
                type="button"
                disabled={aiLoading || !session?.user?.token}
                onClick={() => {
                  if (session?.user?.token) {
                    fetchAiAttention(session.user.token, true);
                  }
                }}
                title="Check for updated actions"
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-gray-600 hover:text-gray-900 bg-gray-50 hover:bg-gray-100 border border-gray-200/80 transition disabled:opacity-50 cursor-pointer"
              >
                <RefreshCw size={12} className={aiLoading ? "animate-spin" : ""} />
                <span>{aiLoading ? "Checking..." : "Refresh"}</span>
              </button>
            </div>

            {aiAttention?.summary && !aiLoading && (
              <p className="text-xs text-gray-500 mb-3.5 leading-relaxed">
                {aiAttention.summary}
              </p>
            )}

            {/* Table Header */}
            <div className="bg-[#f0f3f8] rounded-md px-4 py-2 flex items-center justify-between text-xs font-semibold text-gray-500">
              <span>Task</span>
              <span>Action</span>
            </div>

            {/* Tasks List */}
            <div className="divide-y divide-gray-100">
              {aiLoading && !aiAttention ? (
                <div className="py-4 px-2 sm:px-4 space-y-3" aria-busy="true">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="flex items-center justify-between gap-4 animate-pulse py-1.5">
                      <div className="space-y-1.5 flex-1">
                        <div className="h-3.5 w-3/5 bg-gray-100 rounded" />
                        <div className="h-2.5 w-2/5 bg-gray-100 rounded" />
                      </div>
                      <div className="h-3.5 w-20 bg-gray-100 rounded" />
                    </div>
                  ))}
                </div>
              ) : attentionTasks.length > 0 ? (
                attentionTasks.map((t) => {
                  const priorityInfo = t.priority ? PRIORITY_META[t.priority] : null;
                  const categoryText = t.category ? CATEGORY_LABEL[t.category] : null;

                  return (
                    <div
                      key={t.id}
                      className="py-3.5 px-2 sm:px-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-4 text-xs sm:text-sm hover:bg-gray-50/60 transition-colors rounded-lg"
                    >
                      <div className="min-w-0 space-y-1">
                        {(priorityInfo || categoryText) && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {priorityInfo && (
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border leading-none ${priorityInfo.badgeClass}`}
                              >
                                <span className={`w-1.5 h-1.5 rounded-full ${priorityInfo.dotClass}`} />
                                {priorityInfo.label}
                              </span>
                            )}
                            {categoryText && (
                              <span className="text-[10px] font-semibold uppercase tracking-wider text-gray-400">
                                {categoryText}
                              </span>
                            )}
                          </div>
                        )}
                        <p className="font-semibold text-gray-900 leading-snug">{t.task}</p>
                        {t.reason && (
                          <p className="text-xs text-gray-500 leading-relaxed">{t.reason}</p>
                        )}
                      </div>

                      <Link
                        href={t.href}
                        className="inline-flex items-center gap-1 font-semibold text-xs sm:text-sm text-gray-900 hover:text-[var(--brand-primary)] transition-colors shrink-0 self-start sm:self-center group"
                      >
                        <span>{t.action}</span>
                        <ArrowRight
                          size={14}
                          className="transition-transform group-hover:translate-x-0.5"
                        />
                      </Link>
                    </div>
                  );
                })
              ) : (
                <div className="py-8 flex flex-col items-center justify-center gap-2 text-center text-xs text-gray-400">
                  <CheckCircle2 size={20} className="text-emerald-500" />
                  <span>All caught up! No urgent tasks require your attention.</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Available balance (1 Column Wide) */}
        <div className="bg-white rounded-2xl p-5 sm:p-6 border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-gray-900 tracking-tight">Available balance</h3>
            <p className="text-3xl sm:text-4xl font-bold text-gray-950 tracking-tight my-2">
              GBP {formatGBP(availableBalance)}
            </p>
            <p className="text-xs text-gray-400 font-normal">
              Pending GBP {formatGBP(pendingBalance)} / Paid out GBP {formatGBP(paidOutBalance)}
            </p>
          </div>

          <div className="mt-8 pt-2">
            <button
              onClick={() => router.push("/seller/earnings")}
              className="w-full sm:w-auto inline-block text-center border border-gray-300 rounded-lg px-6 py-2.5 text-xs sm:text-sm font-semibold text-gray-800 hover:bg-gray-50 hover:border-gray-400 transition shadow-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
            >
              View earnings
            </button>
          </div>
        </div>
      </div>

      {/* ── BOTTOM ROW: Store connection & Grow your store ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left: Store connection (2 Columns Wide on Desktop) */}
        <div className="lg:col-span-2 bg-white rounded-2xl p-5 sm:p-6 border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-gray-900 tracking-tight mb-3">
              Store connection
            </h3>

            {/* Connection Status Pill Badge */}
            <div className="mb-4">
              <span
                className={`inline-flex items-center px-3 py-1 rounded-md text-xs font-medium border ${
                  isStoreConnected
                    ? "bg-[#eaf5ea] text-[#1e7e34] border-[#c8e6c9]"
                    : "bg-gray-100 text-gray-600 border-gray-200"
                }`}
              >
                {storeTypeDisplay}
              </span>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
            <p className="text-xs text-gray-500 font-normal">
              Last success: {formatRelativeTime(storeConnection?.lastSyncedAt)} |{" "}
              {storeConnection?.itemsNeedingReview && storeConnection.itemsNeedingReview > 0
                ? `${storeConnection.itemsNeedingReview} item needs review`
                : "Catalog synchronized"}
            </p>

            <button
              onClick={() => router.push("/seller/integrations")}
              className="border border-gray-300 rounded-lg px-5 py-2 text-xs sm:text-sm font-semibold text-gray-800 hover:bg-gray-50 hover:border-gray-400 transition shadow-xs self-start sm:self-auto focus:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
            >
              Review sync
            </button>
          </div>
        </div>

        {/* Right: Grow your store (1 Column Wide) */}
        <div className="bg-white rounded-2xl p-5 sm:p-6 border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-bold text-gray-900 tracking-tight mb-4">
              Grow your store
            </h3>
          </div>

          <div className="mt-4 pt-2">
            <button
              onClick={() => router.push("/seller/products")}
              className="w-full sm:w-auto inline-block text-center bg-[#e62e43] hover:bg-[#cf2337] text-white rounded-lg px-6 py-2.5 text-xs sm:text-sm font-semibold shadow-xs transition focus:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
            >
              Create promotion
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
