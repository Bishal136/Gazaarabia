"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  Pencil,
  ShoppingBag,
  Trash2,
  Search,
  Plus,
  Package,
  CheckCircle,
  CheckCircle2,
  XCircle,
  AlertCircle,
  AlertTriangle,
  Tag,
  Star,
  Filter,
  ChevronDown,
  Check,
  UploadCloud,
  KeyRound,
  Copy,
  ExternalLink,
  Terminal,
  X,
  RefreshCw,
  Store,
  Globe,
  Clock,
} from "lucide-react";
import Pagination from "@/components/seller/Pagination";
import PopupAlert from "@/components/PopupAlert";
import SellerLoader from "@/components/seller/SellerLoader";
import { PopUpInterface } from "@/lib/types";
import { productService } from "@/lib/services/seller/productService";
import { apiKeyService, SellerApiKeyRecord } from "@/lib/services/seller/apiKeyService";
import { storeIntegrationService } from "@/lib/services/seller/storeIntegrationService";
import type { MultiChannelStoreStatus } from "@/types/store";

type SourceFilter = "all" | "manual" | "custom_api" | "shopify" | "woocommerce";
type ImportModalTab = "custom_api" | "woocommerce" | "shopify";

interface Product {
  id: number;
  title: string;
  sellingPrice: number;
  brand?: { name: string };
  category?: { name: string };
  categories: any;
  productimage?: { url: string }[];
  active: boolean;
  createdAt: string;
  totalStock: number;
  totalSold: number;
  averageRating: number;
  totalReviews: number;
  externalSource?: string | null;
  isExternalProduct?: boolean;
}

const SOURCE_OPTIONS: { value: SourceFilter; label: string }[] = [
  { value: "all", label: "All Channels" },
  { value: "manual", label: "Manual" },
  { value: "custom_api", label: "Custom API" },
  { value: "shopify", label: "Shopify" },
  { value: "woocommerce", label: "WooCommerce" },
];

const VALID_SOURCE_FILTERS = new Set<Exclude<SourceFilter, "all">>([
  "manual",
  "custom_api",
  "shopify",
  "woocommerce",
]);

const SOURCE_CHIP_STYLES: Record<
  Exclude<SourceFilter, "all">,
  { label: string; chipClass: string; dotClass: string }
> = {
  shopify: {
    label: "Shopify",
    chipClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
    dotClass: "bg-emerald-500",
  },
  woocommerce: {
    label: "WooCommerce",
    chipClass: "bg-purple-50 text-purple-800 border-purple-200",
    dotClass: "bg-purple-500",
  },
  custom_api: {
    label: "Custom API",
    chipClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
    dotClass: "bg-indigo-500",
  },
  manual: {
    label: "Manual",
    chipClass: "bg-slate-100 text-slate-700 border-slate-200",
    dotClass: "bg-slate-500",
  },
};

const CHANNEL_BADGE_MAP: Record<string, { label: string; className: string }> = {
  custom_api: {
    label: "Custom API",
    className: "bg-indigo-50 text-indigo-700 border-indigo-200",
  },
  shopify: {
    label: "Shopify",
    className: "bg-emerald-50 text-emerald-700 border-emerald-200",
  },
  woocommerce: {
    label: "WooCommerce",
    className: "bg-purple-50 text-purple-700 border-purple-200",
  },
  manual: {
    label: "Manual",
    className: "bg-slate-50 text-slate-600 border-slate-200",
  },
};

const STAT_CARD_STYLES = {
  blue: {
    blob: "bg-blue-500/5",
    iconWrap: "bg-blue-50 text-blue-600",
  },
  emerald: {
    blob: "bg-emerald-500/5",
    iconWrap: "bg-emerald-50 text-emerald-600",
  },
  amber: {
    blob: "bg-amber-500/5",
    iconWrap: "bg-amber-50 text-amber-600",
  },
} as const;

const CHANNEL_CARD_TONES = {
  purple: {
    wrapper: "border-purple-100 bg-purple-50/30",
    iconBg: "bg-purple-600 text-white",
    tileBorder: "border-purple-100/80",
    clockIcon: "text-purple-500",
  },
  emerald: {
    wrapper: "border-emerald-100 bg-emerald-50/30",
    iconBg: "bg-emerald-600 text-white",
    tileBorder: "border-emerald-100/80",
    clockIcon: "text-emerald-600",
  },
} as const;

function getChannelBadge(product: Product): { label: string; className: string } {
  const source = product.externalSource?.trim().toLowerCase();
  if (source && source !== "manual") {
    return (
      CHANNEL_BADGE_MAP[source] ?? {
        label: product.externalSource as string,
        className: "bg-slate-50 text-slate-700 border-slate-200",
      }
    );
  }
  return CHANNEL_BADGE_MAP.manual;
}

