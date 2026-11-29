"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import {
  apiKeyService,
  SellerApiKeyRecord,
} from "@/lib/services/seller/apiKeyService";

export interface CustomApiPanelProps {
  token: string;
  productCount?: number;
  onKeysChanged?: () => void;
}

interface NewlyCreatedKey {
  id: number;
  name: string;
  rawKey: string;
}

type EndpointId = "upsert" | "list" | "patch" | "archive";
type CodeLangTab = "curl" | "node" | "php" | "response";

interface EndpointSpec {
  id: EndpointId;
  method: "POST" | "GET" | "PATCH" | "DELETE";
  path: string;
  summary: string;
  statuses: string;
  methodBadge: string;
  darkMethodBadge: string;
}

const API_ENDPOINTS: readonly EndpointSpec[] = [
  {
    id: "upsert",
    method: "POST",
    path: "/api/v1/seller/products",
    summary: "Upsert a single product or batch (up to 50 items)",
    statuses: "201 Created · 200 Updated · 207 Partial · 400 · 401 · 429",
    methodBadge: "bg-[#1E2A4A]/10 text-[#1E2A4A] border-[#1E2A4A]/20",
    darkMethodBadge: "bg-white/10 text-white border-white/15",
  },
  {
    id: "list",
    method: "GET",
    path: "/api/v1/seller/products",
    summary: "List synced products, SKUs, stock, and active status",
    statuses: "200 OK · 401 Unauthorized · 403 Forbidden · 429",
    methodBadge: "bg-[#eaf5ea] text-[#1e7e34] border-[#c8e6c9]",
    darkMethodBadge: "bg-emerald-500/15 text-emerald-300 border-emerald-400/25",
  },
  {
    id: "patch",
    method: "PATCH",
    path: "/api/v1/seller/products/{externalId}",
    summary: "Fast partial update for GBP price, stock, or active flag",
    statuses: "200 Updated · 400 Validation · 404 Not Found · 401 · 429",
    methodBadge: "bg-amber-50 text-amber-800 border-amber-200",
    darkMethodBadge: "bg-amber-500/15 text-amber-300 border-amber-400/25",
  },
  {
    id: "archive",
    method: "DELETE",
    path: "/api/v1/seller/products/{externalId}",
    summary: "Soft-archive a product and deactivate its variants",
    statuses: "200 Archived · 404 Not Found · 401 Unauthorized · 429",
    methodBadge: "bg-rose-50 text-rose-700 border-rose-200",
    darkMethodBadge: "bg-rose-500/15 text-rose-300 border-rose-400/25",
  },
] as const;

const CODE_TABS: ReadonlyArray<{ id: CodeLangTab; label: string }> = [
  { id: "curl", label: "cURL" },
  { id: "node", label: "Node.js" },
  { id: "php", label: "Laravel / PHP" },
  { id: "response", label: "Response" },
];

const API_CONSTRAINTS: ReadonlyArray<{ label: string; value: string; mono?: boolean }> = [
  { label: "Auth Header", value: "X-API-Key: ga_live_...", mono: true },
  { label: "Currency", value: "GBP (£) only" },
  { label: "Rate Limit", value: "120 requests / min" },
  { label: "Batch Limit", value: "Up to 50 products / POST" },
  { label: "Short Summary", value: "Max 120 plain-text chars" },
  { label: "Remote Images", value: "Auto-mirrored 1200×1600 WebP" },
];

