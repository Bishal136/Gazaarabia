"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { storeIntegrationService } from "@/lib/services/seller/storeIntegrationService";
import type { MultiChannelStoreStatus, StoreSyncLogEntry } from "@/types/store";
import CustomApiPanel from "@/components/seller/CustomApiPanel";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Globe,
  Key,
  KeyRound,
  Link2,
  Package,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Store,
  X,
} from "lucide-react";

type ActiveChannelTab = "shopify" | "woocommerce" | "custom_api";
type FeedbackType = "error" | "info" | "success";

interface FeedbackState {
  type: FeedbackType;
  text: string;
}

interface Props {
  sellerId: number;
  token: string;
}

interface WooFormState {
  siteUrl: string;
  consumerKey: string;
  consumerSecret: string;
}

const VALID_TABS: ReadonlySet<string> = new Set([
  "shopify",
  "woocommerce",
  "custom_api",
]);

function parseRequestedChannel(search: string): ActiveChannelTab | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const raw = (params.get("tab") || params.get("platform") || "")
    .trim()
    .toLowerCase();
  return VALID_TABS.has(raw) ? (raw as ActiveChannelTab) : null;
}

function resolveDefaultChannel(
  status: MultiChannelStoreStatus
): ActiveChannelTab {
  if (status.shopify?.connected) return "shopify";
  if (status.woocommerce?.connected) return "woocommerce";
  if (status.customApi?.connected) return "custom_api";
  return "custom_api";
}

