"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { storeIntegrationService } from "@/lib/services/seller/storeIntegrationService";
import type { MultiChannelStoreStatus, StoreSyncLogEntry } from "@/types/store";
import CustomApiPanel from "@/components/seller/CustomApiPanel";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  RefreshCw,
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
    container: "bg-[#f0f3f8] text-gray-800 border-gray-200",
    iconClass: "text-gray-600",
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
      className: "bg-gray-100 text-gray-700 border-gray-200",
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
      if (!preserveActiveTab) {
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

  const tabs: Array<{
    id: ActiveChannelTab;
    label: string;
    isReady: boolean;
    statusText: string;
  }> = [
    {
      id: "shopify",
      label: "Shopify",
      isReady: shopifyStatus.connected,
      statusText: shopifyStatus.connected ? "Connected" : "",
    },
    {
      id: "woocommerce",
      label: "WooCommerce",
      isReady: wooStatus.connected,
      statusText: wooStatus.connected ? "Connected" : "",
    },
    {
      id: "custom_api",
      label: "Custom Website API",
      isReady: customApiStatus.activeKeysCount > 0,
      statusText:
        customApiStatus.activeKeysCount > 0
          ? `${customApiStatus.activeKeysCount} active`
          : "",
    },
  ];

  if (fetching) {
    return (
      <div className="space-y-5">
        <div className="h-12 w-full border-b border-gray-200 animate-pulse bg-white/50 rounded-t-xl" />
        <div className="h-80 rounded-2xl bg-white border border-gray-100 animate-pulse" />
      </div>
    );
  }

  if (statusError && !storeStatus) {
    return (
      <div
        role="alert"
        className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
      >
        <div className="flex items-start gap-3 text-rose-800">
          <AlertCircle size={18} className="text-rose-600 shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-rose-900">
              Unable to load store integrations
            </p>
            <p className="text-sm text-rose-700 mt-0.5">{statusError}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => fetchStatus(false)}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[var(--brand-primary)] hover:bg-[#c32230] text-white text-sm font-semibold transition-colors shrink-0"
        >
          <RefreshCw size={15} />
          Retry
        </button>
      </div>
    );
  }

  const activeFeedbackStyle = feedback ? FEEDBACK_STYLES[feedback.type] : null;
  const ActiveFeedbackIcon = activeFeedbackStyle?.icon;

  return (
    <div className="w-full space-y-6">
      {/* Clean Underline Channel Navigation Bar */}
      <div className="border-b border-gray-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Sales channel integrations"
          className="flex items-center gap-6 sm:gap-8 overflow-x-auto no-scrollbar"
        >
          {tabs.map((tab) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`channel-tab-${tab.id}`}
                aria-selected={isSelected}
                aria-controls={`channel-panel-${tab.id}`}
                onClick={() => handleSelectTab(tab.id)}
                className={`relative pb-3.5 text-sm sm:text-[15px] whitespace-nowrap inline-flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 rounded-t ${
                  isSelected
                    ? "text-gray-900 font-semibold border-b-2 border-[var(--brand-primary)] -mb-[1px]"
                    : "text-gray-500 hover:text-gray-800 font-medium border-b-2 border-transparent -mb-[1px]"
                }`}
              >
                <span>{tab.label}</span>
                {tab.isReady && tab.statusText && (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium bg-[#eaf5ea] text-[#1e7e34] border border-[#c8e6c9]">
                    {tab.statusText}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <Link
          href={`/seller/products?source=${activeTab}`}
          className="pb-3.5 text-sm font-medium text-gray-600 hover:text-[var(--brand-primary)] transition-colors whitespace-nowrap self-start sm:self-auto"
        >
          View imported products
        </Link>
      </div>

      {/* SHOPIFY PANEL */}
      {activeTab === "shopify" && (
        <div
          role="tabpanel"
          id="channel-panel-shopify"
          aria-labelledby="channel-tab-shopify"
          className="grid grid-cols-1 lg:grid-cols-3 gap-6"
        >
          <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-semibold text-gray-900">
                  Shopify Companion App
                </h2>
                <p className="text-sm text-gray-500 mt-1">
                  Sync products, variants, GBP pricing, and stock one-way from
                  your Shopify Admin into Gazaarabia.
                </p>
              </div>
              <span
                className={`inline-flex items-center px-3 py-1 rounded-md text-xs font-medium border shrink-0 w-fit ${
                  shopifyStatus.connected
                    ? "bg-[#eaf5ea] text-[#1e7e34] border-[#c8e6c9]"
                    : "bg-gray-100 text-gray-600 border-gray-200"
                }`}
              >
                {shopifyStatus.connected ? "Connected" : "Not connected"}
              </span>
            </div>

            {shopifyStatus.connected ? (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2">
                <div className="rounded-xl bg-[#f5f6fa] border border-gray-200/70 p-4">
                  <p className="text-xs font-medium text-gray-500">
                    Store domain
                  </p>
                  <p className="text-sm font-semibold text-gray-900 mt-1 truncate">
                    {shopifyStatus.shopDomain || "—"}
                  </p>
                </div>
                <div className="rounded-xl bg-[#f5f6fa] border border-gray-200/70 p-4">
                  <p className="text-xs font-medium text-gray-500">
                    Synced products
                  </p>
                  <p className="text-xl font-bold text-gray-900 mt-0.5 tabular-nums">
                    {shopifyStatus.productCount}
                  </p>
                </div>
                <div className="rounded-xl bg-[#f5f6fa] border border-gray-200/70 p-4">
                  <p className="text-xs font-medium text-gray-500">Last sync</p>
                  <p className="text-sm font-medium text-gray-900 mt-1">
                    {formatSyncTimestamp(
                      shopifyStatus.lastSyncedAt,
                      "Pending first sync"
                    )}
                  </p>
                </div>
              </div>
            ) : (
              <ol className="space-y-3 pt-1">
                {[
                  {
                    step: "1",
                    title: "Install the Gazaarabia app from Shopify Admin",
                    body: "Approve read-only product and inventory permissions inside your Shopify store.",
                  },
                  {
                    step: "2",
                    title: "Link your Gazaarabia seller account",
                    body: "Click Connect inside the Shopify app to confirm linking on /shopify/connect while signed in here.",
                  },
                  {
                    step: "3",
                    title: "Products import automatically",
                    body: "Your catalog, size/color variants, and GBP pricing sync directly to your Seller Products page.",
                  },
                ].map((item) => (
                  <li
                    key={item.step}
                    className="flex items-start gap-3.5 rounded-xl bg-[#f5f6fa] px-4 py-3.5"
                  >
                    <span className="w-6 h-6 rounded-full bg-white border border-gray-200 text-gray-800 text-xs font-semibold flex items-center justify-center shrink-0 mt-0.5">
                      {item.step}
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-gray-900">
                        {item.title}
                      </p>
                      <p className="text-sm text-gray-600 mt-0.5">
                        {item.body}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-6 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <h3 className="text-base font-semibold text-gray-900">
                Sync Details
              </h3>
              <dl className="divide-y divide-gray-100 text-sm">
                <div className="py-3 flex items-center justify-between gap-4">
                  <dt className="text-gray-500">Direction</dt>
                  <dd className="font-medium text-gray-900">
                    Shopify to Gazaarabia
                  </dd>
                </div>
                <div className="py-3 flex items-center justify-between gap-4">
                  <dt className="text-gray-500">Currency</dt>
                  <dd className="font-medium text-gray-900">GBP (£)</dd>
                </div>
                <div className="py-3 flex items-center justify-between gap-4">
                  <dt className="text-gray-500">Orders &amp; payouts</dt>
                  <dd className="font-medium text-gray-900">
                    Native in Gazaarabia
                  </dd>
                </div>
              </dl>
            </div>

            <div className="pt-4 border-t border-gray-100 flex items-center justify-between gap-3">
              <span className="text-sm text-gray-500">Custom website?</span>
              <button
                type="button"
                onClick={() => handleSelectTab("custom_api")}
                className="text-sm font-semibold text-gray-900 hover:text-[var(--brand-primary)] transition-colors"
              >
                Use Custom API
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WOOCOMMERCE PANEL */}
      {activeTab === "woocommerce" && (
        <div
          role="tabpanel"
          id="channel-panel-woocommerce"
          aria-labelledby="channel-tab-woocommerce"
          className="grid grid-cols-1 lg:grid-cols-3 gap-6"
        >
          <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base sm:text-lg font-semibold text-gray-900">
                  WooCommerce REST API
                </h2>
                <p className="text-sm text-gray-500 mt-1">
                  Create Read-Only REST API keys in WordPress under WooCommerce
                  → Settings → Advanced → REST API.
                </p>
              </div>
              <span
                className={`inline-flex items-center px-3 py-1 rounded-md text-xs font-medium border shrink-0 w-fit ${
                  wooStatus.connected
                    ? "bg-[#eaf5ea] text-[#1e7e34] border-[#c8e6c9]"
                    : "bg-gray-100 text-gray-600 border-gray-200"
                }`}
              >
                {wooStatus.connected ? "Connected" : "Not connected"}
              </span>
            </div>

            {feedback && activeFeedbackStyle && ActiveFeedbackIcon && (
              <div
                role={feedback.type === "error" ? "alert" : "status"}
                aria-live="polite"
                className={`px-4 py-3 rounded-xl border flex items-center gap-3 text-sm font-medium ${activeFeedbackStyle.container}`}
              >
                <ActiveFeedbackIcon
                  size={17}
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
                  <X size={15} />
                </button>
              </div>
            )}

            <form onSubmit={handleWooConnect} className="space-y-4" noValidate>
              <div className="space-y-1.5">
                <label
                  htmlFor="woo-site-url"
                  className="block text-sm font-medium text-gray-700"
                >
                  Store Site URL
                </label>
                <input
                  id="woo-site-url"
                  type="url"
                  className="no-focus-ring w-full h-11 bg-white border border-gray-300 rounded-lg px-3.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-900 focus:ring-2 focus:ring-gray-900/10 outline-none transition-colors"
                  placeholder="https://yourstore.co.uk"
                  value={wooForm.siteUrl}
                  onChange={(e) => updateWooForm("siteUrl", e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="woo-consumer-key"
                    className="block text-sm font-medium text-gray-700"
                  >
                    Consumer Key
                  </label>
                  <input
                    id="woo-consumer-key"
                    type="text"
                    className="no-focus-ring w-full h-11 bg-white border border-gray-300 rounded-lg px-3.5 text-sm font-mono text-gray-900 placeholder:text-gray-400 focus:border-gray-900 focus:ring-2 focus:ring-gray-900/10 outline-none transition-colors"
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
                    className="block text-sm font-medium text-gray-700"
                  >
                    Consumer Secret
                  </label>
                  <div className="relative">
                    <input
                      id="woo-consumer-secret"
                      type={showWooSecret ? "text" : "password"}
                      className="no-focus-ring w-full h-11 bg-white border border-gray-300 rounded-lg pl-3.5 pr-11 text-sm font-mono text-gray-900 placeholder:text-gray-400 focus:border-gray-900 focus:ring-2 focus:ring-gray-900/10 outline-none transition-colors"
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
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded text-gray-400 hover:text-gray-700 transition-colors"
                    >
                      {showWooSecret ? <EyeOff size={17} /> : <Eye size={17} />}
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <button
                  type="submit"
                  disabled={connectingWoo || syncingWoo}
                  className="inline-flex items-center justify-center gap-2 h-11 px-6 rounded-lg bg-[var(--brand-primary)] hover:bg-[#c32230] text-white text-sm font-semibold transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-2"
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
                    className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 hover:border-gray-400 text-gray-800 text-sm font-semibold transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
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

          <div className="space-y-6">
            {webhookUrl && (
              <div className="bg-white rounded-2xl border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-6 space-y-3">
                <h3 className="text-base font-semibold text-gray-900">
                  Webhook Delivery URL
                </h3>
                <p className="text-sm text-gray-500">
                  Add under WooCommerce → Settings → Advanced → Webhooks using
                  your Consumer Secret.
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    readOnly
                    aria-label="WooCommerce Webhook Delivery URL"
                    value={webhookUrl}
                    className="no-focus-ring flex-1 min-w-0 h-10 bg-[#f5f6fa] border border-gray-200 rounded-lg px-3 text-xs font-mono text-gray-800 outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyWebhook(webhookUrl)}
                    className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-sm font-medium transition-colors shrink-0"
                  >
                    {copiedWebhook ? (
                      <Check size={14} className="text-[#009639]" />
                    ) : (
                      <Copy size={14} />
                    )}
                    {copiedWebhook ? "Copied" : "Copy"}
                  </button>
                </div>
              </div>
            )}

            <div className="bg-white rounded-2xl border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-gray-900">
                  Recent Sync Activity
                </h3>
                <span className="text-xs text-gray-500">
                  {recentSyncs.length} latest
                </span>
              </div>

              {recentSyncs.length === 0 ? (
                <p className="text-sm text-gray-500 py-4 text-center">
                  No sync runs recorded yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr className="bg-[#f0f3f8] text-xs font-semibold text-gray-500">
                        <th className="py-2 px-3 rounded-l-md">Status</th>
                        <th className="py-2 px-3">Imported</th>
                        <th className="py-2 px-3 rounded-r-md text-right">
                          Date
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {recentSyncs.map((log) => {
                        const badge = getSyncStatusStyle(log.status);
                        return (
                          <tr key={log.id}>
                            <td className="py-3 px-3">
                              <span
                                title={log.error || undefined}
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-medium border ${badge.className}`}
                              >
                                {badge.label}
                              </span>
                            </td>
                            <td className="py-3 px-3 font-medium text-gray-900 tabular-nums">
                              {log.imported}
                            </td>
                            <td className="py-3 px-3 text-right text-xs text-gray-500 whitespace-nowrap">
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

      {/* CUSTOM WEBSITE API PANEL */}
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
