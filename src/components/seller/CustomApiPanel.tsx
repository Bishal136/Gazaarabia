"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Plus,
  RefreshCw,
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
  title: string;
  path: string;
  summary: string;
  statuses: string;
  methodStyle: string;
}

const API_ENDPOINTS: readonly EndpointSpec[] = [
  {
    id: "upsert",
    method: "POST",
    title: "Create or Update Products",
    path: "/api/v1/seller/products",
    summary: "Upsert a single product or a batch of up to 50 items.",
    statuses: "201 Created · 200 Updated · 207 Partial · 400 · 401 · 429",
    methodStyle: "bg-[#f0f3f8] text-gray-900 border border-gray-300",
  },
  {
    id: "list",
    method: "GET",
    title: "List Synced Products",
    path: "/api/v1/seller/products",
    summary: "Fetch paginated products, SKUs, stock, and status.",
    statuses: "200 OK · 401 Unauthorized · 403 Forbidden · 429",
    methodStyle: "bg-[#eaf5ea] text-[#1e7e34] border border-[#c8e6c9]",
  },
  {
    id: "patch",
    method: "PATCH",
    title: "Update Price or Stock",
    path: "/api/v1/seller/products/{externalId}",
    summary: "Lightweight update without re-sending images or HTML.",
    statuses: "200 Updated · 400 Validation · 404 Not Found · 401 · 429",
    methodStyle: "bg-gray-100 text-gray-800 border border-gray-300",
  },
  {
    id: "archive",
    method: "DELETE",
    title: "Archive Product",
    path: "/api/v1/seller/products/{externalId}",
    summary: "Soft-archive a product and deactivate its variants.",
    statuses: "200 Archived · 404 Not Found · 401 Unauthorized · 429",
    methodStyle: "bg-rose-50 text-rose-700 border border-rose-200",
  },
] as const;

const CODE_TABS: ReadonlyArray<{ id: CodeLangTab; label: string }> = [
  { id: "curl", label: "cURL" },
  { id: "node", label: "Node.js" },
  { id: "php", label: "Laravel / PHP" },
  { id: "response", label: "Response" },
];