function formatSyncDateTime(value: string | null | undefined): string {
  if (!value) return "Never synced";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Recently";
  return parsed.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Shared connection summary card used by WooCommerce and Shopify modal tabs. */
function ChannelStatusCard({
  icon: Icon,
  title,
  subtitle,
  connected,
  tone,
  primaryLabel,
  primaryValue,
  productCount,
  lastSyncedAt,
}: {
  icon: typeof Globe;
  title: string;
  subtitle: string;
  connected: boolean;
  tone: keyof typeof CHANNEL_CARD_TONES;
  primaryLabel: string;
  primaryValue: string;
  productCount: number;
  lastSyncedAt: string | null | undefined;
}) {
  const styles = CHANNEL_CARD_TONES[tone];

  return (
    <div className={`rounded-2xl border p-5 space-y-4 ${styles.wrapper}`}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`p-2.5 rounded-xl shadow-sm shrink-0 ${styles.iconBg}`}>
            <Icon size={18} />
          </div>
          <div>
            <h3 className="text-sm font-bold text-gray-900">{title}</h3>
            <p className="text-xs text-gray-500">{subtitle}</p>
          </div>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold border w-fit ${
            connected
              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
              : "bg-amber-50 text-amber-800 border-amber-200"
          }`}
        >
          {connected ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
          {connected ? "Connected" : "Not Connected"}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className={`bg-white rounded-xl border p-3.5 ${styles.tileBorder}`}>
          <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">
            {primaryLabel}
          </p>
          <p className="text-xs font-bold text-gray-900 mt-1 truncate" title={primaryValue}>
            {primaryValue}
          </p>
        </div>
        <div className={`bg-white rounded-xl border p-3.5 ${styles.tileBorder}`}>
          <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">
            Imported Products
          </p>
          <p className="text-lg font-black text-gray-900 mt-0.5">{productCount}</p>
        </div>
        <div className={`bg-white rounded-xl border p-3.5 ${styles.tileBorder}`}>
          <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">
            Last Synced
          </p>
          <p className="text-xs font-bold text-gray-700 mt-1 inline-flex items-center gap-1.5">
            <Clock size={12} className={`shrink-0 ${styles.clockIcon}`} />
            <span>{formatSyncDateTime(lastSyncedAt)}</span>
          </p>
        </div>
      </div>
    </div>
  );
}

export default function ProductListPage() {
  const router = useRouter();
  const { data: session, status } = useSession();
  const token = session?.user?.token;

  const [products, setProducts] = useState<Product[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [initialLoading, setInitialLoading] = useState(true);
  const [loading, setLoading] = useState(false);
  const [popUpAlertData, setPopUpAlertData] = useState<PopUpInterface>({
    isOpen: false,
    type: "",
    message: "",
  });
  const [apiStats, setApiStats] = useState({
    totalStock: 0,
    totalSold: 0,
    averageRating: 0,
    totalReviews: 0,
  });

  // Bulk Selection & Filtering State
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [urlReady, setUrlReady] = useState(false);
  const [categories, setCategories] = useState<{ id: number; name: string }[]>([]);
  const [isBulkUpdating, setIsBulkUpdating] = useState(false);
  const [showFilters, setShowFilters] = useState(false);

  // 3-Channel Import & Sync Modal State
  const [showImportModal, setShowImportModal] = useState(false);
  const [modalTab, setModalTab] = useState<ImportModalTab>("custom_api");
  const [modalLoading, setModalLoading] = useState(false);
  const [modalLoadError, setModalLoadError] = useState<string | null>(null);
  const [storeStatus, setStoreStatus] = useState<MultiChannelStoreStatus | null>(null);
  const [wooSyncing, setWooSyncing] = useState(false);
  const [wooSyncFeedback, setWooSyncFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [quickKeyName, setQuickKeyName] = useState("");
  const [quickCreatingKey, setQuickCreatingKey] = useState(false);
  const [quickKeys, setQuickKeys] = useState<SellerApiKeyRecord[]>([]);
  const [quickRawKey, setQuickRawKey] = useState<string | null>(null);
  const [quickKeyError, setQuickKeyError] = useState<string | null>(null);
  const [snippetTab, setSnippetTab] = useState<"curl" | "json">("curl");
  const [modalCopied, setModalCopied] = useState<string | null>(null);
  const [baseOrigin, setBaseOrigin] = useState("https://gazaarabia.com");

  const modalCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasLoadedOnceRef = useRef(false);

  useEffect(() => {
    setBaseOrigin(
      typeof window !== "undefined"
        ? window.location.origin
        : "https://gazaarabia.com"
    );

    const rawSource =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("source")?.trim().toLowerCase() || null
        : null;

    if (rawSource && VALID_SOURCE_FILTERS.has(rawSource as Exclude<SourceFilter, "all">)) {
      setSourceFilter(rawSource as SourceFilter);
      setShowFilters(true);
    }
    setUrlReady(true);

    return () => {
      if (modalCopyTimerRef.current) clearTimeout(modalCopyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!showImportModal) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowImportModal(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [showImportModal]);

  const loadImportModalData = useCallback(
    async (isCancelled?: () => boolean) => {
      if (!token) return;
      setModalLoading(true);
      setModalLoadError(null);

      const [statusResult, keysResult] = await Promise.allSettled([
        storeIntegrationService.getStatus(token),
        apiKeyService.list(token),
      ]);

      if (isCancelled?.()) return;

      if (statusResult.status === "fulfilled") {
        setStoreStatus(statusResult.value);
      } else {
        setModalLoadError(
          statusResult.reason?.message || "Failed to load channel connection status."
        );
      }

      if (keysResult.status === "fulfilled") {
        setQuickKeys(keysResult.value.data || []);
      } else if (statusResult.status === "fulfilled") {
        setQuickKeyError(keysResult.reason?.message || "Failed to load API keys.");
      }

      setModalLoading(false);
    },
    [token]
  );

  useEffect(() => {
    if (!showImportModal || !token) return;
    let cancelled = false;
    loadImportModalData(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [showImportModal, token, loadImportModalData]);

  const fetchCategories = useCallback(async () => {
    if (!token) return;
    try {
      const res = await fetch("/api/categories", {
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });
      const data = await res.json();
      setCategories(data.data || []);
    } catch (error) {
      console.error("Error fetching categories:", error);
    }
  }, [token]);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearch(searchTerm);
    }, 500);
    return () => clearTimeout(handler);
  }, [searchTerm]);

  const fetchProducts = useCallback(async () => {
    if (!token) return;
    try {
      if (hasLoadedOnceRef.current) setLoading(true);

      const res = await productService.getAll(token, {
        search: debouncedSearch,
        status: statusFilter !== "all" ? statusFilter : undefined,
        categoryId: categoryFilter !== "all" ? categoryFilter : undefined,
        source: sourceFilter !== "all" ? sourceFilter : undefined,
        page: currentPage,
        limit: pageSize,
      });
      setProducts(res.data || []);
      setTotalCount(res.total || 0);
      if (res.stats) {
        setApiStats(res.stats);
      }
    } catch (error) {
      console.error("Error fetching products:", error);
    } finally {
      hasLoadedOnceRef.current = true;
      setInitialLoading(false);
      setLoading(false);
    }
  }, [
    token,
    debouncedSearch,
    statusFilter,
    categoryFilter,
    sourceFilter,
    currentPage,
    pageSize,
  ]);

  useEffect(() => {
    if (token && urlReady) {
      setSelectedIds([]);
      fetchProducts();
      if (categories.length === 0) fetchCategories();
    }
  }, [
    token,
    urlReady,
    fetchProducts,
    categories.length,
    fetchCategories,
  ]);

  const updateSourceFilter = (nextSource: SourceFilter) => {
    setSourceFilter(nextSource);
    setCurrentPage(1);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (nextSource === "all") {
        url.searchParams.delete("source");
      } else {
        url.searchParams.set("source", nextSource);
      }
      window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
    }
  };

  const clearAllFilters = () => {
    setStatusFilter("all");
    setCategoryFilter("all");
    updateSourceFilter("all");
    setSearchTerm("");
    setCurrentPage(1);
  };

  const openImportModal = () => {
    setWooSyncFeedback(null);
    setQuickKeyError(null);
    setModalTab(
      sourceFilter === "woocommerce" || sourceFilter === "shopify"
        ? sourceFilter
        : "custom_api"
    );
    setShowImportModal(true);
  };

  const totalPages = Math.ceil(totalCount / pageSize);
  const paginatedProducts = products;

  const handleDelete = (id: number) => {
    setPopUpAlertData({
      isOpen: true,
      type: "confirm",
      message: "Are you sure you want to delete this product?",
      onConfirm: async () => {
        try {
          await productService.remove(token!, id);
          setProducts((prev) => prev.filter((p) => p.id !== id));
          setTotalCount((prev) => Math.max(0, prev - 1));
          setSelectedIds((prev) => prev.filter((item) => item !== id));
          setPopUpAlertData({
            isOpen: true,
            type: "success",
            message: "Product deleted successfully.",
          });
        } catch (error: any) {
          console.error("Delete product error:", error);
          setPopUpAlertData({
            isOpen: true,
            type: "error",
            message: error.message || "Failed to delete product.",
          });
        }
      },
      onCancel: () => setPopUpAlertData((prev) => ({ ...prev, isOpen: false })),
    });
  };

  const handleEdit = (id: number) => {
    router.push(`/seller/products/form/${id}`);
  };

  const handleSelectAll = () => {
    if (selectedIds.length === paginatedProducts.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(paginatedProducts.map((p) => p.id));
    }
  };

  const handleSelectOne = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((i) => i !== id) : [...prev, id]
    );
  };

  const handleBulkStatusUpdate = async (active: boolean) => {
    if (selectedIds.length === 0) return;

    try {
      setIsBulkUpdating(true);
      await productService.bulkUpdateStatus(token!, selectedIds, active);

      setPopUpAlertData({
        isOpen: true,
        type: "success",
        message: `Successfully ${active ? "activated" : "deactivated"} ${selectedIds.length} products.`,
      });

      setSelectedIds([]);
      fetchProducts();
    } catch (error) {
      console.error("Bulk update error:", error);
      setPopUpAlertData({
        isOpen: true,
        type: "error",
        message: "Failed to update products.",
      });
    } finally {
      setIsBulkUpdating(false);
    }
  };

  const formatGBP = (amount: number) =>
    new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(amount);

  const customApiEndpoint = `${baseOrigin}/api/v1/seller/products`;
  const activeQuickKeysCount = quickKeys.filter((k) => k.isActive).length;

  const sampleJsonSnippet = JSON.stringify(
    {
      externalProductId: "UK-ABAYA-105",
      title: "Emerald Silk Pleated Abaya",
      categorySlug: "abayas",
      shortDescription: "Lightweight flowing UK silk pleated open abaya.",
      currency: "GBP",
      sellingPrice: 74.0,
      discountPrice: 64.0,
      active: true,
      images: ["https://myukshop.co.uk/uploads/emerald-abaya.jpg"],
      variants: [
        {
          externalVariantId: "UK-105-54",
          sku: "EM-54",
          size: "54",
          color: "Emerald",
          price: 64.0,
          stock: 10,
        },
      ],
    },
    null,
    2
  );

  const sampleCurlSnippet = `curl -X POST "${customApiEndpoint}" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${quickRawKey || "ga_live_your_api_key_here"}" \\
  -d '${sampleJsonSnippet}'`;

  const handleModalCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setModalCopied(key);
      if (modalCopyTimerRef.current) clearTimeout(modalCopyTimerRef.current);
      modalCopyTimerRef.current = setTimeout(() => setModalCopied(null), 2000);
    } catch {
      setQuickKeyError("Clipboard permission denied. Please copy manually.");
    }
  };

  const handleQuickCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || quickCreatingKey) return;
    setQuickCreatingKey(true);
    setQuickKeyError(null);
    try {
      const name = quickKeyName.trim() || "Quick Custom API Key";
      const res = await apiKeyService.create(token, name);
      setQuickRawKey(res.rawKey);
      setQuickKeys((prev) => [res.data, ...prev]);
      setStoreStatus((prev) =>
        prev
          ? {
              ...prev,
              customApi: {
                ...prev.customApi,
                connected: true,
                activeKeysCount: prev.customApi.activeKeysCount + 1,
              },
            }
          : prev
      );
      setQuickKeyName("");
    } catch (err: any) {
      setQuickKeyError(err?.message || "Failed to generate API key.");
    } finally {
      setQuickCreatingKey(false);
    }
  };

  const handleWooSyncNow = async () => {
    if (!token || !storeStatus?.id || !storeStatus.woocommerce?.connected || wooSyncing) {
      return;
    }

    setWooSyncing(true);
    setWooSyncFeedback(null);

    try {
      const result = await storeIntegrationService.syncWooCommerce(token, storeStatus.id);
      if (result.error || result.success === false) {
        setWooSyncFeedback({
          type: "error",
          text:
            result.error ||
            "WooCommerce sync failed. Please verify your store URL and API credentials.",
        });
      } else {
        const imported = result.imported ?? 0;
        const skipped = result.skipped ?? 0;
        setWooSyncFeedback({
          type: "success",
          text: `Imported ${imported}, Skipped ${skipped}`,
        });
        await Promise.all([
          fetchProducts(),
          storeIntegrationService
            .getStatus(token)
            .then((updated) => setStoreStatus(updated))
            .catch(() => {
              /* ignore secondary status refresh error */
            }),
        ]);
      }
    } catch (err: any) {
      setWooSyncFeedback({
        type: "error",
        text: err?.message || "Failed to sync WooCommerce products.",
      });
    } finally {
      setWooSyncing(false);
    }
  };

  const selectedCategoryName =
    categories.find((cat) => String(cat.id) === String(categoryFilter))?.name ||
    categoryFilter;

  const activeFilterCount =
    (sourceFilter !== "all" ? 1 : 0) +
    (statusFilter !== "all" ? 1 : 0) +
    (categoryFilter !== "all" ? 1 : 0);

  const hasActiveFilters = activeFilterCount > 0;

  if (status === "loading" || initialLoading) return <SellerLoader />;

  const isWooConnected = Boolean(storeStatus?.woocommerce?.connected && storeStatus?.id);
  const isShopifyConnected = Boolean(storeStatus?.shopify?.connected);

  const modalTabs: {
    id: ImportModalTab;
    label: string;
    icon: typeof KeyRound;
    badge: string;
    activeIconClass: string;
    badgeClass: string;
    ringClass: string;
  }[] = [
    {
      id: "custom_api",
      label: "Custom API",
      icon: KeyRound,
      badge: `${activeQuickKeysCount} Keys`,
      activeIconClass: "text-indigo-600",
      badgeClass:
        activeQuickKeysCount > 0
          ? "bg-indigo-50 text-indigo-700"
          : "bg-gray-200/80 text-gray-600",
      ringClass: "focus-visible:ring-indigo-500",
    },
    {
      id: "woocommerce",
      label: "WooCommerce",
      icon: Globe,
      badge: isWooConnected ? "Connected" : "Setup",
      activeIconClass: "text-purple-600",
      badgeClass: isWooConnected
        ? "bg-emerald-50 text-emerald-700"
        : "bg-gray-200/80 text-gray-600",
      ringClass: "focus-visible:ring-purple-500",
    },
    {
      id: "shopify",
      label: "Shopify",
      icon: Store,
      badge: isShopifyConnected ? "Connected" : "Setup",
      activeIconClass: "text-emerald-600",
      badgeClass: isShopifyConnected
        ? "bg-emerald-50 text-emerald-700"
        : "bg-gray-200/80 text-gray-600",
      ringClass: "focus-visible:ring-emerald-500",
    },
  ];

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const delta = e.key === "ArrowRight" ? 1 : -1;
    const nextIdx = (idx + delta + modalTabs.length) % modalTabs.length;
    setModalTab(modalTabs[nextIdx].id);
  };

  return (
    <div className="p-2 sm:p-4 lg:p-6 max-w-[1600px] mx-auto w-full space-y-6 sm:space-y-8 animate-fadeIn">
      {/* Header Section */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-4 sm:gap-6">
        <div>
          <h1 className="text-3xl sm:text-4xl font-black text-gray-900 tracking-tight">
            Inventory <span className="text-[var(--brand-primary)]">Management</span>
          </h1>
          <p className="text-sm sm:text-base text-gray-500 mt-1.5 font-medium">
            Manage, track and optimize your multi-channel product catalog.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto">
          <button
            type="button"
            onClick={openImportModal}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 hover:border-indigo-300 px-5 py-3.5 rounded-xl font-bold text-sm shadow-sm hover:shadow active:scale-95 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
          >
            <UploadCloud size={18} />
            <span>Import / Sync Store</span>
          </button>
          <button
            type="button"
            onClick={() => router.push("/seller/products/form")}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2.5 bg-[var(--brand-primary)] hover:bg-[#c32230] text-white px-6 py-3.5 rounded-xl font-bold text-sm shadow-md shadow-red-500/20 hover:shadow-lg hover:shadow-red-500/30 active:scale-95 transition-all duration-200 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-2"
          >
            <Plus size={18} className="group-hover:rotate-90 transition-transform duration-300" />
            <span>Create Product</span>
          </button>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
        {[
          {
            label: "Total Stock",
            value: apiStats.totalStock,
            icon: Package,
            tone: "blue" as const,
            suffix: " Units",
          },
          {
            label: "Total Sold",
            value: apiStats.totalSold,
            icon: ShoppingBag,
            tone: "emerald" as const,
            suffix: " Items",
          },
          {
            label: "Average Rating",
            value: apiStats.averageRating,
            icon: Star,
            tone: "amber" as const,
            suffix: " / 5.0",
          },
        ].map((stat, i) => {
          const styles = STAT_CARD_STYLES[stat.tone];
          return (
            <div
              key={i}
              className="bg-white p-6 sm:p-7 rounded-3xl sm:rounded-[2rem] border border-gray-100 shadow-sm hover:shadow-md transition-shadow group relative overflow-hidden"
            >
              <div
                className={`absolute top-0 right-0 w-24 h-24 -mr-8 -mt-8 ${styles.blob} rounded-full transition-transform group-hover:scale-150 duration-700`}
              />
              <div className="flex items-center gap-5 relative z-10">
                <div
                  className={`p-4 rounded-2xl ${styles.iconWrap} group-hover:scale-110 transition-transform duration-300`}
                >
                  <stat.icon size={26} />
                </div>
                <div>
                  <p className="text-xs font-bold text-gray-400 uppercase tracking-widest">
                    {stat.label}
                  </p>
                  <h3 className="text-2xl sm:text-3xl font-black text-gray-900 mt-1">
                    {stat.value}
                    <span className="text-sm font-bold text-gray-400 ml-1">
                      {stat.suffix}
                    </span>
                  </h3>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Main Content Area */}
      <div className="bg-white rounded-3xl sm:rounded-[2.5rem] border border-gray-100 shadow-sm overflow-hidden relative">
        {/* Toolbar */}
        <div className="p-5 sm:p-7 border-b border-gray-100 space-y-5">
          <div className="flex flex-col md:flex-row justify-between items-stretch md:items-center gap-4">
            <div className="relative w-full md:w-96 group">
              <Search
                size={18}
                className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-[var(--brand-primary)] transition-colors pointer-events-none"
              />
              <input
                type="text"
                placeholder="Search by title, brand, or category..."
                aria-label="Search products"
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setCurrentPage(1);
                }}
                className="no-focus-ring w-full bg-gray-50 border border-gray-200/80 rounded-2xl pl-11 pr-10 py-3.5 text-sm font-medium text-gray-900 placeholder:text-gray-400 focus:bg-white focus:border-[var(--brand-primary)]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]/25 transition-all"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm("");
                    setCurrentPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-200/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between md:justify-end gap-3 sm:gap-4 flex-wrap">
              <button
                type="button"
                aria-expanded={showFilters}
                onClick={() => setShowFilters((prev) => !prev)}
                className={`inline-flex items-center gap-2 px-5 py-3.5 rounded-2xl font-bold text-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900/30 ${
                  showFilters
                    ? "bg-gray-900 text-white shadow-sm"
                    : "bg-gray-50 text-gray-700 border border-gray-200/70 hover:bg-gray-100"
                }`}
              >
                <Filter size={16} />
                <span>Filters</span>
                {activeFilterCount > 0 && (
                  <span
                    className={`inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-black ${
                      showFilters
                        ? "bg-white text-gray-900"
                        : "bg-[var(--brand-primary)] text-white"
                    }`}
                  >
                    {activeFilterCount}
                  </span>
                )}
                <ChevronDown
                  size={16}
                  className={`transition-transform duration-300 ${
                    showFilters ? "rotate-180" : ""
                  }`}
                />
              </button>
              <div className="hidden lg:block h-8 w-px bg-gray-100 mx-1" />
              <div className="text-xs sm:text-sm text-gray-400 font-bold uppercase tracking-widest">
                Showing {paginatedProducts.length} of {totalCount} Results
              </div>
            </div>
          </div>

          {/* Expanded Filters */}
          {showFilters && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6 pt-5 border-t border-gray-100 animate-fadeIn">
              <div className="space-y-1.5">
                <label
                  htmlFor="filter-status"
                  className="block text-[10px] font-black uppercase tracking-widest text-gray-400 ml-1"
                >
                  Status
                </label>
                <div className="relative">
                  <select
                    id="filter-status"
                    value={statusFilter}
                    onChange={(e) => {
                      setStatusFilter(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="no-focus-ring w-full bg-gray-50 border border-gray-200/80 rounded-xl px-4 py-3 pr-10 text-sm font-bold text-gray-800 focus:bg-white focus:border-[var(--brand-primary)]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]/25 appearance-none cursor-pointer transition-all"
                  >
                    <option value="all">All Statuses</option>
                    <option value="active">Live (Active)</option>
                    <option value="inactive">Draft (Inactive)</option>
                  </select>
                  <ChevronDown
                    size={16}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="filter-category"
                  className="block text-[10px] font-black uppercase tracking-widest text-gray-400 ml-1"
                >
                  Category
                </label>
                <div className="relative">
                  <select
                    id="filter-category"
                    value={categoryFilter}
                    onChange={(e) => {
                      setCategoryFilter(e.target.value);
                      setCurrentPage(1);
                    }}
                    className="no-focus-ring w-full bg-gray-50 border border-gray-200/80 rounded-xl px-4 py-3 pr-10 text-sm font-bold text-gray-800 focus:bg-white focus:border-[var(--brand-primary)]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]/25 appearance-none cursor-pointer transition-all"
                  >
                    <option value="all">All Categories</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={16}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="filter-source"
                  className="block text-[10px] font-black uppercase tracking-widest text-gray-400 ml-1"
                >
                  Channel / Source
                </label>
                <div className="relative">
                  <select
                    id="filter-source"
                    value={sourceFilter}
                    onChange={(e) => updateSourceFilter(e.target.value as SourceFilter)}
                    className="no-focus-ring w-full bg-gray-50 border border-gray-200/80 rounded-xl px-4 py-3 pr-10 text-sm font-bold text-gray-800 focus:bg-white focus:border-[var(--brand-primary)]/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]/25 appearance-none cursor-pointer transition-all"
                  >
                    {SOURCE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={16}
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                  />
                </div>
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={clearAllFilters}
                  disabled={!hasActiveFilters && !searchTerm}
                  className="px-4 py-3 rounded-xl text-sm font-bold text-gray-500 hover:text-rose-600 hover:bg-rose-50 disabled:opacity-40 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                >
                  Clear all filters
                </button>
              </div>
            </div>
          )}

          {/* Active Filter Chips */}
          {hasActiveFilters && (
            <div
              className="flex flex-wrap items-center gap-2 pt-1"
              aria-label="Active filters"
            >
              <span className="text-[11px] font-black uppercase tracking-wider text-gray-400 mr-1">
                Active Filters:
              </span>

              {sourceFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => updateSourceFilter("all")}
                  aria-label={`Clear channel filter ${SOURCE_CHIP_STYLES[sourceFilter].label}`}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-bold border transition-all hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${SOURCE_CHIP_STYLES[sourceFilter].chipClass}`}
                >
                  <span
                    className={`w-2 h-2 rounded-full ${SOURCE_CHIP_STYLES[sourceFilter].dotClass}`}
                  />
                  <span>Channel: {SOURCE_CHIP_STYLES[sourceFilter].label}</span>
                  <X size={13} />
                </button>
              )}

              {statusFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter("all");
                    setCurrentPage(1);
                  }}
                  aria-label="Clear status filter"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-gray-100 text-gray-700 border border-gray-200 hover:bg-gray-200/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500"
                >
                  <span>
                    Status: {statusFilter === "active" ? "Live (Active)" : "Draft (Inactive)"}
                  </span>
                  <X size={13} />
                </button>
              )}

              {categoryFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter("all");
                    setCurrentPage(1);
                  }}
                  aria-label="Clear category filter"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-bold bg-gray-100 text-gray-700 border border-gray-200 hover:bg-gray-200/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500"
                >
                  <span>Category: {selectedCategoryName}</span>
                  <X size={13} />
                </button>
              )}

              {activeFilterCount > 1 && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="text-xs font-bold text-rose-600 hover:text-rose-700 px-2.5 py-1 rounded-lg hover:bg-rose-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                >
                  Clear all
                </button>
              )}
            </div>
          )}

          {/* Bulk Actions Bar */}
          {selectedIds.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between bg-[var(--brand-primary)] text-white px-4 sm:px-6 py-4 rounded-2xl animate-slideUp gap-4">
              <div className="flex items-center gap-4">
                <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center font-black text-sm">
                  {selectedIds.length}
                </div>
                <span className="font-bold text-sm">Products Selected</span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
                <button
                  type="button"
                  disabled={isBulkUpdating}
                  onClick={() => handleBulkStatusUpdate(true)}
                  className="px-5 py-2 bg-white text-[var(--brand-primary)] rounded-xl font-bold text-sm hover:bg-gray-50 transition-all disabled:opacity-50 flex items-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <CheckCircle size={16} />
                  Activate
                </button>
                <button
                  type="button"
                  disabled={isBulkUpdating}
                  onClick={() => handleBulkStatusUpdate(false)}
                  className="px-5 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl font-bold text-sm transition-all disabled:opacity-50 flex items-center gap-2 border border-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  <XCircle size={16} />
                  Deactivate
                </button>
                <div className="hidden sm:block w-px h-6 bg-white/20 mx-1" />
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-white/80 hover:text-white font-bold text-sm px-2 py-1 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Table Container */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] whitespace-nowrap text-left border-collapse">
            <thead>
              <tr className="bg-gray-50/50">
                <th className="py-5 px-6 sm:px-8 w-12">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={
                      selectedIds.length === paginatedProducts.length &&
                      paginatedProducts.length > 0
                    }
                    aria-label="Select all products on this page"
                    onClick={handleSelectAll}
                    className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-1 ${
                      selectedIds.length === paginatedProducts.length &&
                      paginatedProducts.length > 0
                        ? "bg-[var(--brand-primary)] border-[var(--brand-primary)]"
                        : "border-gray-200 hover:border-[var(--brand-primary)]"
                    }`}
                  >
                    {selectedIds.length === paginatedProducts.length &&
                      paginatedProducts.length > 0 && (
                        <Check size={14} className="text-white" />
                      )}
                  </button>
                </th>
                <th className="py-5 px-6 sm:px-8 text-[10px] font-black uppercase tracking-[0.2em] text-gray-400">
                  Product Info
                </th>
                <th className="py-5 px-6 sm:px-8 text-[10px] font-black uppercase tracking-[0.2em] text-gray-400">
                  Brand &amp; Category
                </th>
                <th className="py-5 px-6 sm:px-8 text-[10px] font-black uppercase tracking-[0.2em] text-gray-400">
                  Inventory Details
                </th>
                <th className="py-5 px-6 sm:px-8 text-[10px] font-black uppercase tracking-[0.2em] text-gray-400">
                  Pricing
                </th>
                <th className="py-5 px-6 sm:px-8 text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 text-center">
                  Status
                </th>
                <th className="py-5 px-6 sm:px-8 text-[10px] font-black uppercase tracking-[0.2em] text-gray-400 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {loading && !initialLoading ? (
                <tr>
                  <td colSpan={7} className="py-32 text-center">
                    <div className="flex flex-col items-center gap-4">
                      <div className="w-12 h-12 border-4 border-[var(--brand-primary)]/20 border-t-[var(--brand-primary)] rounded-full animate-spin" />
                      <p className="text-sm font-bold text-gray-400 uppercase tracking-widest animate-pulse">
                        Syncing Inventory...
                      </p>
                    </div>
                  </td>
                </tr>
              ) : paginatedProducts.length > 0 ? (
                paginatedProducts.map((p) => {
                  const channelBadge = getChannelBadge(p);
                  return (
                    <tr
                      key={p.id}
                      className={`group hover:bg-gray-50/50 transition-all duration-300 ${
                        selectedIds.includes(p.id) ? "bg-gray-50/80" : ""
                      }`}
                    >
                      <td className="py-5 px-6 sm:px-8">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={selectedIds.includes(p.id)}
                          aria-label={`Select ${p.title}`}
                          onClick={() => handleSelectOne(p.id)}
                          className={`w-6 h-6 rounded-lg border-2 flex items-center justify-center cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-1 ${
                            selectedIds.includes(p.id)
                              ? "bg-[var(--brand-primary)] border-[var(--brand-primary)]"
                              : "border-gray-200 hover:border-[var(--brand-primary)]"
                          }`}
                        >
                          {selectedIds.includes(p.id) && (
                            <Check size={14} className="text-white" />
                          )}
                        </button>
                      </td>
                      <td className="py-5 px-6 sm:px-8">
                        <div className="flex items-center gap-5">
                          <div className="relative w-16 h-16 rounded-2xl overflow-hidden bg-gray-100 border border-gray-100 flex-shrink-0 group-hover:scale-105 transition-transform">
                            {p.productimage?.[0]?.url ? (
                              <img
                                src={p.productimage[0].url}
                                alt={p.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-gray-300">
                                <Package size={24} />
                              </div>
                            )}
                          </div>
                          <div>
                            <p className="font-black text-gray-900 text-base sm:text-lg line-clamp-1">
                              {p.title}
                            </p>
                            <div className="flex items-center gap-2.5 mt-1 flex-wrap">
                              <p className="text-[10px] text-gray-400 font-bold uppercase tracking-widest">
                                ID: #{p.id}
                              </p>
                              <div className="flex items-center gap-1 bg-amber-50 px-2 py-0.5 rounded-md">
                                <Star
                                  size={10}
                                  fill="currentColor"
                                  className="text-amber-500"
                                />
                                <span className="text-[10px] font-black text-amber-700">
                                  {p.averageRating}
                                </span>
                                <span className="text-[8px] font-bold text-amber-400">
                                  ({p.totalReviews})
                                </span>
                              </div>
                              <span
                                className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${channelBadge.className}`}
                              >
                                {channelBadge.label}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-5 px-6 sm:px-8">
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2 text-gray-700">
                            <Tag size={12} className="text-blue-400" />
                            <span className="text-[10px] font-black uppercase tracking-wider">
                              {p.brand?.name || "No Brand"}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-gray-500">
                            <AlertCircle size={12} className="text-gray-300" />
                            <span className="text-[10px] font-bold uppercase tracking-tight">
                              {p.categories?.name || p.category?.name || "General"}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-5 px-6 sm:px-8">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-4 bg-blue-50/50 px-3 py-1.5 rounded-xl border border-blue-50">
                            <div className="flex items-center gap-2">
                              <Package size={14} className="text-blue-500" />
                              <span className="text-[10px] font-black text-blue-900 uppercase tracking-wider">
                                Stock
                              </span>
                            </div>
                            <span className="text-sm font-black text-blue-600">
                              {p.totalStock}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-4 bg-emerald-50/50 px-3 py-1.5 rounded-xl border border-emerald-50">
                            <div className="flex items-center gap-2">
                              <ShoppingBag size={14} className="text-emerald-500" />
                              <span className="text-[10px] font-black text-emerald-900 uppercase tracking-wider">
                                Sold
                              </span>
                            </div>
                            <span className="text-sm font-black text-emerald-600">
                              {p.totalSold}
                            </span>
                          </div>
                        </div>
                      </td>
                      <td className="py-5 px-6 sm:px-8">
                        <div className="flex flex-col">
                          <span className="text-xl font-black text-gray-900">
                            {formatGBP(p.sellingPrice)}
                          </span>
                          <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest">
                            Base Price
                          </span>
                        </div>
                      </td>
                      <td className="py-5 px-6 sm:px-8 text-center">
                        <span
                          className={`inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest border transition-colors ${
                            p.active
                              ? "bg-emerald-50 text-emerald-600 border-emerald-100"
                              : "bg-rose-50 text-rose-600 border-rose-100"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              p.active ? "bg-emerald-500" : "bg-rose-500"
                            } animate-pulse`}
                          />
                          {p.active ? "Live" : "Draft"}
                        </span>
                      </td>
                      <td className="py-5 px-6 sm:px-8">
                        <div className="flex justify-end gap-2.5">
                          <button
                            type="button"
                            onClick={() => handleEdit(p.id)}
                            aria-label={`Edit ${p.title}`}
                            className="p-3 rounded-2xl bg-white border border-gray-100 text-gray-400 hover:text-[var(--brand-secondary)] hover:border-[var(--brand-secondary)]/30 hover:shadow-lg hover:shadow-[var(--brand-secondary)]/5 transition-all active:scale-95 group/btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-secondary)]"
                            title="Edit Product"
                          >
                            <Pencil
                              size={18}
                              className="group-hover/btn:scale-110 transition-transform"
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(p.id)}
                            aria-label={`Delete ${p.title}`}
                            className="p-3 rounded-2xl bg-white border border-gray-100 text-gray-400 hover:text-rose-500 hover:border-rose-100 hover:shadow-lg hover:shadow-rose-500/5 transition-all active:scale-95 group/btn focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                            title="Delete Product"
                          >
                            <Trash2
                              size={18}
                              className="group-hover/btn:scale-110 transition-transform"
                            />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="py-24 px-6 text-center">
                    <div className="flex flex-col items-center gap-5 max-w-sm mx-auto">
                      <div className="w-20 h-20 bg-gray-50 rounded-full flex items-center justify-center text-gray-300">
                        <ShoppingBag size={40} />
                      </div>
                      <div>
                        <h3 className="text-xl font-black text-gray-900">
                          Inventory Empty
                        </h3>
                        <p className="text-sm text-gray-400 font-medium mt-1.5">
                          No products match your current filters or you haven&apos;t added any yet.
                        </p>
                      </div>
                      {(hasActiveFilters || searchTerm) && (
                        <button
                          type="button"
                          onClick={clearAllFilters}
                          className="px-4 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:ring-offset-2"
                        >
                          Clear Filters
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Footer Pagination */}
        {!initialLoading && products.length > 0 && (
          <div className="p-5 sm:p-7 bg-gray-50/30 border-t border-gray-50">
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              totalItems={totalCount}
              pageSize={pageSize}
              onPageChange={setCurrentPage}
              onPageSizeChange={setPageSize}
            />
          </div>
        )}
      </div>

      {/* 3-Channel Import & Sync Modal */}
      {showImportModal &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-[10000] flex items-center justify-center bg-black/50 backdrop-blur-sm p-3 sm:p-4"
            onClick={() => setShowImportModal(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="import-sync-modal-title"
              className="bg-white rounded-3xl border border-gray-100 shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden animate-fadeIn"
              onClick={(e) => e.stopPropagation()}
            >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-5 sm:px-6 py-4 sm:py-5 border-b border-gray-100 bg-gray-50/80 shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-2xl bg-indigo-600 text-white shadow-md shadow-indigo-200 shrink-0">
                  <UploadCloud size={20} />
                </div>
                <div>
                  <h2
                    id="import-sync-modal-title"
                    className="text-base sm:text-lg font-black text-gray-900"
                  >
                    Import &amp; Sync Store
                  </h2>
                  <p className="text-xs text-gray-500 font-medium">
                    Push products via Custom Website API or sync WooCommerce &amp; Shopify catalogs
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="p-2 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                aria-label="Close modal"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
              {modalLoading ? (
                <div className="py-16 flex flex-col items-center justify-center gap-3 text-center">
                  <RefreshCw size={28} className="text-indigo-600 animate-spin" />
                  <p className="text-sm font-bold text-gray-700">
                    Loading channel connections &amp; API keys...
                  </p>
                  <p className="text-xs text-gray-400">
                    Checking Shopify, WooCommerce, and Custom API status
                  </p>
                </div>
              ) : (
                <>
                  {modalLoadError && (
                    <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <AlertCircle size={16} className="shrink-0" />
                        <span>{modalLoadError}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => loadImportModalData()}
                        className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-100/60 font-bold shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                      >
                        Retry
                      </button>
                    </div>
                  )}

                  {/* 3 Channel Tabs */}
                  <div
                    role="tablist"
                    aria-label="Store import channels"
                    className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-1.5 bg-gray-100 rounded-2xl"
                  >
                    {modalTabs.map((tab, idx) => {
                      const isActive = modalTab === tab.id;
                      const TabIcon = tab.icon;
                      return (
                        <button
                          key={tab.id}
                          id={`import-tab-${tab.id}`}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          aria-controls={`import-tabpanel-${tab.id}`}
                          onClick={() => setModalTab(tab.id)}
                          onKeyDown={(e) => handleTabKeyDown(e, idx)}
                          className={`flex items-center justify-between gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-all focus-visible:outline-none focus-visible:ring-2 ${tab.ringClass} ${
                            isActive
                              ? "bg-white text-gray-900 shadow-sm"
                              : "text-gray-600 hover:text-gray-900"
                          }`}
                        >
                          <span className="inline-flex items-center gap-2">
                            <TabIcon
                              size={15}
                              className={isActive ? tab.activeIconClass : "text-gray-400"}
                            />
                            {tab.label}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${tab.badgeClass}`}
                          >
                            {tab.badge}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Tab 1: Custom Website API */}
                  {modalTab === "custom_api" && (
                    <div
                      id="import-tabpanel-custom_api"
                      role="tabpanel"
                      aria-labelledby="import-tab-custom_api"
                      className="space-y-5 animate-fadeIn"
                    >
                      <div className="rounded-2xl border border-gray-200 bg-gray-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-sm font-bold text-gray-900">
                              Custom Website API
                            </h3>
                            {storeStatus && (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white text-gray-700 border border-gray-200">
                                {storeStatus.customApi.productCount} Synced Products
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500">
                            Push products directly from your custom website, Laravel, Node.js, or ERP using{" "}
                            <code className="font-mono text-gray-700">X-API-Key</code>.
                          </p>
                        </div>
                        <Link
                          href="/seller/integrations?tab=custom_api"
                          onClick={() => setShowImportModal(false)}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold shrink-0 transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                        >
                          <KeyRound size={14} />
                          Manage All Keys
                        </Link>
                      </div>

                      {/* Quick API Key Generator */}
                      <div className="rounded-2xl border border-indigo-100 bg-indigo-50/30 p-4 sm:p-5 space-y-4">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <KeyRound size={16} className="text-indigo-600" />
                            <h3 className="text-sm font-bold text-gray-900">
                              Quick Generate API Key
                            </h3>
                          </div>
                          <span className="text-[11px] font-bold text-indigo-700 bg-white px-2.5 py-0.5 rounded-full border border-indigo-100">
                            {activeQuickKeysCount} / 10 Active
                          </span>
                        </div>

                        {quickKeyError && (
                          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                            <AlertCircle size={15} className="shrink-0" />
                            <span className="flex-1">{quickKeyError}</span>
                          </div>
                        )}

                        {quickRawKey && (
                          <div className="rounded-2xl border-2 border-amber-200 bg-amber-50 p-4 space-y-3">
                            <div className="flex items-start gap-2.5">
                              <AlertTriangle
                                size={16}
                                className="text-amber-600 shrink-0 mt-0.5"
                              />
                              <p className="text-xs font-semibold text-amber-900">
                                Save this secret key now — for security, it will never be shown again.
                              </p>
                            </div>
                            <div className="flex flex-col sm:flex-row gap-2">
                              <code className="flex-1 bg-white border border-amber-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-gray-900 break-all select-all">
                                {quickRawKey}
                              </code>
                              <button
                                type="button"
                                onClick={() => handleModalCopy(quickRawKey, "modalRawKey")}
                                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-1"
                              >
                                {modalCopied === "modalRawKey" ? (
                                  <Check size={14} />
                                ) : (
                                  <Copy size={14} />
                                )}
                                {modalCopied === "modalRawKey" ? "Copied!" : "Copy Key"}
                              </button>
                            </div>
                          </div>
                        )}

                        <form
                          onSubmit={handleQuickCreateKey}
                          className="flex flex-col sm:flex-row gap-2.5"
                        >
                          <input
                            type="text"
                            maxLength={80}
                            value={quickKeyName}
                            onChange={(e) => setQuickKeyName(e.target.value)}
                            placeholder="Key label (e.g. My Website Sync)"
                            aria-label="Quick API Key Name"
                            className="no-focus-ring flex-1 bg-white border border-indigo-200 rounded-xl px-3.5 py-2.5 text-xs font-medium text-gray-900 placeholder:text-gray-400 focus:border-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30"
                          />
                          <button
                            type="submit"
                            disabled={quickCreatingKey || activeQuickKeysCount >= 10}
                            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold shrink-0 transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-1"
                          >
                            {quickCreatingKey ? (
                              <RefreshCw size={14} className="animate-spin" />
                            ) : (
                              <Plus size={14} />
                            )}
                            {quickCreatingKey ? "Generating..." : "Generate Key"}
                          </button>
                        </form>
                      </div>

                      {/* Endpoint & Sample Request */}
                      <div className="space-y-3">
                        <div className="space-y-1.5">
                          <label
                            htmlFor="custom-api-endpoint"
                            className="block text-[10px] font-black uppercase tracking-widest text-gray-400"
                          >
                            Inbound Upsert Endpoint (POST)
                          </label>
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                            <input
                              id="custom-api-endpoint"
                              readOnly
                              value={customApiEndpoint}
                              aria-label="Custom API Endpoint"
                              className="no-focus-ring flex-1 bg-gray-50 border border-gray-200 rounded-xl px-3.5 py-2.5 text-xs font-mono text-gray-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/30"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                handleModalCopy(customApiEndpoint, "modalEndpoint")
                              }
                              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-900 focus-visible:ring-offset-1"
                            >
                              {modalCopied === "modalEndpoint" ? (
                                <Check size={14} />
                              ) : (
                                <Copy size={14} />
                              )}
                              {modalCopied === "modalEndpoint" ? "Copied!" : "Copy Endpoint"}
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-1 gap-2 flex-wrap">
                          <div className="inline-flex rounded-xl bg-gray-100 p-1">
                            <button
                              type="button"
                              onClick={() => setSnippetTab("curl")}
                              className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                                snippetTab === "curl"
                                  ? "bg-white text-gray-900 shadow-sm"
                                  : "text-gray-500 hover:text-gray-800"
                              }`}
                            >
                              cURL
                            </button>
                            <button
                              type="button"
                              onClick={() => setSnippetTab("json")}
                              className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                                snippetTab === "json"
                                  ? "bg-white text-gray-900 shadow-sm"
                                  : "text-gray-500 hover:text-gray-800"
                              }`}
                            >
                              JSON Payload
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              handleModalCopy(
                                snippetTab === "curl"
                                  ? sampleCurlSnippet
                                  : sampleJsonSnippet,
                                "modalSnippet"
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-200 hover:border-indigo-300 text-xs font-bold text-gray-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                          >
                            {modalCopied === "modalSnippet" ? (
                              <Check size={13} className="text-emerald-600" />
                            ) : (
                              <Terminal size={13} />
                            )}
                            {modalCopied === "modalSnippet"
                              ? "Copied!"
                              : `Copy ${snippetTab === "curl" ? "cURL" : "JSON"}`}
                          </button>
                        </div>

                        <pre className="bg-gray-950 text-gray-100 rounded-2xl p-4 text-[11px] leading-relaxed font-mono overflow-x-auto max-h-56">
                          <code>
                            {snippetTab === "curl"
                              ? sampleCurlSnippet
                              : sampleJsonSnippet}
                          </code>
                        </pre>
                      </div>
                    </div>
                  )}

                  {/* Tab 2: WooCommerce */}
                  {modalTab === "woocommerce" && (
                    <div
                      id="import-tabpanel-woocommerce"
                      role="tabpanel"
                      aria-labelledby="import-tab-woocommerce"
                      className="space-y-5 animate-fadeIn"
                    >
                      <ChannelStatusCard
                        icon={Globe}
                        title="WooCommerce Store Sync"
                        subtitle="Pull products, pricing, stock, and imagery from WordPress"
                        connected={isWooConnected}
                        tone="purple"
                        primaryLabel="Store URL"
                        primaryValue={storeStatus?.woocommerce?.siteUrl || "Not configured"}
                        productCount={storeStatus?.woocommerce?.productCount ?? 0}
                        lastSyncedAt={storeStatus?.woocommerce?.lastSyncedAt}
                      />

                      {wooSyncFeedback && (
                        <div
                          className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center gap-2.5 animate-fadeIn ${
                            wooSyncFeedback.type === "error"
                              ? "bg-rose-50 border-rose-200 text-rose-700"
                              : "bg-emerald-50 border-emerald-200 text-emerald-700"
                          }`}
                        >
                          {wooSyncFeedback.type === "error" ? (
                            <AlertCircle size={16} className="shrink-0" />
                          ) : (
                            <CheckCircle2 size={16} className="shrink-0" />
                          )}
                          <span>{wooSyncFeedback.text}</span>
                        </div>
                      )}

                      {!isWooConnected && (
                        <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4 text-xs text-gray-600 leading-relaxed">
                          Connect your WooCommerce Site URL and REST API Consumer Key / Secret first to enable one-click product imports here.
                        </div>
                      )}

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
                        <button
                          type="button"
                          onClick={handleWooSyncNow}
                          disabled={!isWooConnected || wooSyncing}
                          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-purple-600 hover:bg-purple-700 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-bold shadow-sm transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-600 focus-visible:ring-offset-2"
                        >
                          <RefreshCw
                            size={15}
                            className={wooSyncing ? "animate-spin" : ""}
                          />
                          {wooSyncing ? "Syncing WooCommerce..." : "Sync WooCommerce Now"}
                        </button>

                        <Link
                          href="/seller/integrations?tab=woocommerce"
                          onClick={() => setShowImportModal(false)}
                          className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
                        >
                          <ExternalLink size={14} />
                          Configure WooCommerce
                        </Link>
                      </div>
                    </div>
                  )}

                  {/* Tab 3: Shopify */}
                  {modalTab === "shopify" && (
                    <div
                      id="import-tabpanel-shopify"
                      role="tabpanel"
                      aria-labelledby="import-tab-shopify"
                      className="space-y-5 animate-fadeIn"
                    >
                      <ChannelStatusCard
                        icon={Store}
                        title="Shopify App Integration"
                        subtitle="Automatic GraphQL catalog import & live product webhooks"
                        connected={isShopifyConnected}
                        tone="emerald"
                        primaryLabel="Shop Domain"
                        primaryValue={storeStatus?.shopify?.shopDomain || "Not connected"}
                        productCount={storeStatus?.shopify?.productCount ?? 0}
                        lastSyncedAt={storeStatus?.shopify?.lastSyncedAt}
                      />

                      <div className="rounded-2xl border border-gray-200 bg-gray-50/70 p-4 space-y-2">
                        <p className="text-xs font-bold text-gray-900">
                          How One-Way Inbound Sync Works
                        </p>
                        <p className="text-xs text-gray-600 leading-relaxed">
                          Shopify sync runs one-way into Gazaarabia via the Companion App. Your product titles, descriptions, GBP prices, stock levels, and images update automatically via webhooks (
                          <code className="font-mono text-gray-800">products/update</code>,{" "}
                          <code className="font-mono text-gray-800">products/delete</code>), while customer checkout and fulfillment remain native inside Gazaarabia without modifying your Shopify catalog.
                        </p>
                      </div>

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-1">
                        <Link
                          href="/seller/integrations?tab=shopify"
                          onClick={() => setShowImportModal(false)}
                          className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2"
                        >
                          <ExternalLink size={14} />
                          Open Shopify Settings
                        </Link>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 sm:px-6 py-4 bg-gray-50/80 border-t border-gray-100 flex items-center justify-between gap-3 shrink-0">
              <Link
                href="/seller/integrations"
                onClick={() => setShowImportModal(false)}
                className="text-xs font-bold text-indigo-600 hover:text-indigo-700 inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 rounded-lg px-2 py-1"
              >
                <ExternalLink size={13} />
                Open Integrations Hub
              </Link>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="px-5 py-2.5 rounded-xl bg-gray-200 hover:bg-gray-300 text-gray-800 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500"
              >
                Close
              </button>
            </div>
          </div>
        </div>,
          document.body
        )}

      {popUpAlertData.isOpen &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="fixed inset-0 z-[10000]">
            <PopupAlert
              type={popUpAlertData.type as any}
              message={popUpAlertData.message}
              confirmText={popUpAlertData.type === "confirm" ? "Yes" : "OK"}
              cancelText={popUpAlertData.type === "confirm" ? "Cancel" : undefined}
              onConfirm={popUpAlertData.onConfirm}
              onCancel={popUpAlertData.onCancel}
              show={popUpAlertData.isOpen}
            />
          </div>,
          document.body
        )}
    </div>
  );
}
