"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { storeIntegrationService } from "@/lib/services/seller/storeIntegrationService";
import type { MultiChannelStoreStatus, StoreSyncLogEntry } from "@/types/store";
import CustomApiPanel from "@/components/seller/CustomApiPanel";
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Link2,
  RefreshCw,
  ShoppingBag,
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
  { container: string; iconClass: string; icon: typeof AlertCircle }
> = {
  error: {
    container: "bg-rose-50 text-rose-700 border-rose-200",
    iconClass: "text-rose-600",
    icon: AlertCircle,
  },
  info: {
    container: "bg-[#f0f3f8] text-[#1E2A4A] border-gray-300",
    iconClass: "text-[#1E2A4A]",
    icon: RefreshCw,
  },
  success: {
    container: "bg-[#eaf5ea] text-[#1e7e34] border-[#c8e6c9]",
    iconClass: "text-[#009639]",
    icon: CheckCircle2,
  },
};

function getSyncStatusStyle(status: string): { label: string; className: string } {
  const normalized = String(status || "").trim().toLowerCase();
  if (normalized === "success" || normalized === "completed") {
    return {
      label: "Success",
      className: "bg-[#eaf5ea] text-[#1e7e34] border-[#c8e6c9]",
    };
  }
  if (normalized === "failed" || normalized === "error") {
    return {
      label: "Failed",
      className: "bg-rose-50 text-rose-700 border-rose-200",
    };
  }
  if (normalized === "running" || normalized === "pending") {
    return {
      label: normalized === "running" ? "Running" : "Pending",
      className: "bg-[#f0f3f8] text-[#1E2A4A] border-gray-300",
    };
  }
  return {
    label: status || "Unknown",
    className: "bg-gray-100 text-gray-600 border-gray-200",
  };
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
            result.message || "WooCommerce configuration saved successfully.",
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
      text: "Synchronizing products from WooCommerce...",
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
          text: `Sync complete. Imported ${imported} ${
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
  const manualProductCount = storeStatus?.manualProductCount ?? 0;

  const channelTabs = useMemo(
    () => [
      {
        id: "shopify" as const,
        title: "Shopify",
        subtitle: "Shopify App Sync",
        icon: ShoppingBag,
        isReady: shopifyStatus.connected,
        statusLabel: shopifyStatus.connected ? "Connected" : "Not connected",
        productCount: shopifyStatus.productCount ?? 0,
        metaLabel: shopifyStatus.shopDomain
          ? shopifyStatus.shopDomain
          : `Last sync: ${formatSyncTimestamp(
              shopifyStatus.lastSyncedAt,
              "Never"
            )}`,
      },
      {
        id: "woocommerce" as const,
        title: "WooCommerce",
        subtitle: "WordPress REST API",
        icon: Link2,
        isReady: wooStatus.connected,
        statusLabel: wooStatus.connected ? "Connected" : "Not connected",
        productCount: wooStatus.productCount ?? 0,
        metaLabel: `Last sync: ${formatSyncTimestamp(
          wooStatus.lastSyncedAt,
          "Never"
        )}`,
      },
      {
        id: "custom_api" as const,
        title: "Custom Website API",
        subtitle: "X-API-Key REST Push",
        icon: KeyRound,
        isReady: customApiStatus.activeKeysCount > 0,
        statusLabel:
          customApiStatus.activeKeysCount > 0
            ? `${customApiStatus.activeKeysCount} Active ${
                customApiStatus.activeKeysCount === 1 ? "Key" : "Keys"
              }`
            : "No keys yet",
        productCount: customApiStatus.productCount ?? 0,
        metaLabel: `Last used: ${formatSyncTimestamp(
          customApiStatus.lastUsedAt,
          "Never"
        )}`,
      },
    ],
    [shopifyStatus, wooStatus, customApiStatus]
  );

  if (fetching) {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className="h-28 rounded-xl bg-white border border-gray-200/80 animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-white border border-gray-200/80 animate-pulse" />
      </div>
    );
  }

  if (statusError && !storeStatus) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3 text-rose-800">
          <AlertCircle size={18} className="text-rose-600 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-rose-900">
              Unable to load channel integrations
            </p>
            <p className="text-xs text-rose-700 mt-0.5">{statusError}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => fetchStatus(false)}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--brand-primary)] hover:bg-[#c32230] text-white text-xs font-semibold transition-colors shrink-0"
        >
          <RefreshCw size={14} />
          Retry
        </button>
      </div>
    );
  }

  const activeFeedbackStyle = feedback ? FEEDBACK_STYLES[feedback.type] : null;
  const ActiveFeedbackIcon = activeFeedbackStyle?.icon;

  return (
    <div className="w-full space-y-5">
      {/* Compact Page Context Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-gray-900 tracking-tight">
            Inbound Sales Channels
          </h2>
          <p className="text-xs text-gray-500 mt-0.5">
            One-way product import in GBP (£) from Shopify, WooCommerce, or your
            Custom Website API. Customer orders and payouts stay managed inside
            Gazaarabia.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white border border-gray-200 text-xs text-gray-600 tabular-nums">
            <span>
              <strong className="font-semibold text-gray-900">
                {totalSyncedProducts}
              </strong>{" "}
              synced
            </span>
            <span className="text-gray-300">·</span>
            <Link
              href="/seller/products?source=manual"
              className="hover:text-[var(--brand-primary)] transition-colors"
            >
              <strong className="font-semibold text-gray-900">
                {manualProductCount}
              </strong>{" "}
              manual
            </Link>
          </div>

          <button
            type="button"
            onClick={() => fetchStatus(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-medium transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
          >
            <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
            Refresh
          </button>

          <Link
            href="/seller/products"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
          >
            View Catalog
            <ArrowUpRight size={13} />
          </Link>
        </div>
      </div>

      {/* 3-Channel Selector Strip */}
      <div
        role="tablist"
        aria-label="Sales channel integrations"
        className="grid grid-cols-1 md:grid-cols-3 gap-4"
      >
        {channelTabs.map((channel) => {
          const Icon = channel.icon;
          const isSelected = activeTab === channel.id;
          return (
            <button
              key={channel.id}
              type="button"
              role="tab"
              id={`channel-tab-${channel.id}`}
              aria-selected={isSelected}
              aria-controls={`channel-panel-${channel.id}`}
              onClick={() => handleSelectTab(channel.id)}
              className={`relative text-left rounded-xl p-4 sm:p-5 bg-white border transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-2 overflow-hidden ${
                isSelected
                  ? "border-[var(--brand-primary)] shadow-[0_2px_8px_rgba(232,44,63,0.08)]"
                  : "border-gray-200/80 hover:border-gray-300 shadow-[0_1px_3px_rgba(0,0,0,0.03)]"
              }`}
            >
              <span
                aria-hidden="true"
                className={`absolute inset-x-0 top-0 h-[3px] transition-colors ${
                  isSelected ? "bg-[var(--brand-primary)]" : "bg-transparent"
                }`}
              />

              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      isSelected
                        ? "bg-[#1E2A4A] text-white"
                        : "bg-[#f0f3f8] text-[#1E2A4A]"
                    }`}
                  >
                    <Icon size={18} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-gray-900 truncate">
                      {channel.title}
                    </p>
                    <p className="text-xs text-gray-500 truncate">
                      {channel.subtitle}
                    </p>
                  </div>
                </div>

                <span
                  className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border shrink-0 ${
                    channel.isReady
                      ? "bg-[#eaf5ea] text-[#1e7e34] border-[#c8e6c9]"
                      : "bg-gray-100 text-gray-600 border-gray-200"
                  }`}
                >
                  {channel.statusLabel}
                </span>
              </div>

              <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between gap-2 text-xs text-gray-500">
                <span className="font-medium text-gray-800 tabular-nums shrink-0">
                  {channel.productCount}{" "}
                  {channel.productCount === 1 ? "product" : "products"}
                </span>
                <span className="truncate">{channel.metaLabel}</span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Workspace Panel: SHOPIFY */}
      {activeTab === "shopify" && (
        <div
          role="tabpanel"
          id="channel-panel-shopify"
          aria-labelledby="channel-tab-shopify"
          className="grid grid-cols-1 lg:grid-cols-12 gap-5"
        >
          <div className="lg:col-span-7 bg-white rounded-xl border border-gray-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">
                  Shopify Companion App
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Install the Gazaarabia app from Shopify Admin to sync products
                  and variants automatically.
                </p>
              </div>
              <Link
                href="/seller/products?source=shopify"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-xs font-medium transition-colors shrink-0 w-fit"
              >
                View Shopify Products
                <ArrowUpRight size={13} />
              </Link>
            </div>

            {shopifyStatus.connected ? (
              <div className="space-y-4">
                <div className="rounded-lg border border-[#c8e6c9] bg-[#eaf5ea]/70 px-4 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CheckCircle2
                      size={16}
                      className="text-[#009639] shrink-0"
                    />
                    <span className="text-sm font-medium text-[#1e7e34] truncate">
                      Linked to{" "}
                      <strong className="font-semibold">
                        {shopifyStatus.shopDomain || "Shopify Store"}
                      </strong>
                    </span>
                  </div>
                  <span className="text-xs font-medium text-[#1e7e34] shrink-0">
                    Active
                  </span>
                </div>

                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="rounded-lg bg-[#f8f9fb] border border-gray-200/70 p-3.5">
                    <dt className="text-[11px] text-gray-500">Store Domain</dt>
                    <dd className="text-xs font-mono font-medium text-gray-900 mt-1 truncate">
                      {shopifyStatus.shopDomain || "—"}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-[#f8f9fb] border border-gray-200/70 p-3.5">
                    <dt className="text-[11px] text-gray-500">
                      Synced Products
                    </dt>
                    <dd className="text-base font-semibold text-gray-900 mt-0.5 tabular-nums">
                      {shopifyStatus.productCount}
                    </dd>
                  </div>
                  <div className="rounded-lg bg-[#f8f9fb] border border-gray-200/70 p-3.5">
                    <dt className="text-[11px] text-gray-500">Last Sync</dt>
                    <dd className="text-xs font-medium text-gray-900 mt-1">
                      {formatSyncTimestamp(
                        shopifyStatus.lastSyncedAt,
                        "Pending first sync"
                      )}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : (
              <ol className="space-y-3">
                {[
                  {
                    step: "1",
                    title: "Install Gazaarabia App in Shopify Admin",
                    body: "Open Shopify Admin, install the Gazaarabia Companion App, and approve read-only product & inventory permissions.",
                  },
                  {
                    step: "2",
                    title: "Link your Gazaarabia Seller Account",
                    body: "Click Connect inside the Shopify app to confirm linking on /shopify/connect while signed into this seller account.",
                  },
                  {
                    step: "3",
                    title: "Automatic Catalog & Variant Sync",
                    body: "Products, GBP prices, size/color variants, and stock updates flow automatically into your Seller Products list.",
                  },
                ].map((item) => (
                  <li
                    key={item.step}
                    className="flex items-start gap-3 rounded-lg bg-[#f8f9fb] border border-gray-200/70 p-3.5"
                  >
                    <span className="w-6 h-6 rounded-full bg-[#1E2A4A] text-white text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      {item.step}
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-gray-900">
                        {item.title}
                      </p>
                      <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">
                        {item.body}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="lg:col-span-5 bg-white rounded-xl border border-gray-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-5 sm:p-6 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <h4 className="text-sm font-semibold text-gray-900">
                Inbound Sync Details
              </h4>
              <dl className="divide-y divide-gray-100 text-xs">
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-gray-500">Sync Direction</dt>
                  <dd className="font-medium text-gray-900">
                    Shopify → Gazaarabia
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-gray-500">Real-Time Webhooks</dt>
                  <dd className="font-mono text-gray-800">
                    products/update, delete
                  </dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-gray-500">Pricing Currency</dt>
                  <dd className="font-medium text-gray-900">GBP (£)</dd>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-4">
                  <dt className="text-gray-500">Order Fulfillment</dt>
                  <dd className="font-medium text-gray-900">
                    Native inside Gazaarabia
                  </dd>
                </div>
              </dl>
            </div>

            <div className="pt-4 border-t border-gray-100 flex items-center justify-between gap-3">
              <p className="text-xs text-gray-500">
                Using a custom storefront instead?
              </p>
              <button
                type="button"
                onClick={() => handleSelectTab("custom_api")}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-primary)] hover:underline shrink-0"
              >
                Use Custom API
                <ArrowRight size={13} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Workspace Panel: WOOCOMMERCE */}
      {activeTab === "woocommerce" && (
        <div
          role="tabpanel"
          id="channel-panel-woocommerce"
          aria-labelledby="channel-tab-woocommerce"
          className="grid grid-cols-1 lg:grid-cols-12 gap-5"
        >
          {/* Left: WooCommerce Credentials Form */}
          <div className="lg:col-span-7 bg-white rounded-xl border border-gray-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-5 sm:p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-gray-100">
              <div>
                <h3 className="text-sm font-semibold text-gray-900">
                  WooCommerce REST API Connection
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Generate Read-Only REST API keys in WordPress under
                  WooCommerce → Settings → Advanced → REST API.
                </p>
              </div>
              <Link
                href="/seller/products?source=woocommerce"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-xs font-medium transition-colors shrink-0 w-fit"
              >
                View Products
                <ArrowUpRight size={13} />
              </Link>
            </div>

            {/* Explicit Feedback Banner (Rose error / Navy info / Green success) */}
            {feedback && activeFeedbackStyle && ActiveFeedbackIcon && (
              <div
                role={feedback.type === "error" ? "alert" : "status"}
                aria-live="polite"
                className={`px-4 py-3 rounded-lg border flex items-center gap-2.5 text-xs sm:text-sm font-medium ${activeFeedbackStyle.container}`}
              >
                <ActiveFeedbackIcon
                  size={16}
                  className={`shrink-0 ${activeFeedbackStyle.iconClass} ${
                    feedback.type === "info" ? "animate-spin" : ""
                  }`}
                />
                <span className="flex-1 min-w-0">{feedback.text}</span>
                <button
                  type="button"
                  onClick={() => setFeedback(null)}
                  className="p-1 rounded hover:bg-black/5 transition-colors shrink-0"
                  aria-label="Dismiss notification"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            <form onSubmit={handleWooConnect} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label
                  htmlFor="woo-site-url"
                  className="block text-xs font-medium text-gray-700"
                >
                  Store Site URL
                </label>
                <input
                  id="woo-site-url"
                  type="url"
                  className="no-focus-ring w-full h-10 bg-white border border-gray-300 rounded-lg px-3.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#1E2A4A] focus:ring-2 focus:ring-[#1E2A4A]/15 outline-none transition-colors"
                  placeholder="https://yourstore.co.uk"
                  value={wooForm.siteUrl}
                  onChange={(e) => updateWooForm("siteUrl", e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="woo-consumer-key"
                    className="block text-xs font-medium text-gray-700"
                  >
                    Consumer Key
                  </label>
                  <input
                    id="woo-consumer-key"
                    type="text"
                    className="no-focus-ring w-full h-10 bg-white border border-gray-300 rounded-lg px-3.5 text-sm font-mono text-gray-900 placeholder:text-gray-400 focus:border-[#1E2A4A] focus:ring-2 focus:ring-[#1E2A4A]/15 outline-none transition-colors"
                    placeholder="ck_xxxxxxxxxxxxxxxx"
                    value={wooForm.consumerKey}
                    onChange={(e) =>
                      updateWooForm("consumerKey", e.target.value)
                    }
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="woo-consumer-secret"
                    className="block text-xs font-medium text-gray-700"
                  >
                    Consumer Secret
                  </label>
                  <div className="relative">
                    <input
                      id="woo-consumer-secret"
                      type={showWooSecret ? "text" : "password"}
                      className="no-focus-ring w-full h-10 bg-white border border-gray-300 rounded-lg pl-3.5 pr-10 text-sm font-mono text-gray-900 placeholder:text-gray-400 focus:border-[#1E2A4A] focus:ring-2 focus:ring-[#1E2A4A]/15 outline-none transition-colors"
                      placeholder="cs_xxxxxxxxxxxxxxxx"
                      value={wooForm.consumerSecret}
                      onChange={(e) =>
                        updateWooForm("consumerSecret", e.target.value)
                      }
                    />
                    <button
                      type="button"
                      onClick={() => setShowWooSecret((prev) => !prev)}
                      aria-label={
                        showWooSecret
                          ? "Hide consumer secret"
                          : "Show consumer secret"
                      }
                      aria-pressed={showWooSecret}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-gray-400 hover:text-gray-700 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
                    >
                      {showWooSecret ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="submit"
                  disabled={connectingWoo || syncingWoo}
                  className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-[var(--brand-primary)] hover:bg-[#c32230] text-white text-sm font-semibold transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-2"
                >
                  {connectingWoo && (
                    <RefreshCw size={15} className="animate-spin" />
                  )}
                  {wooStatus.connected
                    ? "Update Connection"
                    : "Connect & Authorize"}
                </button>

                {wooStatus.connected && (
                  <button
                    type="button"
                    onClick={handleWooSync}
                    disabled={connectingWoo || syncingWoo}
                    className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-[#1E2A4A] hover:bg-[#16203a] text-white text-sm font-semibold transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E2A4A] focus-visible:ring-offset-2"
                  >
                    <RefreshCw
                      size={15}
                      className={syncingWoo ? "animate-spin" : ""}
                    />
                    {syncingWoo ? "Syncing..." : "Sync Products Now"}
                  </button>
                )}

                {wooStatus.lastSyncedAt && (
                  <span className="text-xs text-gray-500 ml-auto">
                    Last synced: {formatSyncTimestamp(wooStatus.lastSyncedAt)}
                  </span>
                )}
              </div>
            </form>
          </div>

          {/* Right: Webhook URL + Recent Sync Activity */}
          <div className="lg:col-span-5 space-y-5">
            {webhookUrl && (
              <div className="bg-white rounded-xl border border-gray-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-5 space-y-3">
                <div>
                  <h4 className="text-sm font-semibold text-gray-900">
                    Webhook Delivery URL
                  </h4>
                  <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">
                    Add under WooCommerce → Settings → Advanced → Webhooks and
                    set Secret to your Consumer Secret.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    readOnly
                    aria-label="WooCommerce Webhook Delivery URL"
                    value={webhookUrl}
                    className="no-focus-ring flex-1 min-w-0 h-9 bg-[#f5f6fa] border border-gray-200 rounded-lg px-3 text-xs font-mono text-gray-800 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyWebhook(webhookUrl)}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-xs font-medium transition-colors shrink-0"
                  >
                    {copiedWebhook ? (
                      <Check size={13} className="text-[#009639]" />
                    ) : (
                      <Copy size={13} />
                    )}
                    {copiedWebhook ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            )}

            <div className="bg-white rounded-xl border border-gray-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.04)] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-gray-100 flex items-center justify-between">
                <h4 className="text-sm font-semibold text-gray-900">
                  Recent Sync Activity
                </h4>
                <span className="text-xs text-gray-500">
                  {recentSyncs.length} latest
                </span>
              </div>

              {recentSyncs.length === 0 ? (
                <div className="p-6 text-center text-xs text-gray-500">
                  No sync runs recorded yet. Connect your store and click Sync
                  Products Now.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#f0f3f8] text-gray-500 font-semibold border-b border-gray-200/70">
                        <th className="py-2 px-4">Status</th>
                        <th className="py-2 px-4">Imported</th>
                        <th className="py-2 px-4">Skipped</th>
                        <th className="py-2 px-4 text-right">Date</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {recentSyncs.map((log) => {
                        const badge = getSyncStatusStyle(log.status);
                        return (
                          <tr key={log.id} className="hover:bg-gray-50/70">
                            <td className="py-2.5 px-4">
                              <span
                                title={log.error || undefined}
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium border ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                            <td className="py-2.5 px-4 font-medium text-gray-900 tabular-nums">
                              {log.imported}
                            </td>
                            <td className="py-2.5 px-4 text-gray-600 tabular-nums">
                              {log.skipped}
                            </td>
                            <td className="py-2.5 px-4 text-right text-gray-500 whitespace-nowrap">
                              {formatSyncTimestamp(log.createdAt, "—")}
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
        </div>
      )}

      {/* Active Workspace Panel: CUSTOM WEBSITE API */}
      {activeTab === "custom_api" && (
        <div
          role="tabpanel"
          id="channel-panel-custom_api"
          aria-labelledby="channel-tab-custom_api"
        >
          <CustomApiPanel
            token={token}
            productCount={customApiStatus.productCount}
            onKeysChanged={() => fetchStatus(true)}
          />
        </div>
      )}
    </div>
  );
}