function formatDateTime(value: string | null): string {
  if (!value) return "Never used";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "Unknown";
  return parsed.toLocaleString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function buildEndpointCode(
  endpointId: EndpointId,
  lang: CodeLangTab,
  baseUrl: string,
  apiKey: string
): string {
  const sampleExternalId = "UK-ABAYA-105";

  if (endpointId === "upsert") {
    if (lang === "curl") {
      return `curl -X POST "${baseUrl}/api/v1/seller/products" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${apiKey}" \\
  -d '{
    "externalProductId": "${sampleExternalId}",
    "title": "Emerald Silk Pleated Abaya",
    "categorySlug": "abayas",
    "shortDescription": "Lightweight flowing UK silk pleated open abaya.",
    "currency": "GBP",
    "sellingPrice": 74.00,
    "discountPrice": 64.00,
    "active": true,
    "images": ["https://myukshop.co.uk/uploads/emerald-abaya.jpg"],
    "variants": [
      {
        "externalVariantId": "UK-105-54",
        "sku": "EM-54",
        "size": "54",
        "color": "Emerald",
        "price": 64.00,
        "stock": 10
      }
    ]
  }'`;
    }
    if (lang === "node") {
      return `const response = await fetch("${baseUrl}/api/v1/seller/products", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-API-Key": process.env.GAZAARABIA_API_KEY,
  },
  body: JSON.stringify({
    externalProductId: "${sampleExternalId}",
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
  }),
});

const result = await response.json();`;
    }
    if (lang === "php") {
      return `<?php
use Illuminate\\Support\\Facades\\Http;

$response = Http::withHeaders([
    'X-API-Key' => env('GAZAARABIA_API_KEY', '${apiKey}'),
    'Accept'    => 'application/json',
])->post('${baseUrl}/api/v1/seller/products', [
    'externalProductId' => '${sampleExternalId}',
    'title'             => 'Emerald Silk Pleated Abaya',
    'categorySlug'      => 'abayas',
    'shortDescription'  => 'Lightweight flowing UK silk pleated open abaya.',
    'currency'          => 'GBP',
    'sellingPrice'      => 74.00,
    'discountPrice'     => 64.00,
    'active'            => true,
    'images'            => ['https://myukshop.co.uk/uploads/emerald-abaya.jpg'],
    'variants'          => [
        [
            'externalVariantId' => 'UK-105-54',
            'sku'               => 'EM-54',
            'size'              => '54',
            'color'             => 'Emerald',
            'price'             => 64.00,
            'stock'             => 10,
        ],
    ],
]);

$data = $response->json();`;
    }
    return `{
  "success": true,
  "synced": 1,
  "failed": 0,
  "results": [
    {
      "externalProductId": "${sampleExternalId}",
      "gazaarabiaProductId": 241,
      "slug": "emerald-silk-pleated-abaya-8f31a2b4",
      "status": "created",
      "active": true
    }
  ]
}`;
  }

  if (endpointId === "list") {
    if (lang === "curl") {
      return `curl -X GET "${baseUrl}/api/v1/seller/products?page=1&limit=50&source=custom_api" \\
  -H "X-API-Key: ${apiKey}"`;
    }
    if (lang === "node") {
      return `const response = await fetch(
  "${baseUrl}/api/v1/seller/products?page=1&limit=50&source=custom_api",
  {
    headers: {
      "X-API-Key": process.env.GAZAARABIA_API_KEY,
    },
  }
);

const { total, data } = await response.json();`;
    }
    if (lang === "php") {
      return `<?php
use Illuminate\\Support\\Facades\\Http;

$response = Http::withHeaders([
    'X-API-Key' => env('GAZAARABIA_API_KEY', '${apiKey}'),
    'Accept'    => 'application/json',
])->get('${baseUrl}/api/v1/seller/products', [
    'page'   => 1,
    'limit'  => 50,
    'source' => 'custom_api',
]);

$products = $response->json('data');`;
    }
    return `{
  "success": true,
  "total": 1,
  "page": 1,
  "limit": 50,
  "data": [
    {
      "id": 241,
      "externalProductId": "${sampleExternalId}",
      "externalSource": "custom_api",
      "title": "Emerald Silk Pleated Abaya",
      "sellingPrice": 74,
      "discountPrice": 64,
      "baseQty": 10,
      "active": true
    }
  ]
}`;
  }

  if (endpointId === "patch") {
    if (lang === "curl") {
      return `curl -X PATCH "${baseUrl}/api/v1/seller/products/${sampleExternalId}" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${apiKey}" \\
  -d '{
    "sellingPrice": 74.00,
    "discountPrice": 62.00,
    "active": true,
    "variants": [
      { "externalVariantId": "UK-105-54", "stock": 7, "price": 62.00 }
    ]
  }'`;
    }
    if (lang === "node") {
      return `await fetch(\`${baseUrl}/api/v1/seller/products/\${encodeURIComponent(externalId)}\`, {
  method: "PATCH",
  headers: {
    "Content-Type": "application/json",
    "X-API-Key": process.env.GAZAARABIA_API_KEY,
  },
  body: JSON.stringify({
    sellingPrice: 74.0,
    discountPrice: 62.0,
    variants: [{ externalVariantId: "UK-105-54", stock: 7 }],
  }),
});`;
    }
    if (lang === "php") {
      return `<?php
use Illuminate\\Support\\Facades\\Http;

$response = Http::withHeaders([
    'X-API-Key' => env('GAZAARABIA_API_KEY', '${apiKey}'),
    'Accept'    => 'application/json',
])->patch('${baseUrl}/api/v1/seller/products/${sampleExternalId}', [
    'sellingPrice'  => 74.00,
    'discountPrice' => 62.00,
    'variants'      => [
        ['externalVariantId' => 'UK-105-54', 'stock' => 7],
    ],
]);`;
    }
    return `{
  "success": true,
  "data": {
    "externalProductId": "${sampleExternalId}",
    "gazaarabiaProductId": 241,
    "slug": "emerald-silk-pleated-abaya-8f31a2b4",
    "status": "updated"
  }
}`;
  }

  // archive (DELETE)
  if (lang === "curl") {
    return `curl -X DELETE "${baseUrl}/api/v1/seller/products/${sampleExternalId}" \\
  -H "X-API-Key: ${apiKey}"`;
  }
  if (lang === "node") {
    return `await fetch(\`${baseUrl}/api/v1/seller/products/\${encodeURIComponent(externalId)}\`, {
  method: "DELETE",
  headers: {
    "X-API-Key": process.env.GAZAARABIA_API_KEY,
  },
});`;
  }
  if (lang === "php") {
    return `<?php
use Illuminate\\Support\\Facades\\Http;

$response = Http::withHeaders([
    'X-API-Key' => env('GAZAARABIA_API_KEY', '${apiKey}'),
    'Accept'    => 'application/json',
])->delete('${baseUrl}/api/v1/seller/products/${sampleExternalId}');`;
  }
  return `{
  "success": true,
  "message": "Product archived",
  "data": {
    "externalProductId": "${sampleExternalId}",
    "gazaarabiaProductId": 241,
    "slug": "emerald-silk-pleated-abaya-8f31a2b4",
    "status": "archived"
  }
}`;
}

export default function CustomApiPanel({
  token,
  productCount,
  onKeysChanged,
}: CustomApiPanelProps) {
  const [keys, setKeys] = useState<SellerApiKeyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<number | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<number | null>(null);
  const [keyName, setKeyName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [newlyCreatedKey, setNewlyCreatedKey] =
    useState<NewlyCreatedKey | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [baseUrl, setBaseUrl] = useState<string>("https://gazaarabia.com");

  const [selectedEndpointId, setSelectedEndpointId] =
    useState<EndpointId>("upsert");
  const [activeCodeLang, setActiveCodeLang] = useState<CodeLangTab>("curl");

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setBaseUrl(
      typeof window !== "undefined"
        ? window.location.origin
        : "https://gazaarabia.com"
    );
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const fetchKeys = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiKeyService.list(token);
      setKeys(res.data || []);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to load API keys.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchKeys();
  }, [fetchKeys]);

  const handleCopy = useCallback(async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(label);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedId(null), 2000);
    } catch {
      setError("Clipboard permission denied. Please copy manually.");
    }
  }, []);

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || creating) return;

    const trimmedName = keyName.trim() || "Custom Storefront Sync";
    setCreating(true);
    setError(null);
    setStatusMessage(null);

    try {
      const res = await apiKeyService.create(token, trimmedName);
      setNewlyCreatedKey({
        id: res.data.id,
        name: res.data.name,
        rawKey: res.rawKey,
      });
      setKeys((prev) => [res.data, ...prev]);
      setKeyName("");
      onKeysChanged?.();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to generate API key.";
      setError(message);
    } finally {
      setCreating(false);
    }
  };

  const handleRevokeKey = async (id: number) => {
    if (!token || revokingId !== null) return;
    setRevokingId(id);
    setError(null);
    setStatusMessage(null);

    try {
      await apiKeyService.revoke(token, id);
      setKeys((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, isActive: false } : item
        )
      );
      setConfirmRevokeId(null);
      if (newlyCreatedKey?.id === id) {
        setNewlyCreatedKey(null);
      }
      setStatusMessage("API key revoked.");
      onKeysChanged?.();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to revoke API key.";
      setError(message);
    } finally {
      setRevokingId(null);
    }
  };

  const activeCount = useMemo(
    () => keys.filter((k) => k.isActive).length,
    [keys]
  );

  const selectedEndpoint =
    API_ENDPOINTS.find((ep) => ep.id === selectedEndpointId) ??
    API_ENDPOINTS[0];

  const sampleApiKey = newlyCreatedKey?.rawKey || "ga_live_your_api_key_here";
  const baseEndpointUrl = `${baseUrl}/api/v1/seller/products`;

  const activeCode = useMemo(
    () =>
      buildEndpointCode(
        selectedEndpoint.id,
        activeCodeLang,
        baseUrl,
        sampleApiKey
      ),
    [selectedEndpoint.id, activeCodeLang, baseUrl, sampleApiKey]
  );

  return (
    <div className="space-y-5">
      {/* Inline Alerts */}
      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 flex items-center gap-3 text-sm font-medium"
        >
          <AlertCircle size={16} className="text-rose-600 shrink-0" />
          <span className="flex-1 min-w-0">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="p-1 rounded-md hover:bg-rose-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            aria-label="Dismiss error"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          aria-live="polite"
          className="px-4 py-3 rounded-xl border border-[#c8e6c9] bg-[#eaf5ea] text-[#1e7e34] flex items-center gap-3 text-sm font-medium"
        >
          <CheckCircle2 size={16} className="shrink-0" />
          <span className="flex-1 min-w-0">{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="p-1 rounded-md hover:bg-emerald-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#009639]"
            aria-label="Dismiss message"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* One-Time Raw Key Reveal Banner */}
      {newlyCreatedKey && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-4 sm:p-5 space-y-3">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle
                size={18}
                className="text-amber-600 shrink-0 mt-0.5"
              />
              <div className="min-w-0">
                <h4 className="text-sm font-semibold text-gray-900">
                  API Key Generated: {newlyCreatedKey.name}
                </h4>
                <p className="text-xs text-amber-900 mt-0.5">
                  Copy and store this secret key now — for security, it will not
                  be displayed again.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setNewlyCreatedKey(null)}
              className="px-2.5 py-1 rounded-md text-xs font-medium text-amber-900 hover:bg-amber-200/60 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600"
            >
              Dismiss
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <code className="flex-1 min-w-0 bg-white border border-amber-300 rounded-lg px-3.5 py-2.5 text-xs sm:text-sm font-mono font-medium text-gray-900 break-all select-all">
              {newlyCreatedKey.rawKey}
            </code>
            <button
              type="button"
              onClick={() => handleCopy(newlyCreatedKey.rawKey, "rawKey")}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#1E2A4A] hover:bg-[#16203a] text-white text-xs font-semibold transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1E2A4A] focus-visible:ring-offset-2"
            >
              {copiedId === "rawKey" ? <Check size={14} /> : <Copy size={14} />}
              {copiedId === "rawKey" ? "Copied" : "Copy Key"}
            </button>
          </div>
        </div>
      )}

      {/* Section 1: API Keys Console */}
      <section className="bg-white rounded-xl border border-gray-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.04)] overflow-hidden">
        {/* Card Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-gray-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-sm font-semibold text-gray-900">API Keys</h3>
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-medium bg-[#f0f3f8] text-gray-700 tabular-nums">
                {activeCount} / 10 active
              </span>
              {typeof productCount === "number" && (
                <span className="text-xs text-gray-500 tabular-nums">
                  {productCount} synced {productCount === 1 ? "product" : "products"}
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Scoped to inbound catalog sync (<code className="font-mono text-[11px] text-gray-700">products:read</code>,{" "}
              <code className="font-mono text-[11px] text-gray-700">products:write</code>). Keys are SHA-256 hashed at rest.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/seller/products?source=custom_api"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
            >
              View Synced Products
              <ArrowUpRight size={13} />
            </Link>
            <button
              type="button"
              onClick={fetchKeys}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-medium transition-colors disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
            >
              <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
              Refresh
            </button>
          </div>
        </div>

        {/* Inline Key Generator Bar */}
        <form
          onSubmit={handleCreateKey}
          className="px-5 sm:px-6 py-3.5 bg-[#f8f9fb] border-b border-gray-200/80 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
        >
          <input
            type="text"
            maxLength={80}
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="Key label (e.g. UK Storefront Production, ERP Nightly Sync)"
            aria-label="API Key Name"
            className="no-focus-ring flex-1 h-10 bg-white border border-gray-300 rounded-lg px-3.5 text-sm text-gray-900 placeholder:text-gray-400 focus:border-[#1E2A4A] focus:ring-2 focus:ring-[#1E2A4A]/15 outline-none transition-colors"
          />
          <button
            type="submit"
            disabled={creating || activeCount >= 10}
            className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg bg-[var(--brand-primary)] hover:bg-[#c32230] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-2"
          >
            {creating ? (
              <RefreshCw size={15} className="animate-spin" />
            ) : (
              <Plus size={15} />
            )}
            <span>{creating ? "Generating..." : "Generate API Key"}</span>
          </button>
        </form>

        {/* Keys Table */}
        {loading ? (
          <div className="py-10 flex items-center justify-center gap-2.5 text-sm text-gray-500">
            <RefreshCw size={16} className="animate-spin text-[#1E2A4A]" />
            Loading API keys...
          </div>
        ) : keys.length === 0 ? (
          <div className="py-10 px-6 text-center space-y-1.5">
            <KeyRound size={22} className="mx-auto text-gray-300" />
            <p className="text-sm font-medium text-gray-800">
              No API keys created yet
            </p>
            <p className="text-xs text-gray-500 max-w-md mx-auto">
              Generate a key above to authenticate product sync requests from
              your Laravel, Node.js, or custom storefront backend.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#f0f3f8] text-xs font-semibold text-gray-500 border-b border-gray-200/70">
                  <th className="py-2.5 px-5">Name</th>
                  <th className="py-2.5 px-5">Key Prefix</th>
                  <th className="py-2.5 px-5">Status</th>
                  <th className="py-2.5 px-5">Created</th>
                  <th className="py-2.5 px-5">Last Used</th>
                  <th className="py-2.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-xs">
                {keys.map((key) => {
                  const isConfirming = confirmRevokeId === key.id;
                  const isRevoking = revokingId === key.id;
                  return (
                    <tr
                      key={key.id}
                      className="hover:bg-gray-50/70 transition-colors"
                    >
                      <td className="py-3 px-5">
                        <p className="font-medium text-gray-900">{key.name}</p>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {(key.scopes || []).map((scope) => (
                            <span
                              key={scope}
                              className="px-1.5 py-0.5 rounded bg-[#f0f3f8] text-gray-600 font-mono text-[10px]"
                            >
                              {scope}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 px-5">
                        <code className="px-2 py-1 rounded bg-gray-100 text-gray-800 font-mono text-xs">
                          {key.keyPrefix}••••••••
                        </code>
                      </td>
                      <td className="py-3 px-5">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-medium border ${
                            key.isActive
                              ? "bg-[#eaf5ea] text-[#1e7e34] border-[#c8e6c9]"
                              : "bg-gray-100 text-gray-500 border-gray-200"
                          }`}
                        >
                          {key.isActive ? "Active" : "Revoked"}
                        </span>
                      </td>
                      <td className="py-3 px-5 text-gray-600 whitespace-nowrap">
                        {formatDateTime(key.createdAt)}
                      </td>
                      <td className="py-3 px-5 text-gray-600 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Clock size={12} className="text-gray-400" />
                          {formatDateTime(key.lastUsedAt)}
                        </span>
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        {key.isActive ? (
                          isConfirming ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isRevoking}
                                onClick={() => handleRevokeKey(key.id)}
                                className="px-2.5 py-1 rounded-md bg-[var(--brand-primary)] hover:bg-[#c32230] text-white font-semibold text-xs disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)]"
                              >
                                {isRevoking ? "Revoking..." : "Confirm"}
                              </button>
                              <button
                                type="button"
                                disabled={isRevoking}
                                onClick={() => setConfirmRevokeId(null)}
                                className="px-2.5 py-1 rounded-md border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 font-medium text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeId(key.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-gray-200 text-gray-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                            >
                              <Trash2 size={12} />
                              Revoke
                            </button>
                          )
                        ) : (
                          <span className="text-gray-300">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Section 2: Interactive Developer Quickstart & Endpoints Workbench */}
      <section className="bg-white rounded-xl border border-gray-200/80 shadow-[0_1px_3px_rgba(0,0,0,0.04)] overflow-hidden">
        {/* Top Reference Bar */}
        <div className="px-5 sm:px-6 py-4 border-b border-gray-200/80 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-gray-900">
              Developer Quickstart &amp; Endpoints
            </h3>
            <p className="text-xs text-gray-500 mt-0.5">
              Select any endpoint on the left to inspect its request payload,
              SDK snippet, and response format.
            </p>
          </div>

          <div className="flex items-center gap-2 min-w-0 lg:w-[460px] w-full shrink-0">
            <label htmlFor="custom-api-base-endpoint" className="sr-only">
              Base Products Endpoint
            </label>
            <input
              id="custom-api-base-endpoint"
              readOnly
              value={baseEndpointUrl}
              className="no-focus-ring flex-1 min-w-0 h-9 bg-[#f5f6fa] border border-gray-200 rounded-lg px-3 text-xs font-mono text-gray-800 outline-none"
            />
            <button
              type="button"
              onClick={() => handleCopy(baseEndpointUrl, "baseEndpoint")}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-xs font-medium transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
            >
              {copiedId === "baseEndpoint" ? (
                <Check size={13} className="text-[#009639]" />
              ) : (
                <Copy size={13} />
              )}
              {copiedId === "baseEndpoint" ? "Copied" : "Copy URL"}
            </button>
          </div>
        </div>

        {/* 2-Column PC Split: Endpoint Explorer (Left) + Live Navy Code Workbench (Right) */}
        <div className="grid grid-cols-1 xl:grid-cols-12">
          {/* Left Pane: Endpoints + Constraints */}
          <div className="xl:col-span-5 border-b xl:border-b-0 xl:border-r border-gray-200 flex flex-col bg-white">
            <div
              role="tablist"
              aria-label="API endpoints"
              className="divide-y divide-gray-100"
            >
              {API_ENDPOINTS.map((ep) => {
                const isSelected = ep.id === selectedEndpoint.id;
                const fullUrl = `${baseUrl}${ep.path}`;
                const copyKey = `ep-${ep.id}`;
                return (
                  <div
                    key={ep.id}
                    className={`flex items-center justify-between gap-2 pr-3 transition-colors border-l-[3px] ${
                      isSelected
                        ? "bg-[#f5f6fa] border-l-[var(--brand-primary)]"
                        : "bg-white border-l-transparent hover:bg-gray-50/70"
                    }`}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      aria-controls="api-code-workbench"
                      onClick={() => setSelectedEndpointId(ep.id)}
                      className="flex-1 min-w-0 text-left px-4 py-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1E2A4A]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`inline-flex items-center justify-center w-14 py-0.5 rounded border text-[10px] font-semibold font-mono tracking-wide shrink-0 ${ep.methodBadge}`}
                        >
                          {ep.method}
                        </span>
                        <span className="text-xs font-mono font-medium text-gray-900 truncate">
                          {ep.path}
                        </span>
                      </div>
                      <p className="text-xs text-gray-500 mt-1 pl-[66px] leading-snug">
                        {ep.summary}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopy(fullUrl, copyKey)}
                      title={`Copy ${ep.method} URL`}
                      aria-label={`Copy ${ep.method} ${ep.path} URL`}
                      className="p-2 rounded-md text-gray-400 hover:text-gray-700 hover:bg-gray-200/60 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400"
                    >
                      {copiedId === copyKey ? (
                        <Check size={13} className="text-[#009639]" />
                      ) : (
                        <Copy size={13} />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            {/* Compact API Reference Constraints */}
            <div className="p-5 bg-[#fafbfc] border-t border-gray-200 space-y-3 flex-1">
              <p className="text-xs font-semibold text-gray-800">
                Request Rules &amp; Limits
              </p>
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                {API_CONSTRAINTS.map((item) => (
                  <div key={item.label} className="min-w-0">
                    <dt className="text-[11px] text-gray-500">{item.label}</dt>
                    <dd
                      className={`mt-0.5 text-gray-900 font-medium truncate ${
                        item.mono ? "font-mono text-[11px]" : ""
                      }`}
                    >
                      {item.value}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="text-[11px] text-gray-500 pt-1 border-t border-gray-200/70">
                Also accepts{" "}
                <code className="font-mono text-gray-700">
                  Authorization: Bearer ga_live_...
                </code>
                . Upserts are idempotent per{" "}
                <code className="font-mono text-gray-700">externalProductId</code>.
              </p>
            </div>
          </div>

          {/* Right Pane: Dark Navy Code Workbench matching Gazaarabia Sidebar */}
          <div
            id="api-code-workbench"
            role="tabpanel"
            className="xl:col-span-7 bg-[#151c2e] text-gray-100 flex flex-col min-w-0"
          >
            {/* Workbench Toolbar */}
            <div className="px-4 sm:px-5 py-3 bg-[#1c253d] border-b border-white/10 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`px-2 py-0.5 rounded border text-[10px] font-semibold font-mono shrink-0 ${selectedEndpoint.darkMethodBadge}`}
                >
                  {selectedEndpoint.method}
                </span>
                <span className="text-xs font-mono text-gray-200 truncate">
                  {selectedEndpoint.path}
                </span>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <div
                  role="tablist"
                  aria-label="API code snippet languages"
                  className="inline-flex items-center rounded-lg bg-[#111726] p-0.5 border border-white/10"
                >
                  {CODE_TABS.map((tab) => {
                    const isSelected = activeCodeLang === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        id={`snippet-tab-${tab.id}`}
                        aria-selected={isSelected}
                        onClick={() => setActiveCodeLang(tab.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                          isSelected
                            ? "bg-[var(--brand-primary)] text-white"
                            : "text-gray-300 hover:text-white"
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    handleCopy(
                      activeCode,
                      `code-${selectedEndpoint.id}-${activeCodeLang}`
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-gray-100 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40"
                >
                  {copiedId ===
                  `code-${selectedEndpoint.id}-${activeCodeLang}` ? (
                    <Check size={13} className="text-emerald-400" />
                  ) : (
                    <Copy size={13} />
                  )}
                  {copiedId ===
                  `code-${selectedEndpoint.id}-${activeCodeLang}`
                    ? "Copied"
                    : "Copy"}
                </button>
              </div>
            </div>

            {/* Code Output */}
            <pre className="p-4 sm:p-5 text-[12px] leading-6 font-mono text-gray-100 overflow-x-auto flex-1 min-h-[300px]">
              <code>{activeCode}</code>
            </pre>

            {/* Status Codes Strip */}
            <div className="px-4 sm:px-5 py-2.5 bg-[#111726] border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-400 font-mono">
              <span>HTTP Statuses</span>
              <span className="text-gray-300">{selectedEndpoint.statuses}</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