function formatDateTime(value: string | null): string {
  if (!value) return "Never";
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
    <div className="space-y-6">
      {/* Feedback Notifications */}
      {error && (
        <div
          role="alert"
          className="px-4 py-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 flex items-center gap-3 text-sm font-medium"
        >
          <AlertCircle size={17} className="text-rose-600 shrink-0" />
          <span className="flex-1 min-w-0">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="p-1 rounded hover:bg-rose-100 transition-colors"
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
          <CheckCircle2 size={17} className="shrink-0" />
          <span className="flex-1 min-w-0">{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="p-1 rounded hover:bg-emerald-100 transition-colors"
            aria-label="Dismiss message"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Card 1: API Keys */}
      <section className="bg-white rounded-2xl border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-gray-900">
              API Keys
            </h2>
            <p className="text-sm text-gray-500 mt-0.5">
              Authenticate one-way GBP product sync requests from your external
              website. Keys are SHA-256 hashed at rest.
            </p>
          </div>
          <span className="text-sm text-gray-500 tabular-nums shrink-0">
            {activeCount} of 10 active
            {typeof productCount === "number" && productCount > 0
              ? ` · ${productCount} synced`
              : ""}
          </span>
        </div>

        {/* One-Time Key Reveal (Calm Gazaarabia Green Surface) */}
        {newlyCreatedKey && (
          <div className="rounded-xl border border-[#c8e6c9] bg-[#eaf5ea]/60 p-4 space-y-3">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-2.5 min-w-0">
                <CheckCircle2
                  size={18}
                  className="text-[#009639] shrink-0 mt-0.5"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-900">
                    API Key Generated: {newlyCreatedKey.name}
                  </p>
                  <p className="text-sm text-gray-600 mt-0.5">
                    Copy this secret key now — for security, it will only be
                    shown once.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setNewlyCreatedKey(null)}
                className="text-xs font-medium text-gray-600 hover:text-gray-900 px-2 py-1 rounded transition-colors shrink-0"
              >
                Dismiss
              </button>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <code className="flex-1 min-w-0 bg-white border border-gray-200 rounded-lg px-3.5 py-2.5 text-sm font-mono text-gray-900 break-all select-all">
                {newlyCreatedKey.rawKey}
              </code>
              <button
                type="button"
                onClick={() => handleCopy(newlyCreatedKey.rawKey, "rawKey")}
                className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-sm font-semibold transition-colors shrink-0"
              >
                {copiedId === "rawKey" ? (
                  <Check size={15} className="text-[#009639]" />
                ) : (
                  <Copy size={15} />
                )}
                {copiedId === "rawKey" ? "Copied" : "Copy Key"}
              </button>
            </div>
          </div>
        )}

        {/* Create Key Form */}
        <form
          onSubmit={handleCreateKey}
          className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
        >
          <input
            type="text"
            maxLength={80}
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="Key label, e.g. UK Storefront Production"
            aria-label="API Key Name"
            className="no-focus-ring flex-1 h-11 bg-white border border-gray-300 rounded-lg px-4 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-900 focus:ring-2 focus:ring-gray-900/10 outline-none transition-colors"
          />
          <button
            type="submit"
            disabled={creating || activeCount >= 10}
            className="inline-flex items-center justify-center gap-2 h-11 px-5 rounded-lg bg-[var(--brand-primary)] hover:bg-[#c32230] disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-2"
          >
            {creating ? (
              <RefreshCw size={16} className="animate-spin" />
            ) : (
              <Plus size={16} />
            )}
            <span>{creating ? "Generating..." : "Generate API Key"}</span>
          </button>
        </form>

        {/* Keys Table */}
        {loading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-sm text-gray-500">
            <RefreshCw size={16} className="animate-spin text-gray-400" />
            Loading API keys...
          </div>
        ) : keys.length === 0 ? (
          <div className="py-8 text-center text-sm text-gray-500 border-t border-gray-100">
            No API keys yet. Generate your first key above to start syncing
            products.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#f0f3f8] text-xs font-semibold text-gray-500">
                  <th className="py-2.5 px-4 rounded-l-md">Name</th>
                  <th className="py-2.5 px-4">Key Prefix</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Created</th>
                  <th className="py-2.5 px-4">Last Used</th>
                  <th className="py-2.5 px-4 rounded-r-md text-right">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-sm">
                {keys.map((key) => {
                  const isConfirming = confirmRevokeId === key.id;
                  const isRevoking = revokingId === key.id;
                  return (
                    <tr
                      key={key.id}
                      className="hover:bg-gray-50/60 transition-colors"
                    >
                      <td className="py-3.5 px-4 font-medium text-gray-900">
                        {key.name}
                      </td>
                      <td className="py-3.5 px-4">
                        <code className="text-xs sm:text-sm font-mono text-gray-700">
                          {key.keyPrefix}••••••••
                        </code>
                      </td>
                      <td className="py-3.5 px-4">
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
                      <td className="py-3.5 px-4 text-gray-600 whitespace-nowrap">
                        {formatDateTime(key.createdAt)}
                      </td>
                      <td className="py-3.5 px-4 text-gray-500 whitespace-nowrap">
                        {formatDateTime(key.lastUsedAt)}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {key.isActive ? (
                          isConfirming ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={isRevoking}
                                onClick={() => handleRevokeKey(key.id)}
                                className="px-3 py-1 rounded-md bg-[var(--brand-primary)] hover:bg-[#c32230] text-white font-semibold text-xs disabled:opacity-50 transition-colors"
                              >
                                {isRevoking ? "Revoking..." : "Confirm"}
                              </button>
                              <button
                                type="button"
                                disabled={isRevoking}
                                onClick={() => setConfirmRevokeId(null)}
                                className="px-3 py-1 rounded-md border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 font-medium text-xs transition-colors"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeId(key.id)}
                              className="text-sm font-medium text-gray-600 hover:text-[var(--brand-primary)] transition-colors"
                            >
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

      {/* Card 2: Light-Mode Developer Quickstart & Endpoints */}
      <section className="bg-white rounded-2xl border border-gray-100 shadow-[0_1px_3px_rgba(0,0,0,0.04)] p-6 space-y-6">
        {/* Header & Base URL */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-base sm:text-lg font-semibold text-gray-900">
              Developer Quickstart &amp; Endpoints
            </h2>
            <p className="text-sm text-gray-500 mt-0.5">
              Select an endpoint to view its request snippet and expected
              response.
            </p>
          </div>

          <div className="flex items-center gap-2 min-w-0 lg:w-[500px] w-full shrink-0">
            <label htmlFor="custom-api-base-endpoint" className="sr-only">
              Base Products Endpoint
            </label>
            <input
              id="custom-api-base-endpoint"
              readOnly
              value={baseEndpointUrl}
              className="no-focus-ring flex-1 min-w-0 h-10 bg-[#f5f6fa] border border-gray-200 rounded-lg px-3 text-xs font-mono text-gray-800 outline-none"
            />
            <button
              type="button"
              onClick={() => handleCopy(baseEndpointUrl, "baseEndpoint")}
              className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-sm font-medium transition-colors shrink-0"
            >
              {copiedId === "baseEndpoint" ? (
                <Check size={14} className="text-[#009639]" />
              ) : (
                <Copy size={14} />
              )}
              {copiedId === "baseEndpoint" ? "Copied" : "Copy"}
            </button>
          </div>
        </div>

        {/* 2-Column Light Editorial Split */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left: Endpoint List + Key Notes */}
          <div className="xl:col-span-5 space-y-5">
            <div
              role="tablist"
              aria-label="API endpoints"
              className="border border-gray-200 rounded-xl divide-y divide-gray-100 overflow-hidden bg-white"
            >
              {API_ENDPOINTS.map((ep) => {
                const isSelected = ep.id === selectedEndpoint.id;
                const fullUrl = `${baseUrl}${ep.path}`;
                const copyKey = `ep-${ep.id}`;
                return (
                  <div
                    key={ep.id}
                    className={`flex items-center justify-between gap-2 pr-3 border-l-[3px] transition-colors ${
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
                      className="flex-1 min-w-0 text-left px-4 py-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gray-400"
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          className={`inline-flex items-center justify-center w-14 py-0.5 rounded text-xs font-semibold shrink-0 ${ep.methodStyle}`}
                        >
                          {ep.method}
                        </span>
                        <span className="text-sm font-semibold text-gray-900 truncate">
                          {ep.title}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-gray-500 mt-1 truncate">
                        {ep.path}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopy(fullUrl, copyKey)}
                      title={`Copy ${ep.method} URL`}
                      aria-label={`Copy ${ep.method} ${ep.path} URL`}
                      className="p-2 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-200/60 transition-colors shrink-0"
                    >
                      {copiedId === copyKey ? (
                        <Check size={14} className="text-[#009639]" />
                      ) : (
                        <Copy size={14} />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="rounded-xl bg-[#f5f6fa] border border-gray-200/70 p-4 space-y-2 text-sm text-gray-600">
              <p className="font-semibold text-gray-900">API Rules</p>
              <ul className="space-y-1.5 text-sm text-gray-600 list-disc list-inside">
                <li>
                  Send your key via{" "}
                  <span className="font-medium text-gray-900">X-API-Key</span>{" "}
                  or Bearer header
                </li>
                <li>GBP (£) pricing only · 120 requests / min limit</li>
                <li>Up to 50 products per batch · 120-char short description</li>
                <li>Remote images are mirrored to 1200×1600 WebP locally</li>
              </ul>
            </div>
          </div>

          {/* Right: Clean Light-Mode Code Card */}
          <div
            id="api-code-workbench"
            role="tabpanel"
            className="xl:col-span-7 rounded-xl border border-gray-200 bg-[#f8f9fb] overflow-hidden flex flex-col min-w-0"
          >
            <div className="px-4 py-3 bg-[#f0f3f8] border-b border-gray-200 flex flex-wrap items-center justify-between gap-2.5">
              <div
                role="tablist"
                aria-label="API code snippet languages"
                className="inline-flex items-center gap-1 flex-wrap"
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
                      className={`px-3 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 ${
                        isSelected
                          ? "bg-white text-gray-900 shadow-sm border border-gray-200"
                          : "text-gray-600 hover:text-gray-900"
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
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-xs font-semibold transition-colors"
              >
                {copiedId ===
                `code-${selectedEndpoint.id}-${activeCodeLang}` ? (
                  <Check size={13} className="text-[#009639]" />
                ) : (
                  <Copy size={13} />
                )}
                {copiedId === `code-${selectedEndpoint.id}-${activeCodeLang}`
                  ? "Copied"
                  : "Copy snippet"}
              </button>
            </div>

            <div className="px-5 py-2.5 bg-white border-b border-gray-200/80 flex items-center justify-between gap-2 text-xs text-gray-500">
              <span className="font-mono text-gray-800 truncate">
                {selectedEndpoint.method} {selectedEndpoint.path}
              </span>
              <span className="hidden sm:inline shrink-0">
                {selectedEndpoint.summary}
              </span>
            </div>

            <pre className="p-5 text-[13px] leading-6 font-mono text-gray-800 overflow-x-auto flex-1 min-h-[300px]">
              <code>{activeCode}</code>
            </pre>

            <div className="px-5 py-2.5 bg-white border-t border-gray-200 text-xs text-gray-500 flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-gray-700">Responses</span>
              <span>{selectedEndpoint.statuses}</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
