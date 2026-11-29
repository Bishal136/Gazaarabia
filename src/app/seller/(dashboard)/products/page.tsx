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
  Star,
  Filter,
  ChevronDown,
  Check,
  UploadCloud,
  KeyRound,
  Copy,
  ExternalLink,
  X,
  RefreshCw,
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
    chipClass: "bg-[#eaf5ea] text-[#1e7e34] border-[#c8e6c9]",
    dotClass: "bg-[#009639]",
  },
  woocommerce: {
    label: "WooCommerce",
    chipClass: "bg-[#f0f3f8] text-gray-800 border-gray-300",
    dotClass: "bg-gray-600",
  },
  custom_api: {
    label: "Custom API",
    chipClass: "bg-gray-100 text-gray-800 border-gray-300",
    dotClass: "bg-gray-800",
  },
  manual: {
    label: "Manual",
    chipClass: "bg-gray-50 text-gray-600 border-gray-200",
    dotClass: "bg-gray-400",
  },
};

const CHANNEL_BADGE_MAP: Record<string, { label: string; className: string }> = {
  custom_api: {
    label: "Custom API",
    className: "bg-gray-100 text-gray-800 border-gray-300",
  },
  shopify: {
    label: "Shopify",
    className: "bg-[#eaf5ea] text-[#1e7e34] border-[#c8e6c9]",
  },
  woocommerce: {
    label: "WooCommerce",
    className: "bg-[#f0f3f8] text-gray-800 border-gray-300",
  },
  manual: {
    label: "Manual",
    className: "bg-gray-50 text-gray-600 border-gray-200",
  },
};