function formatSyncTimestamp(
  value: string | null | undefined,
  fallback = "Never"
): string {
  if (!value) return fallback;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return fallback;
  return parsed.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function isValidHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

const FEEDBACK_STYLES: Record<
  FeedbackType,
  { container: string; iconWrap: string; icon: typeof AlertCircle }
> = {
  error: {
    container: "bg-rose-50 text-rose-700 border-rose-200",
    iconWrap: "bg-rose-100 text-rose-600",
    icon: AlertCircle,
  },
  info: {
    container: "bg-blue-50 text-blue-700 border-blue-200",
    iconWrap: "bg-blue-100 text-blue-600",
    icon: RefreshCw,
  },
  success: {
    container: "bg-emerald-50 text-emerald-700 border-emerald-200",
    iconWrap: "bg-emerald-100 text-emerald-600",
    icon: CheckCircle2,
  },
};

const SYNC_STATUS_BADGES: Record<
  string,
  { label: string; className: string; dotClass: string }
> = {
  success: {
    label: "Success",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-500",
  },
  completed: {
    label: "Success",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
    dotClass: "bg-emerald-500",
  },
  failed: {
    label: "Failed",
    className: "bg-rose-50 text-rose-700 border-rose-200",
    dotClass: "bg-rose-500",
  },
  error: {
    label: "Failed",
    className: "bg-rose-50 text-rose-700 border-rose-200",
    dotClass: "bg-rose-500",
  },
  running: {
    label: "Running",
    className: "bg-blue-50 text-blue-700 border-blue-200",
    dotClass: "bg-blue-500",
  },
  pending: {
    label: "Pending",
    className: "bg-blue-50 text-blue-700 border-blue-200",
    dotClass: "bg-blue-500",
  },
};

function getSyncBadge(status: string) {
  const normalized = String(status || "").trim().toLowerCase();
  return (
    SYNC_STATUS_BADGES[normalized] ?? {
      label: status || "Unknown",
      className: "bg-slate-100 text-slate-700 border-slate-200",
      dotClass: "bg-slate-400",
    }
  );
}

export default function StoreConnect({ sellerId, token }: Props) {
  const [activeTab, setActiveTab] = useState<ActiveChannelTab>("custom_api");
  const [storeStatus, setStoreStatus] =
    useState<MultiChannelStoreStatus | null>(null);
  const [fetching, setFetching] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [wooForm, setWooForm] = useState<WooFormState>({
    siteUrl: "",
    consumerKey: "",
    consumerSecret: "",
  });
  const [showWooSecret, setShowWooSecret] = useState(false);
  const [connectingWoo, setConnectingWoo] = useState(false);
  const [syncingWoo, setSyncingWoo] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  const hasInitializedRef = useRef(false);
  const requestedTabRef = useRef<ActiveChannelTab | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const fetchStatus = useCallback(
    async (preserveActiveTab = false) => {
      if (!token) return;
      if (preserveActiveTab) {
        setRefreshing(true);
      } else {
        setStatusError(null);
      }
      try {
        const data = await storeIntegrationService.getStatus(token, sellerId);
        setStoreStatus(data);

        if (!hasInitializedRef.current) {
          hasInitializedRef.current = true;
          setWooForm({
            siteUrl: data.woocommerce?.siteUrl || data.wooSiteUrl || "",
            consumerKey: data.wooConsumerKey || "",
            consumerSecret: data.wooConsumerSecret || "",
          });

          if (requestedTabRef.current) {
            setActiveTab(requestedTabRef.current);
          } else if (!preserveActiveTab) {
            setActiveTab(resolveDefaultChannel(data));
          }
        }
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : "Failed to load integration status.";
        console.error("Failed to fetch store integration status:", err);
        if (!preserveActiveTab) {
          setStatusError(message);
        }
      } finally {
        setFetching(false);
        setRefreshing(false);
      }
    },
    [sellerId, token]
  );

  useEffect(() => {
    const requested =
      typeof window !== "undefined"
        ? parseRequestedChannel(window.location.search)
        : null;
    if (requested) {
      requestedTabRef.current = requested;
      setActiveTab(requested);
    }
    fetchStatus(false);
  }, [fetchStatus]);

  const handleSelectTab = (tab: ActiveChannelTab) => {
    setActiveTab(tab);
    setFeedback(null);
    if (typeof window !== "undefined") {
      try {
        const url = new URL(window.location.href);
        url.searchParams.set("tab", tab);
        url.searchParams.delete("platform");
        window.history.replaceState({}, "", url.toString());
      } catch {
        /* history update optional */
      }
    }
  };

  const updateWooForm = (field: keyof WooFormState, value: string) => {
    setWooForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleCopyWebhook = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedWebhook(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedWebhook(false), 2000);
    } catch {
      setFeedback({
        type: "error",
        text: "Clipboard permission denied. Please copy the webhook URL manually.",
      });
    }
  };

  const handleWooConnect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (connectingWoo || syncingWoo) return;

    const siteUrl = wooForm.siteUrl.trim();
    const consumerKey = wooForm.consumerKey.trim();
    const consumerSecret = wooForm.consumerSecret.trim();

    const missingFields: string[] = [];
    if (!siteUrl) missingFields.push("Site URL");
    if (!consumerKey) missingFields.push("Consumer Key");
    if (!consumerSecret) missingFields.push("Consumer Secret");

    if (missingFields.length > 0) {
      setFeedback({
        type: "error",
        text: `Please fill in the required WooCommerce fields: ${missingFields.join(", ")}.`,
      });
      return;
    }

    if (!isValidHttpUrl(siteUrl)) {
      setFeedback({
        type: "error",
        text: "Please enter a valid Site URL starting with https:// or http://.",
      });
      return;
    }

    const normalizedSiteUrl = siteUrl.replace(/\/+$/, "");
    setConnectingWoo(true);
    setFeedback({
      type: "info",
      text: "Saving and verifying your WooCommerce connection...",
    });

    try {
      const result = await storeIntegrationService.connectWooCommerce(token, {
        sellerId,
        siteUrl: normalizedSiteUrl,
        consumerKey,
        consumerSecret,
      });

      if (result?.success) {
        setWooForm({
          siteUrl: normalizedSiteUrl,
          consumerKey,
          consumerSecret,
        });
        setFeedback({
          type: "success",
          text:
            result.message || "WooCommerce configuration updated successfully!",
        });
        await fetchStatus(true);
      } else {
        setFeedback({
          type: "error",
          text:
            result?.error ||
            result?.message ||
            "Could not save WooCommerce credentials.",
        });
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Connection failed. Please check your network.";
      setFeedback({
        type: "error",
        text: message,
      });
    } finally {
      setConnectingWoo(false);
    }
  };

  const handleWooSync = async () => {
    if (connectingWoo || syncingWoo) return;

    setSyncingWoo(true);
    setFeedback({
      type: "info",
      text: "Synchronizing products from WooCommerce, please wait...",
    });

    try {
      const result = await storeIntegrationService.syncWooCommerce(
        token,
        sellerId
      );
      if (result?.error || result?.success === false) {
        setFeedback({
          type: "error",
          text: result?.error || "Synchronization failed.",
        });
      } else {
        const imported = result?.imported ?? 0;
        const skipped = result?.skipped ?? 0;
        setFeedback({
          type: "success",
          text: `Sync complete! Imported ${imported} ${
            imported === 1 ? "product" : "products"
          }, skipped ${skipped}.`,
        });
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Synchronization failed. Please check your network.";
      setFeedback({
        type: "error",
        text: message,
      });
    } finally {
      setSyncingWoo(false);
      await fetchStatus(true);
    }
  };

  const shopifyStatus = storeStatus?.shopify ?? {
    connected: false,
    shopDomain: null,
    lastSyncedAt: null,
    productCount: 0,
  };
  const wooStatus = storeStatus?.woocommerce ?? {
    connected: false,
    siteUrl: storeStatus?.wooSiteUrl ?? null,
    hasConsumerSecret: Boolean(storeStatus?.wooConsumerSecret),
    lastSyncedAt: storeStatus?.lastSyncedAt ?? null,
    webhookUrl: storeStatus?.wooWebhookUrl ?? "",
    productCount: 0,
  };
  const customApiStatus = storeStatus?.customApi ?? {
    connected: false,
    activeKeysCount: 0,
    lastUsedAt: null,
    productCount: 0,
  };

  const webhookUrl =
    wooStatus.webhookUrl || storeStatus?.wooWebhookUrl || "";
  const recentSyncs: StoreSyncLogEntry[] = storeStatus?.recentSyncs ?? [];
  const totalSyncedProducts =
    (shopifyStatus.productCount || 0) +
    (wooStatus.productCount || 0) +
    (customApiStatus.productCount || 0);

  const channelCards = useMemo(
    () => [
      {
        id: "shopify" as const,
        title: "Shopify",
        subtitle: "Companion App & Webhook Sync",
        icon: ShoppingBag,
        isReady: shopifyStatus.connected,
        statusLabel: shopifyStatus.connected ? "Connected" : "Setup Needed",
        productCount: shopifyStatus.productCount ?? 0,
        metaLabel: `Last sync: ${formatSyncTimestamp(
          shopifyStatus.lastSyncedAt,
          "Never synced"
        )}`,
        activeCardClass:
          "border-emerald-500 bg-emerald-50/40 ring-2 ring-emerald-500/20 shadow-md shadow-emerald-100/60",
        idleCardClass:
          "border-slate-200 bg-white hover:border-emerald-300 hover:bg-emerald-50/20 hover:shadow-sm",
        activeIconClass: "bg-emerald-600 text-white shadow-sm",
        idleIconClass: "bg-slate-100 text-slate-600",
        badgeReadyClass:
          "bg-emerald-100 text-emerald-800 border-emerald-200",
        badgePendingClass: "bg-amber-50 text-amber-800 border-amber-200",
        focusRingClass: "focus-visible:ring-emerald-500",
      },
      {
        id: "woocommerce" as const,
        title: "WooCommerce",
        subtitle: "WordPress REST API & Webhooks",
        icon: Link2,
        isReady: wooStatus.connected,
        statusLabel: wooStatus.connected ? "Connected" : "Setup Needed",
        productCount: wooStatus.productCount ?? 0,
        metaLabel: `Last sync: ${formatSyncTimestamp(
          wooStatus.lastSyncedAt,
          "Never synced"
        )}`,
        activeCardClass:
          "border-purple-500 bg-purple-50/40 ring-2 ring-purple-500/20 shadow-md shadow-purple-100/60",
        idleCardClass:
          "border-slate-200 bg-white hover:border-purple-300 hover:bg-purple-50/20 hover:shadow-sm",
        activeIconClass: "bg-purple-600 text-white shadow-sm",
        idleIconClass: "bg-slate-100 text-slate-600",
        badgeReadyClass: "bg-emerald-100 text-emerald-800 border-emerald-200",
        badgePendingClass: "bg-amber-50 text-amber-800 border-amber-200",
        focusRingClass: "focus-visible:ring-purple-500",
      },
      {
        id: "custom_api" as const,
        title: "Custom Website API",
        subtitle: "X-API-Key Inbound Push (Laravel / Node / ERP)",
        icon: KeyRound,
        isReady:
          customApiStatus.connected ||
          (customApiStatus.activeKeysCount ?? 0) > 0,
        statusLabel:
          (customApiStatus.activeKeysCount ?? 0) > 0
            ? `${customApiStatus.activeKeysCount} Active ${
                customApiStatus.activeKeysCount === 1 ? "Key" : "Keys"
              }`
            : "Setup Needed",
        productCount: customApiStatus.productCount ?? 0,
        metaLabel: `Last used: ${formatSyncTimestamp(
          customApiStatus.lastUsedAt,
          "Never used"
        )}`,
        activeCardClass:
          "border-indigo-500 bg-indigo-50/40 ring-2 ring-indigo-500/20 shadow-md shadow-indigo-100/60",
        idleCardClass:
          "border-slate-200 bg-white hover:border-indigo-300 hover:bg-indigo-50/20 hover:shadow-sm",
        activeIconClass: "bg-indigo-600 text-white shadow-sm",
        idleIconClass: "bg-slate-100 text-slate-600",
        badgeReadyClass: "bg-indigo-100 text-indigo-800 border-indigo-200",
        badgePendingClass: "bg-amber-50 text-amber-800 border-amber-200",
        focusRingClass: "focus-visible:ring-indigo-500",
      },
    ],
    [shopifyStatus, wooStatus, customApiStatus]
  );

  if (fetching) {
    return (
      <div
        aria-busy="true"
        aria-label="Loading integration channels"
        className="w-full bg-white rounded-3xl border border-slate-200/80 shadow-sm p-6 sm:p-8 space-y-6"
      >
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-2">
            <div className="h-6 w-56 rounded-lg bg-slate-200 animate-pulse" />
            <div className="h-4 w-72 rounded-lg bg-slate-100 animate-pulse" />
          </div>
          <div className="h-8 w-36 rounded-full bg-slate-100 animate-pulse hidden sm:block" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-36 rounded-2xl border border-slate-200 bg-slate-50/70 animate-pulse p-5"
            />
          ))}
        </div>
        <div className="h-64 rounded-2xl border border-slate-200 bg-slate-50/50 animate-pulse" />
      </div>
    );
  }

  if (statusError && !storeStatus) {
    return (
      <div
        role="alert"
        className="w-full rounded-3xl border border-rose-200 bg-rose-50 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3 text-rose-700">
          <div className="p-2.5 rounded-xl bg-rose-100 text-rose-600 shrink-0">
            <AlertCircle size={20} />
          </div>
          <div>
            <h2 className="text-base font-bold text-rose-900">
              Unable to check channel status
            </h2>
            <p className="text-sm text-rose-700 mt-1">{statusError}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setFetching(true);
            fetchStatus(false);
          }}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2"
        >
          <RefreshCw size={14} />
          Retry
        </button>
      </div>
    );
  }

  const feedbackMeta = feedback ? FEEDBACK_STYLES[feedback.type] : null;
  const FeedbackIcon = feedbackMeta?.icon ?? AlertCircle;

  return (
    <div className="w-full bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
      {/* Hub Header */}
      <div className="p-6 sm:px-8 sm:py-6 bg-gradient-to-br from-slate-50/80 via-white to-white border-b border-slate-100">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="p-3 bg-blue-600 text-white rounded-2xl shadow-md shadow-blue-200 shrink-0">
              <Store size={24} />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
                3-Channel Inbound Sync Hub
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 font-medium mt-0.5">
                Select a sales channel below to configure credentials, monitor sync status,
                or inspect imported products.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-100 text-slate-700 text-xs font-bold tabular-nums">
              <Package size={14} className="text-slate-500" />
              {totalSyncedProducts} Synced
            </span>
            <Link
              href="/seller/products?source=manual"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-slate-200 hover:border-slate-300 text-slate-700 text-xs font-bold transition-colors tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
            >
              {storeStatus?.manualProductCount ?? 0} Manual
              <ArrowUpRight size={13} className="text-slate-400" />
            </Link>
            <button
              type="button"
              onClick={() => fetchStatus(true)}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-slate-200 hover:border-slate-300 disabled:opacity-60 text-slate-700 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
              title="Refresh channel status"
            >
              <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
              {refreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </div>
      </div>

      <div className="p-6 sm:p-8 space-y-8">
        {/* Top Channel Selector Bar */}
        <div
          role="tablist"
          aria-label="Inbound product sync channels"
          className="grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          {channelCards.map((channel) => {
            const Icon = channel.icon;
            const isSelected = activeTab === channel.id;
            return (
              <button
                key={channel.id}
                type="button"
                role="tab"
                id={`tab-${channel.id}`}
                aria-selected={isSelected}
                aria-controls={`panel-${channel.id}`}
                onClick={() => handleSelectTab(channel.id)}
                className={`group text-left rounded-2xl border-2 p-5 transition-all duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
                  channel.focusRingClass
                } ${
                  isSelected ? channel.activeCardClass : channel.idleCardClass
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div
                    className={`p-2.5 rounded-xl transition-colors ${
                      isSelected
                        ? channel.activeIconClass
                        : channel.idleIconClass
                    }`}
                  >
                    <Icon size={20} />
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                      channel.isReady
                        ? channel.badgeReadyClass
                        : channel.badgePendingClass
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        channel.isReady ? "bg-emerald-500" : "bg-amber-500"
                      }`}
                    />
                    {channel.statusLabel}
                  </span>
                </div>

                <div className="mt-4">
                  <h3 className="text-base font-extrabold text-slate-900">
                    {channel.title}
                  </h3>
                  <p className="text-xs text-slate-500 font-medium mt-0.5 line-clamp-1">
                    {channel.subtitle}
                  </p>
                </div>

                <div className="mt-4 pt-3.5 border-t border-slate-200/70 flex items-center justify-between gap-2 text-xs">
                  <span className="font-bold text-slate-800 tabular-nums">
                    {channel.productCount}{" "}
                    {channel.productCount === 1 ? "Product" : "Products"}
                  </span>
                  <span className="text-[11px] text-slate-500 font-medium truncate">
                    {channel.metaLabel}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Shopify Workspace Panel */}
        {activeTab === "shopify" && (
          <div
            role="tabpanel"
            id="panel-shopify"
            aria-labelledby="tab-shopify"
            className="space-y-6 animate-fadeIn"
          >
            {shopifyStatus.connected ? (
              <div className="rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-50/80 via-white to-white p-6 sm:p-8 space-y-6">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div className="p-3.5 rounded-2xl bg-emerald-600 text-white shadow-md shadow-emerald-200 shrink-0">
                      <ShoppingBag size={24} />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-black text-slate-900">
                          Shopify Companion App Linked
                        </h3>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                          <CheckCircle2 size={12} />
                          Active Inbound Sync
                        </span>
                      </div>
                      <p className="text-sm text-slate-600 mt-1 font-medium">
                        Connected shop:{" "}
                        <span className="font-mono font-bold text-slate-900">
                          {shopifyStatus.shopDomain || "Linked Shopify Store"}
                        </span>
                      </p>
                    </div>
                  </div>

                  <Link
                    href="/seller/products?source=shopify"
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-all active:scale-95 w-fit shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                  >
                    View Shopify Products
                    <ArrowUpRight size={15} />
                  </Link>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="rounded-2xl bg-white border border-emerald-100 p-4">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                      Shop Domain
                    </p>
                    <p className="text-sm font-bold font-mono text-slate-900 mt-1 truncate">
                      {shopifyStatus.shopDomain || "—"}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white border border-emerald-100 p-4">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                      Imported Catalog
                    </p>
                    <p className="text-sm font-bold text-slate-900 mt-1 tabular-nums">
                      {shopifyStatus.productCount}{" "}
                      {shopifyStatus.productCount === 1
                        ? "Product"
                        : "Products"}
                    </p>
                  </div>
                  <div className="rounded-2xl bg-white border border-emerald-100 p-4">
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                      Last Synced
                    </p>
                    <p className="text-sm font-bold text-slate-900 mt-1">
                      {formatSyncTimestamp(
                        shopifyStatus.lastSyncedAt,
                        "Awaiting first sync"
                      )}
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200/70 p-4 sm:p-5 flex items-start gap-3">
                  <ShieldCheck
                    size={18}
                    className="text-emerald-700 shrink-0 mt-0.5"
                  />
                  <div className="text-xs text-emerald-950 space-y-1 leading-relaxed">
                    <p className="font-bold">
                      Automatic Inbound GraphQL &amp; Webhook Sync
                    </p>
                    <p className="text-emerald-900/90">
                      Your Shopify catalog syncs one-way into Gazaarabia via
                      Shopify GraphQL bulk import and live webhooks (
                      <code className="font-mono font-semibold bg-white/80 px-1.5 py-0.5 rounded">
                        products/update
                      </code>{" "}
                      and{" "}
                      <code className="font-mono font-semibold bg-white/80 px-1.5 py-0.5 rounded">
                        products/delete
                      </code>
                      ). Checkout and order fulfillment remain natively inside
                      Gazaarabia.
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-3xl border border-slate-200 bg-slate-50/60 p-6 sm:p-8 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div className="p-3.5 rounded-2xl bg-emerald-600 text-white shadow-md shadow-emerald-200 shrink-0">
                      <ShoppingBag size={24} />
                    </div>
                    <div>
                      <h3 className="text-lg font-black text-slate-900">
                        Connect Your Shopify Store
                      </h3>
                      <p className="text-sm text-slate-600 mt-1 font-medium">
                        Shopify connects securely through the Gazaarabia
                        Companion App using OAuth—no manual API tokens required.
                      </p>
                    </div>
                  </div>

                  {shopifyStatus.productCount > 0 && (
                    <Link
                      href="/seller/products?source=shopify"
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-emerald-300 text-slate-800 text-xs font-bold transition-colors w-fit shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                    >
                      View Shopify Products ({shopifyStatus.productCount})
                      <ArrowUpRight size={14} />
                    </Link>
                  )}
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {[
                    {
                      step: "1",
                      title: "Install Companion App",
                      body: "Open your Shopify Admin and install the Gazaarabia Companion App to grant read-only catalog access.",
                    },
                    {
                      step: "2",
                      title: "Authorize via /shopify/connect",
                      body: "Click Connect inside the Shopify app to link your store via /shopify/connect while signed into this seller account.",
                    },
                    {
                      step: "3",
                      title: "Automatic Webhook Sync",
                      body: "Products import via GraphQL and stay updated automatically via products/update and products/delete webhooks.",
                    },
                  ].map((item) => (
                    <div
                      key={item.step}
                      className="rounded-2xl bg-white border border-slate-200/80 p-5 space-y-2.5"
                    >
                      <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-emerald-100 text-emerald-800 text-xs font-black">
                        {item.step}
                      </span>
                      <h4 className="text-sm font-bold text-slate-900">
                        {item.title}
                      </h4>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {item.body}
                      </p>
                    </div>
                  ))}
                </div>

                <div className="rounded-2xl bg-indigo-50/70 border border-indigo-100 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-xs text-slate-700 font-medium">
                    Running a bespoke storefront (Laravel, Node.js, Magento, or
                    custom ERP) instead of Shopify? Use{" "}
                    <span className="font-bold text-indigo-800">
                      Custom Website API
                    </span>{" "}
                    to push GBP products directly.
                  </p>
                  <button
                    type="button"
                    onClick={() => handleSelectTab("custom_api")}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition-all active:scale-95 w-fit shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
                  >
                    Switch to Custom API
                    <ArrowRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* WooCommerce Workspace Panel */}
        {activeTab === "woocommerce" && (
          <div
            role="tabpanel"
            id="panel-woocommerce"
            aria-labelledby="tab-woocommerce"
            className="space-y-6 animate-fadeIn"
          >
            {/* WooCommerce Status Bar */}
            <div className="rounded-2xl border border-purple-100 bg-purple-50/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start sm:items-center gap-3.5">
                <div className="p-2.5 rounded-xl bg-purple-600 text-white shrink-0">
                  <Link2 size={20} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-extrabold text-slate-900">
                      WooCommerce REST API Sync
                    </h3>
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${
                        wooStatus.connected
                          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                          : "bg-amber-50 text-amber-800 border-amber-200"
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          wooStatus.connected ? "bg-emerald-500" : "bg-amber-500"
                        }`}
                      />
                      {wooStatus.connected ? "Connected" : "Setup Needed"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1">
                    {wooStatus.connected && wooStatus.siteUrl ? (
                      <>
                        Linked store:{" "}
                        <span className="font-mono font-semibold text-slate-800">
                          {wooStatus.siteUrl}
                        </span>{" "}
                        · {wooStatus.productCount}{" "}
                        {wooStatus.productCount === 1 ? "product" : "products"}{" "}
                        · Last synced{" "}
                        {formatSyncTimestamp(wooStatus.lastSyncedAt, "never")}
                      </>
                    ) : (
                      "Enter your WordPress site URL and WooCommerce REST API keys to enable one-way catalog sync."
                    )}
                  </p>
                </div>
              </div>

              <Link
                href="/seller/products?source=woocommerce"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-purple-200 hover:border-purple-400 text-purple-800 text-xs font-bold transition-colors w-fit shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
              >
                View WooCommerce Products
                <ArrowUpRight size={14} />
              </Link>
            </div>

            {/* WooCommerce Credentials Form */}
            <form onSubmit={handleWooConnect} noValidate className="space-y-5">
              <div className="space-y-2">
                <label
                  htmlFor="woo-site-url"
                  className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider ml-1"
                >
                  Site URL
                </label>
                <div className="relative group">
                  <Globe
                    size={18}
                    className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-purple-600 transition-colors pointer-events-none"
                  />
                  <input
                    id="woo-site-url"
                    type="url"
                    value={wooForm.siteUrl}
                    onChange={(e) => updateWooForm("siteUrl", e.target.value)}
                    placeholder="https://yourstore.com"
                    autoComplete="url"
                    className="no-focus-ring w-full bg-slate-50 border-2 border-slate-200/80 rounded-2xl py-3.5 pl-11 pr-4 focus:bg-white focus:border-purple-600 focus:ring-2 focus:ring-purple-500/20 transition-all outline-none text-sm text-slate-900 placeholder:text-slate-400 font-medium"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label
                    htmlFor="woo-consumer-key"
                    className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider ml-1"
                  >
                    Consumer Key
                  </label>
                  <div className="relative group">
                    <Key
                      size={18}
                      className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-purple-600 transition-colors pointer-events-none"
                    />
                    <input
                      id="woo-consumer-key"
                      type="text"
                      value={wooForm.consumerKey}
                      onChange={(e) =>
                        updateWooForm("consumerKey", e.target.value)
                      }
                      placeholder="ck_xxxxxxxxxxxxxxxxxxxx"
                      autoComplete="off"
                      className="no-focus-ring w-full bg-slate-50 border-2 border-slate-200/80 rounded-2xl py-3.5 pl-11 pr-4 focus:bg-white focus:border-purple-600 focus:ring-2 focus:ring-purple-500/20 transition-all outline-none text-sm font-mono text-slate-900 placeholder:text-slate-400 font-medium"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <label
                    htmlFor="woo-consumer-secret"
                    className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider ml-1"
                  >
                    Consumer Secret
                  </label>
                  <div className="relative group">
                    <ShieldCheck
                      size={18}
                      className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-purple-600 transition-colors pointer-events-none"
                    />
                    <input
                      id="woo-consumer-secret"
                      type={showWooSecret ? "text" : "password"}
                      value={wooForm.consumerSecret}
                      onChange={(e) =>
                        updateWooForm("consumerSecret", e.target.value)
                      }
                      placeholder="cs_xxxxxxxxxxxxxxxxxxxx"
                      autoComplete="off"
                      className="no-focus-ring w-full bg-slate-50 border-2 border-slate-200/80 rounded-2xl py-3.5 pl-11 pr-12 focus:bg-white focus:border-purple-600 focus:ring-2 focus:ring-purple-500/20 transition-all outline-none text-sm font-mono text-slate-900 placeholder:text-slate-400 font-medium"
                    />
                    <button
                      type="button"
                      onClick={() => setShowWooSecret((prev) => !prev)}
                      aria-label={
                        showWooSecret
                          ? "Hide consumer secret"
                          : "Show consumer secret"
                      }
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-500"
                    >
                      {showWooSecret ? (
                        <EyeOff size={17} />
                      ) : (
                        <Eye size={17} />
                      )}
                    </button>
                  </div>
                </div>
              </div>

              {/* Explicit Feedback Banner (Rose Error / Blue Loading / Emerald Success) */}
              {feedback && feedbackMeta && (
                <div
                  role={feedback.type === "error" ? "alert" : "status"}
                  className={`p-4 rounded-2xl flex items-center gap-3 text-sm font-semibold border animate-fadeIn ${feedbackMeta.container}`}
                >
                  <div
                    className={`p-2 rounded-xl shrink-0 ${feedbackMeta.iconWrap}`}
                  >
                    <FeedbackIcon
                      size={18}
                      className={feedback.type === "info" ? "animate-spin" : ""}
                    />
                  </div>
                  <span className="flex-1">{feedback.text}</span>
                  <button
                    type="button"
                    onClick={() => setFeedback(null)}
                    aria-label="Dismiss feedback message"
                    className="p-1.5 rounded-lg hover:bg-black/5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
                  >
                    <X size={16} />
                  </button>
                </div>
              )}

              {/* Form Action Buttons */}
              <div className="flex flex-col sm:flex-row gap-3 pt-1">
                <button
                  type="submit"
                  disabled={connectingWoo || syncingWoo}
                  className="flex-1 inline-flex items-center justify-center gap-2.5 bg-purple-600 hover:bg-purple-700 text-white font-bold text-sm py-3.5 px-6 rounded-2xl shadow-md shadow-purple-200 transition-all disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-600 focus-visible:ring-offset-2"
                >
                  {connectingWoo ? (
                    <RefreshCw size={18} className="animate-spin" />
                  ) : (
                    <Link2 size={18} />
                  )}
                  {connectingWoo
                    ? "Saving..."
                    : wooStatus.connected
                    ? "Update Connection"
                    : "Connect & Authorize"}
                </button>

                {wooStatus.connected && (
                  <button
                    type="button"
                    onClick={handleWooSync}
                    disabled={connectingWoo || syncingWoo}
                    className="flex-1 inline-flex items-center justify-center gap-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm py-3.5 px-6 rounded-2xl shadow-md shadow-emerald-200 transition-all disabled:opacity-50 disabled:cursor-not-allowed active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                  >
                    <RefreshCw
                      size={18}
                      className={syncingWoo ? "animate-spin" : ""}
                    />
                    {syncingWoo ? "Syncing Products..." : "Sync Products Now"}
                  </button>
                )}
              </div>
            </form>

            {/* Copyable WooCommerce Webhook URL */}
            {webhookUrl && (
              <div className="rounded-2xl border border-purple-200/80 bg-purple-50/40 p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck size={16} className="text-purple-600 shrink-0" />
                  <h4 className="text-sm font-bold text-slate-900">
                    WooCommerce Webhook URL
                  </h4>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  To receive automatic webhook updates from your WordPress store,
                  add a webhook under{" "}
                  <span className="font-semibold text-slate-800">
                    WooCommerce → Settings → Advanced → Webhooks
                  </span>{" "}
                  with the delivery URL below and set the{" "}
                  <span className="font-semibold text-slate-800">Secret</span>{" "}
                  to your Consumer Secret.
                </p>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    readOnly
                    value={webhookUrl}
                    aria-label="WooCommerce Webhook Delivery URL"
                    className="no-focus-ring flex-1 bg-white border border-purple-200 rounded-xl py-2.5 px-3.5 text-xs font-mono text-slate-800 focus:border-purple-600 focus:ring-2 focus:ring-purple-500/20 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyWebhook(webhookUrl)}
                    aria-label="Copy WooCommerce webhook URL"
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition-all active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-600 focus-visible:ring-offset-2"
                  >
                    {copiedWebhook ? <Check size={14} /> : <Copy size={14} />}
                    {copiedWebhook ? "Copied!" : "Copy URL"}
                  </button>
                </div>
              </div>
            )}

            {/* Recent Sync Activity */}
            <div className="rounded-3xl border border-slate-200/80 bg-white overflow-hidden">
              <div className="px-5 sm:px-6 py-4 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Activity size={16} className="text-purple-600" />
                  <h4 className="text-sm font-bold text-slate-900">
                    Recent Sync Activity
                  </h4>
                </div>
                <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                  Last {recentSyncs.length} {recentSyncs.length === 1 ? "run" : "runs"}
                </span>
              </div>

              {recentSyncs.length === 0 ? (
                <div className="p-6 text-center space-y-1.5">
                  <Clock size={22} className="mx-auto text-slate-300" />
                  <p className="text-xs font-bold text-slate-700">
                    No WooCommerce sync runs recorded yet
                  </p>
                  <p className="text-xs text-slate-500">
                    Save your store credentials above and click Sync Products Now
                    to view import logs here.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-100 text-[10px] font-black uppercase tracking-widest text-slate-500 bg-slate-50/40">
                        <th className="py-3 px-5">Status</th>
                        <th className="py-3 px-5">Sync Type</th>
                        <th className="py-3 px-5">Imported / Skipped</th>
                        <th className="py-3 px-5">Details</th>
                        <th className="py-3 px-5 text-right">Timestamp</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {recentSyncs.map((sync) => {
                        const badge = getSyncBadge(sync.status);
                        return (
                          <tr
                            key={sync.id}
                            className="hover:bg-slate-50/60 transition-colors"
                          >
                            <td className="py-3 px-5 whitespace-nowrap">
                              <span
                                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${badge.className}`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${badge.dotClass}`}
                                />
                                {badge.label}
                              </span>
                            </td>
                            <td className="py-3 px-5 font-semibold text-slate-800 capitalize whitespace-nowrap">
                              {sync.syncType || "manual"}
                            </td>
                            <td className="py-3 px-5 whitespace-nowrap tabular-nums">
                              <span className="font-bold text-emerald-700">
                                {sync.imported ?? 0} imported
                              </span>
                              <span className="text-slate-300 mx-1.5">·</span>
                              <span className="text-slate-600 font-medium">
                                {sync.skipped ?? 0} skipped
                              </span>
                            </td>
                            <td className="py-3 px-5 max-w-xs">
                              {sync.error ? (
                                <span
                                  title={sync.error}
                                  className="block truncate text-rose-700 font-medium"
                                >
                                  {sync.error}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-3 px-5 text-right text-slate-600 whitespace-nowrap">
                              {formatSyncTimestamp(sync.createdAt, "—")}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Custom Website API Workspace Panel */}
        {activeTab === "custom_api" && (
          <div
            role="tabpanel"
            id="panel-custom_api"
            aria-labelledby="tab-custom_api"
            className="space-y-6 animate-fadeIn"
          >
            <div className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start sm:items-center gap-3.5">
                <div className="p-2.5 rounded-xl bg-indigo-600 text-white shrink-0">
                  <KeyRound size={20} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-extrabold text-slate-900">
                      Custom Website API Workspace
                    </h3>
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white border border-indigo-200 text-indigo-700 tabular-nums">
                      {customApiStatus.activeKeysCount} Active{" "}
                      {customApiStatus.activeKeysCount === 1 ? "Key" : "Keys"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 tabular-nums">
                    {customApiStatus.productCount} imported{" "}
                    {customApiStatus.productCount === 1 ? "product" : "products"}{" "}
                    · Last API call:{" "}
                    {formatSyncTimestamp(customApiStatus.lastUsedAt, "Never used")}
                  </p>
                </div>
              </div>

              <Link
                href="/seller/products?source=custom_api"
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-indigo-200 hover:border-indigo-400 text-indigo-800 text-xs font-bold transition-colors w-fit shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                View Custom API Products
                <ArrowUpRight size={14} />
              </Link>
            </div>

            <CustomApiPanel
              token={token}
              onKeysChanged={() => fetchStatus(true)}
            />
          </div>
        )}
      </div>

      {/* Footer Details */}
      <div className="px-6 sm:px-8 py-4 bg-slate-50/70 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-100">
        <div className="flex items-center gap-2 text-slate-500">
          <ShieldCheck size={14} />
          <span className="text-[11px] font-bold uppercase tracking-wider">
            Encrypted Credentials &amp; Scoped One-Way Sync
          </span>
        </div>
        <div className="text-[11px] text-slate-400 font-bold uppercase tracking-widest">
          Shopify · WooCommerce · Custom API
        </div>
      </div>
    </div>
  );
}