function getChannelBadge(product: Product): { label: string; className: string } {
  const source = product.externalSource?.trim().toLowerCase();
  if (source && source !== "manual") {
    return (
      CHANNEL_BADGE_MAP[source] ?? {
        label: product.externalSource as string,
        className: "bg-gray-50 text-gray-700 border-gray-200",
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
  title,
  subtitle,
  connected,
  primaryLabel,
  primaryValue,
  productCount,
  lastSyncedAt,
}: {
  title: string;
  subtitle: string;
  connected: boolean;
  primaryLabel: string;
  primaryValue: string;
  productCount: number;
  lastSyncedAt: string | null | undefined;
}) {
  return (
    <div className="rounded-xl border border-gray-200 bg-[#f5f6fa] p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-gray-900">{title}</h3>
          <p className="text-sm text-gray-500 mt-0.5">{subtitle}</p>
        </div>
        <span
          className={`inline-flex items-center px-3 py-1 rounded-md text-xs font-medium border w-fit ${
            connected
              ? "bg-[#eaf5ea] text-[#1e7e34] border-[#c8e6c9]"
              : "bg-white text-gray-600 border-gray-200"
          }`}
        >
          {connected ? "Connected" : "Not connected"}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-white rounded-lg border border-gray-200/80 p-3.5">
          <p className="text-xs font-medium text-gray-500">{primaryLabel}</p>
          <p
            className="text-sm font-semibold text-gray-900 mt-1 truncate"
            title={primaryValue}
          >
            {primaryValue}
          </p>
        </div>
        <div className="bg-white rounded-lg border border-gray-200/80 p-3.5">
          <p className="text-xs font-medium text-gray-500">Imported products</p>
          <p className="text-lg font-bold text-gray-900 mt-0.5 tabular-nums">
            {productCount}
          </p>
        </div>
        <div className="bg-white rounded-lg border border-gray-200/80 p-3.5">
          <p className="text-xs font-medium text-gray-500">Last synced</p>
          <p className="text-sm font-medium text-gray-800 mt-1">
            {formatSyncDateTime(lastSyncedAt)}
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
    isReady: boolean;
    statusText: string;
  }[] = [
    {
      id: "custom_api",
      label: "Custom Website API",
      isReady: activeQuickKeysCount > 0,
      statusText: activeQuickKeysCount > 0 ? `${activeQuickKeysCount} active` : "",
    },
    {
      id: "woocommerce",
      label: "WooCommerce",
      isReady: isWooConnected,
      statusText: isWooConnected ? "Connected" : "",
    },
    {
      id: "shopify",
      label: "Shopify",
      isReady: isShopifyConnected,
      statusText: isShopifyConnected ? "Connected" : "",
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
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1400px] mx-auto w-full space-y-6 pb-16">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-lg sm:text-xl font-semibold text-gray-900 tracking-tight">
            Product Catalog
          </h2>
          <p className="text-sm text-gray-500 mt-0.5">
            Manage, filter, and sync your Gazaarabia product catalog.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 w-full sm:w-auto">
          <button
            type="button"
            onClick={openImportModal}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-white hover:bg-gray-50 text-gray-800 border border-gray-300 hover:border-gray-400 font-semibold text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 focus-visible:ring-offset-2"
          >
            <UploadCloud size={16} />
            <span>Import / Sync Store</span>
          </button>
          <button
            type="button"
            onClick={() => router.push("/seller/products/form")}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-[var(--brand-primary)] hover:bg-[#c32230] text-white font-semibold text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-2"
          >
            <Plus size={16} />
            <span>Create Product</span>
          </button>
        </div>
      </div>

      {/* Stats Row (Aligned with Seller Overview) */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 sm:gap-5">
        <div className="bg-white rounded-2xl p-5 sm:p-6 border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-gray-800 tracking-tight">
              Total stock
            </h3>
            <p className="text-2xl sm:text-3xl font-bold text-gray-950 tracking-tight mt-1.5 mb-1 tabular-nums">
              {apiStats.totalStock}
            </p>
          </div>
          <p className="text-xs text-gray-400 font-normal">
            Available units across catalog
          </p>
        </div>

        <div className="bg-white rounded-2xl p-5 sm:p-6 border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-gray-800 tracking-tight">
              Total sold
            </h3>
            <p className="text-2xl sm:text-3xl font-bold text-gray-950 tracking-tight mt-1.5 mb-1 tabular-nums">
              {apiStats.totalSold}
            </p>
          </div>
          <p className="text-xs text-gray-400 font-normal">
            Cumulative items purchased
          </p>
        </div>

        <div className="bg-white rounded-2xl p-5 sm:p-6 border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-gray-800 tracking-tight">
              Average rating
            </h3>
            <p className="text-2xl sm:text-3xl font-bold text-gray-950 tracking-tight mt-1.5 mb-1 tabular-nums">
              {apiStats.totalReviews > 0 ? `${apiStats.averageRating} / 5.0` : "No ratings"}
            </p>
          </div>
          <p className="text-xs text-gray-400 font-normal">
            {apiStats.totalReviews > 0
              ? `Based on ${apiStats.totalReviews} customer ${
                  apiStats.totalReviews === 1 ? "review" : "reviews"
                }`
              : "Customer ratings appear here"}
          </p>
        </div>
      </div>

      {/* Main Catalog Card */}
      <div className="bg-white rounded-2xl border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] overflow-hidden relative">
        {/* Toolbar */}
        <div className="p-5 sm:p-6 border-b border-gray-100 space-y-4">
          <div className="flex flex-col md:flex-row justify-between items-stretch md:items-center gap-3.5">
            <div className="relative w-full md:w-96 group">
              <Search
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-gray-700 transition-colors pointer-events-none"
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
                className="no-focus-ring w-full h-10 bg-white border border-gray-300 rounded-lg pl-10 pr-9 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-900 focus:ring-2 focus:ring-gray-900/10 outline-none transition-colors"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm("");
                    setCurrentPage(1);
                  }}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between md:justify-end gap-3 flex-wrap">
              <button
                type="button"
                aria-expanded={showFilters}
                onClick={() => setShowFilters((prev) => !prev)}
                className={`inline-flex items-center gap-2 h-10 px-4 rounded-lg font-semibold text-sm border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 ${
                  showFilters
                    ? "bg-[#f0f3f8] text-gray-900 border-gray-300"
                    : "bg-white text-gray-800 border-gray-300 hover:bg-gray-50 hover:border-gray-400"
                }`}
              >
                <Filter size={15} />
                <span>Filters</span>
                {activeFilterCount > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-xs font-semibold bg-[var(--brand-primary)] text-white">
                    {activeFilterCount}
                  </span>
                )}
                <ChevronDown
                  size={15}
                  className={`transition-transform duration-200 ${
                    showFilters ? "rotate-180" : ""
                  }`}
                />
              </button>
              <div className="hidden lg:block h-6 w-px bg-gray-200" />
              <div className="text-sm text-gray-500 tabular-nums">
                Showing {paginatedProducts.length} of {totalCount} products
              </div>
            </div>
          </div>

          {/* Expanded Filters */}
          {showFilters && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-4 border-t border-gray-100">
              <div className="space-y-1.5">
                <label
                  htmlFor="filter-status"
                  className="block text-xs font-semibold text-gray-600"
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
                    className="no-focus-ring w-full h-10 bg-white border border-gray-300 rounded-lg px-3.5 pr-9 text-sm text-gray-900 focus:border-gray-900 focus:ring-2 focus:ring-gray-900/10 outline-none appearance-none cursor-pointer transition-colors"
                  >
                    <option value="all">All Statuses</option>
                    <option value="active">Live (Active)</option>
                    <option value="inactive">Draft (Inactive)</option>
                  </select>
                  <ChevronDown
                    size={15}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="filter-category"
                  className="block text-xs font-semibold text-gray-600"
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
                    className="no-focus-ring w-full h-10 bg-white border border-gray-300 rounded-lg px-3.5 pr-9 text-sm text-gray-900 focus:border-gray-900 focus:ring-2 focus:ring-gray-900/10 outline-none appearance-none cursor-pointer transition-colors"
                  >
                    <option value="all">All Categories</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={15}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="filter-source"
                  className="block text-xs font-semibold text-gray-600"
                >
                  Channel / Source
                </label>
                <div className="relative">
                  <select
                    id="filter-source"
                    value={sourceFilter}
                    onChange={(e) => updateSourceFilter(e.target.value as SourceFilter)}
                    className="no-focus-ring w-full h-10 bg-white border border-gray-300 rounded-lg px-3.5 pr-9 text-sm text-gray-900 focus:border-gray-900 focus:ring-2 focus:ring-gray-900/10 outline-none appearance-none cursor-pointer transition-colors"
                  >
                    {SOURCE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    size={15}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                  />
                </div>
              </div>

              <div className="flex items-end">
                <button
                  type="button"
                  onClick={clearAllFilters}
                  disabled={!hasActiveFilters && !searchTerm}
                  className="h-10 px-4 rounded-lg text-sm font-medium text-gray-600 hover:text-[var(--brand-primary)] hover:bg-rose-50 disabled:opacity-40 disabled:pointer-events-none transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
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
              <span className="text-xs font-semibold text-gray-500 mr-1">
                Active filters:
              </span>

              {sourceFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => updateSourceFilter("all")}
                  aria-label={`Clear channel filter ${SOURCE_CHIP_STYLES[sourceFilter].label}`}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium border transition-colors hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 ${SOURCE_CHIP_STYLES[sourceFilter].chipClass}`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${SOURCE_CHIP_STYLES[sourceFilter].dotClass}`}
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
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-gray-100 text-gray-700 border border-gray-200 hover:bg-gray-200/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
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
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-medium bg-gray-100 text-gray-700 border border-gray-200 hover:bg-gray-200/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
                >
                  <span>Category: {selectedCategoryName}</span>
                  <X size={13} />
                </button>
              )}

              {activeFilterCount > 1 && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="text-xs font-semibold text-gray-600 hover:text-[var(--brand-primary)] px-2 py-1 rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
                >
                  Clear all
                </button>
              )}
            </div>
          )}

          {/* Bulk Actions Bar */}
          {selectedIds.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between bg-[#f0f3f8] border border-gray-200 text-gray-900 px-4 py-3 rounded-xl gap-3">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center justify-center min-w-[26px] h-6 px-2 rounded-full bg-[var(--brand-primary)] text-white font-semibold text-xs tabular-nums">
                  {selectedIds.length}
                </span>
                <span className="font-semibold text-sm">
                  {selectedIds.length === 1 ? "Product selected" : "Products selected"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={isBulkUpdating}
                  onClick={() => handleBulkStatusUpdate(true)}
                  className="px-4 py-1.5 bg-[#009639] hover:bg-[#007a2d] text-white rounded-lg font-semibold text-sm transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#009639]"
                >
                  <CheckCircle size={15} />
                  Activate
                </button>
                <button
                  type="button"
                  disabled={isBulkUpdating}
                  onClick={() => handleBulkStatusUpdate(false)}
                  className="px-4 py-1.5 bg-white hover:bg-gray-50 text-gray-800 border border-gray-300 rounded-lg font-semibold text-sm transition-colors disabled:opacity-50 inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
                >
                  <XCircle size={15} />
                  Deactivate
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  className="text-gray-600 hover:text-gray-900 font-medium text-sm px-2.5 py-1.5 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Table Container */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] whitespace-nowrap text-left border-collapse">
            <thead>
              <tr className="bg-[#f0f3f8] text-xs font-semibold text-gray-500">
                <th className="py-3 px-5 w-12">
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={
                      selectedIds.length === paginatedProducts.length &&
                      paginatedProducts.length > 0
                    }
                    aria-label="Select all products on this page"
                    onClick={handleSelectAll}
                    className={`w-5 h-5 rounded border flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-1 ${
                      selectedIds.length === paginatedProducts.length &&
                      paginatedProducts.length > 0
                        ? "bg-[var(--brand-primary)] border-[var(--brand-primary)]"
                        : "bg-white border-gray-300 hover:border-gray-500"
                    }`}
                  >
                    {selectedIds.length === paginatedProducts.length &&
                      paginatedProducts.length > 0 && (
                        <Check size={13} className="text-white" />
                      )}
                  </button>
                </th>
                <th className="py-3 px-5">Product</th>
                <th className="py-3 px-5">Brand &amp; Category</th>
                <th className="py-3 px-5">Inventory</th>
                <th className="py-3 px-5">Price</th>
                <th className="py-3 px-5 text-center">Status</th>
                <th className="py-3 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-sm">
              {loading && !initialLoading ? (
                <tr>
                  <td colSpan={7} className="py-20 text-center">
                    <div className="flex flex-col items-center gap-3">
                      <RefreshCw size={22} className="text-gray-400 animate-spin" />
                      <p className="text-sm text-gray-500">Loading products...</p>
                    </div>
                  </td>
                </tr>
              ) : paginatedProducts.length > 0 ? (
                paginatedProducts.map((p) => {
                  const channelBadge = getChannelBadge(p);
                  return (
                    <tr
                      key={p.id}
                      className={`hover:bg-gray-50/60 transition-colors ${
                        selectedIds.includes(p.id) ? "bg-[#f5f6fa]" : ""
                      }`}
                    >
                      <td className="py-4 px-5">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={selectedIds.includes(p.id)}
                          aria-label={`Select ${p.title}`}
                          onClick={() => handleSelectOne(p.id)}
                          className={`w-5 h-5 rounded border flex items-center justify-center cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-1 ${
                            selectedIds.includes(p.id)
                              ? "bg-[var(--brand-primary)] border-[var(--brand-primary)]"
                              : "bg-white border-gray-300 hover:border-gray-500"
                          }`}
                        >
                          {selectedIds.includes(p.id) && (
                            <Check size={13} className="text-white" />
                          )}
                        </button>
                      </td>
                      <td className="py-4 px-5">
                        <div className="flex items-center gap-4">
                          <div className="relative w-14 h-14 rounded-xl overflow-hidden bg-gray-100 border border-gray-100 flex-shrink-0">
                            {p.productimage?.[0]?.url ? (
                              <img
                                src={p.productimage[0].url}
                                alt={p.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center text-gray-300">
                                <Package size={20} />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="font-semibold text-gray-900 text-sm line-clamp-1">
                              {p.title}
                            </p>
                            <div className="flex items-center gap-2 mt-1 flex-wrap text-xs text-gray-500">
                              <span className="tabular-nums">#{p.id}</span>
                              {p.totalReviews > 0 && (
                                <span className="inline-flex items-center gap-1 text-gray-600">
                                  <Star
                                    size={11}
                                    fill="currentColor"
                                    className="text-amber-500"
                                  />
                                  <span className="font-medium">{p.averageRating}</span>
                                  <span className="text-gray-400">({p.totalReviews})</span>
                                </span>
                              )}
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-xs font-medium border ${channelBadge.className}`}
                              >
                                {channelBadge.label}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-4 px-5">
                        <p className="text-sm font-medium text-gray-800">
                          {p.brand?.name || "No brand"}
                        </p>
                        <p className="text-xs text-gray-500 mt-0.5">
                          {p.categories?.name || p.category?.name || "General"}
                        </p>
                      </td>
                      <td className="py-4 px-5">
                        <p className="text-sm font-medium text-gray-900 tabular-nums">
                          {p.totalStock} in stock
                        </p>
                        <p className="text-xs text-gray-500 mt-0.5 tabular-nums">
                          {p.totalSold} sold
                        </p>
                      </td>
                      <td className="py-4 px-5">
                        <p className="text-sm sm:text-base font-semibold text-gray-900 tabular-nums">
                          {formatGBP(p.sellingPrice)}
                        </p>
                      </td>
                      <td className="py-4 px-5 text-center">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-medium border ${
                            p.active
                              ? "bg-[#eaf5ea] text-[#1e7e34] border-[#c8e6c9]"
                              : "bg-rose-50 text-rose-700 border-rose-200"
                          }`}
                        >
                          {p.active ? "Live" : "Draft"}
                        </span>
                      </td>
                      <td className="py-4 px-5">
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => handleEdit(p.id)}
                            aria-label={`Edit ${p.title}`}
                            className="p-2 rounded-lg bg-white border border-gray-200 text-gray-500 hover:text-gray-900 hover:border-gray-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
                            title="Edit Product"
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(p.id)}
                            aria-label={`Delete ${p.title}`}
                            className="p-2 rounded-lg bg-white border border-gray-200 text-gray-500 hover:text-rose-600 hover:border-rose-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                            title="Delete Product"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="py-20 px-6 text-center">
                    <div className="flex flex-col items-center gap-4 max-w-sm mx-auto">
                      <div className="w-14 h-14 bg-[#f5f6fa] rounded-full flex items-center justify-center text-gray-400">
                        <ShoppingBag size={26} />
                      </div>
                      <div>
                        <h3 className="text-base font-semibold text-gray-900">
                          No products found
                        </h3>
                        <p className="text-sm text-gray-500 mt-1">
                          No products match your current filters or you haven&apos;t added any yet.
                        </p>
                      </div>
                      {(hasActiveFilters || searchTerm) && (
                        <button
                          type="button"
                          onClick={clearAllFilters}
                          className="px-4 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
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
          <div className="p-5 sm:p-6 bg-[#f5f6fa]/60 border-t border-gray-100">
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
              className="bg-white rounded-2xl border border-gray-200 shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Modal Header */}
              <div className="flex items-start justify-between px-6 py-4 border-b border-gray-100 bg-white shrink-0 gap-4">
                <div>
                  <h2
                    id="import-sync-modal-title"
                    className="text-base sm:text-lg font-semibold text-gray-900"
                  >
                    Import &amp; Sync Store
                  </h2>
                  <p className="text-sm text-gray-500 mt-0.5">
                    Push products via Custom Website API or sync WooCommerce &amp; Shopify catalogs.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
                  aria-label="Close modal"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 space-y-5 overflow-y-auto flex-1">
                {modalLoading ? (
                  <div className="py-16 flex flex-col items-center justify-center gap-3 text-center">
                    <RefreshCw size={24} className="text-gray-400 animate-spin" />
                    <p className="text-sm font-medium text-gray-700">
                      Loading channel connections &amp; API keys...
                    </p>
                    <p className="text-xs text-gray-500">
                      Checking Shopify, WooCommerce, and Custom Website API status
                    </p>
                  </div>
                ) : (
                  <>
                    {modalLoadError && (
                      <div
                        role="alert"
                        className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-2">
                          <AlertCircle size={16} className="shrink-0" />
                          <span>{modalLoadError}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => loadImportModalData()}
                          className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-700 hover:bg-rose-100/60 font-semibold text-xs shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                        >
                          Retry
                        </button>
                      </div>
                    )}

                    {/* 3 Channel Underline Tabs */}
                    <div
                      role="tablist"
                      aria-label="Store import channels"
                      className="flex items-center gap-6 border-b border-gray-200 overflow-x-auto no-scrollbar"
                    >
                      {modalTabs.map((tab, idx) => {
                        const isActive = modalTab === tab.id;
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
                            className={`pb-3 text-sm whitespace-nowrap inline-flex items-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 rounded-t ${
                              isActive
                                ? "text-gray-900 font-semibold border-b-2 border-[var(--brand-primary)] -mb-[1px]"
                                : "text-gray-500 hover:text-gray-800 font-medium border-b-2 border-transparent -mb-[1px]"
                            }`}
                          >
                            <span>{tab.label}</span>
                            {tab.isReady && tab.statusText && (
                              <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-[#eaf5ea] text-[#1e7e34] border border-[#c8e6c9]">
                                {tab.statusText}
                              </span>
                            )}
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
                        className="space-y-5"
                      >
                        <div className="rounded-xl border border-gray-200 bg-[#f5f6fa] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-sm font-semibold text-gray-900">
                                Custom Website API
                              </h3>
                              {storeStatus && (
                                <span className="px-2 py-0.5 rounded-md text-xs font-medium bg-white text-gray-700 border border-gray-200">
                                  {storeStatus.customApi.productCount} synced
                                </span>
                              )}
                            </div>
                            <p className="text-sm text-gray-500">
                              Push products directly from your custom website, Laravel, Node.js, or ERP using{" "}
                              <span className="font-medium text-gray-800">X-API-Key</span>.
                            </p>
                          </div>
                          <Link
                            href="/seller/integrations?tab=custom_api"
                            onClick={() => setShowImportModal(false)}
                            className="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-lg bg-white hover:bg-gray-50 text-gray-800 border border-gray-300 text-xs font-semibold shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
                          >
                            <KeyRound size={14} />
                            Manage All Keys
                          </Link>
                        </div>

                        {/* Quick API Key Generator */}
                        <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-gray-900">
                              Quick Generate API Key
                            </h3>
                            <span className="text-xs text-gray-500 tabular-nums">
                              {activeQuickKeysCount} of 10 active
                            </span>
                          </div>

                          {quickKeyError && (
                            <div
                              role="alert"
                              className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-sm font-medium flex items-center gap-2"
                            >
                              <AlertCircle size={15} className="shrink-0" />
                              <span className="flex-1">{quickKeyError}</span>
                            </div>
                          )}

                          {quickRawKey && (
                            <div className="rounded-xl border border-[#c8e6c9] bg-[#eaf5ea]/60 p-4 space-y-3">
                              <div className="flex items-start gap-2.5">
                                <CheckCircle2
                                  size={16}
                                  className="text-[#009639] shrink-0 mt-0.5"
                                />
                                <p className="text-sm font-medium text-gray-900">
                                  Copy this secret key now — for security, it will only be shown once.
                                </p>
                              </div>
                              <div className="flex flex-col sm:flex-row gap-2">
                                <code className="flex-1 bg-white border border-gray-200 rounded-lg px-3 py-2 text-xs sm:text-sm font-mono text-gray-900 break-all select-all">
                                  {quickRawKey}
                                </code>
                                <button
                                  type="button"
                                  onClick={() => handleModalCopy(quickRawKey, "modalRawKey")}
                                  className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-sm font-semibold shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
                                >
                                  {modalCopied === "modalRawKey" ? (
                                    <Check size={14} className="text-[#009639]" />
                                  ) : (
                                    <Copy size={14} />
                                  )}
                                  {modalCopied === "modalRawKey" ? "Copied" : "Copy Key"}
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
                              placeholder="Key label, e.g. My Website Sync"
                              aria-label="Quick API Key Name"
                              className="no-focus-ring flex-1 h-10 bg-white border border-gray-300 rounded-lg px-3.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-900 focus:ring-2 focus:ring-gray-900/10 outline-none transition-colors"
                            />
                            <button
                              type="submit"
                              disabled={quickCreatingKey || activeQuickKeysCount >= 10}
                              className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg bg-[var(--brand-primary)] hover:bg-[#c32230] disabled:opacity-50 text-white text-sm font-semibold shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-1"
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
                              className="block text-xs font-semibold text-gray-600"
                            >
                              Inbound Upsert Endpoint (POST)
                            </label>
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                              <input
                                id="custom-api-endpoint"
                                readOnly
                                value={customApiEndpoint}
                                aria-label="Custom API Endpoint"
                                className="no-focus-ring flex-1 h-10 bg-[#f5f6fa] border border-gray-200 rounded-lg px-3.5 text-xs sm:text-sm font-mono text-gray-800 outline-none"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  handleModalCopy(customApiEndpoint, "modalEndpoint")
                                }
                                className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-sm font-medium shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
                              >
                                {modalCopied === "modalEndpoint" ? (
                                  <Check size={14} className="text-[#009639]" />
                                ) : (
                                  <Copy size={14} />
                                )}
                                {modalCopied === "modalEndpoint" ? "Copied" : "Copy URL"}
                              </button>
                            </div>
                          </div>

                          <div className="rounded-xl border border-gray-200 bg-[#f8f9fb] overflow-hidden">
                            <div className="px-4 py-2.5 bg-[#f0f3f8] border-b border-gray-200 flex items-center justify-between gap-2 flex-wrap">
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => setSnippetTab("curl")}
                                  className={`px-3 py-1 rounded-lg text-xs sm:text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 ${
                                    snippetTab === "curl"
                                      ? "bg-white text-gray-900 shadow-sm border border-gray-200"
                                      : "text-gray-600 hover:text-gray-900"
                                  }`}
                                >
                                  cURL
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSnippetTab("json")}
                                  className={`px-3 py-1 rounded-lg text-xs sm:text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 ${
                                    snippetTab === "json"
                                      ? "bg-white text-gray-900 shadow-sm border border-gray-200"
                                      : "text-gray-600 hover:text-gray-900"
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
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-300 hover:bg-gray-50 text-xs font-semibold text-gray-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
                              >
                                {modalCopied === "modalSnippet" ? (
                                  <Check size={13} className="text-[#009639]" />
                                ) : (
                                  <Copy size={13} />
                                )}
                                {modalCopied === "modalSnippet"
                                  ? "Copied"
                                  : `Copy ${snippetTab === "curl" ? "cURL" : "JSON"}`}
                              </button>
                            </div>

                            <pre className="p-4 text-[13px] leading-6 font-mono text-gray-800 overflow-x-auto max-h-56">
                              <code>
                                {snippetTab === "curl"
                                  ? sampleCurlSnippet
                                  : sampleJsonSnippet}
                              </code>
                            </pre>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Tab 2: WooCommerce */}
                    {modalTab === "woocommerce" && (
                      <div
                        id="import-tabpanel-woocommerce"
                        role="tabpanel"
                        aria-labelledby="import-tab-woocommerce"
                        className="space-y-5"
                      >
                        <ChannelStatusCard
                          title="WooCommerce Store Sync"
                          subtitle="Pull products, GBP pricing, stock, and imagery from WordPress."
                          connected={isWooConnected}
                          primaryLabel="Store URL"
                          primaryValue={storeStatus?.woocommerce?.siteUrl || "Not configured"}
                          productCount={storeStatus?.woocommerce?.productCount ?? 0}
                          lastSyncedAt={storeStatus?.woocommerce?.lastSyncedAt}
                        />

                        {wooSyncFeedback && (
                          <div
                            role={wooSyncFeedback.type === "error" ? "alert" : "status"}
                            className={`p-3.5 rounded-xl border text-sm font-medium flex items-center gap-2.5 ${
                              wooSyncFeedback.type === "error"
                                ? "bg-rose-50 border-rose-200 text-rose-700"
                                : "bg-[#eaf5ea] border-[#c8e6c9] text-[#1e7e34]"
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
                          <div className="rounded-xl border border-gray-200 bg-white p-4 text-sm text-gray-600 leading-relaxed">
                            Connect your WooCommerce Site URL and REST API Consumer Key / Secret first to enable one-click product imports here.
                          </div>
                        )}

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
                          <button
                            type="button"
                            onClick={handleWooSyncNow}
                            disabled={!isWooConnected || wooSyncing}
                            className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-[var(--brand-primary)] hover:bg-[#c32230] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-2"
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
                            className="inline-flex items-center justify-center gap-1.5 h-10 px-4 rounded-lg bg-white hover:bg-gray-50 text-gray-800 border border-gray-300 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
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
                        className="space-y-5"
                      >
                        <ChannelStatusCard
                          title="Shopify Companion App"
                          subtitle="Automatic GraphQL catalog import and live product webhooks."
                          connected={isShopifyConnected}
                          primaryLabel="Shop Domain"
                          primaryValue={storeStatus?.shopify?.shopDomain || "Not connected"}
                          productCount={storeStatus?.shopify?.productCount ?? 0}
                          lastSyncedAt={storeStatus?.shopify?.lastSyncedAt}
                        />

                        <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-1.5">
                          <p className="text-sm font-semibold text-gray-900">
                            How one-way inbound sync works
                          </p>
                          <p className="text-sm text-gray-600 leading-relaxed">
                            Shopify sync runs one-way into Gazaarabia via the Companion App. Product titles, descriptions, GBP prices, stock levels, and images update automatically via webhooks, while checkout and fulfillment remain native inside Gazaarabia.
                          </p>
                        </div>

                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-3 pt-1">
                          <Link
                            href="/seller/integrations?tab=shopify"
                            onClick={() => setShowImportModal(false)}
                            className="inline-flex items-center justify-center gap-2 h-10 px-5 rounded-lg bg-[var(--brand-primary)] hover:bg-[#c32230] text-white text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-2"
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
              <div className="px-6 py-4 bg-[#f5f6fa] border-t border-gray-100 flex items-center justify-between gap-3 shrink-0">
                <Link
                  href="/seller/integrations"
                  onClick={() => setShowImportModal(false)}
                  className="text-sm font-medium text-gray-700 hover:text-[var(--brand-primary)] inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 rounded px-1 py-0.5 transition-colors"
                >
                  <ExternalLink size={14} />
                  Open Integrations Hub
                </Link>
                <button
                  type="button"
                  onClick={() => setShowImportModal(false)}
                  className="h-9 px-4 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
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
