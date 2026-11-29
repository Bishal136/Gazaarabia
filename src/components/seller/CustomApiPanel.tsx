"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Code2,
  Copy,
  FileCode2,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { apiKeyService, SellerApiKeyRecord } from "@/lib/services/seller/apiKeyService";

interface CustomApiPanelProps {
  token: string;
  onKeysChanged?: () => void;
}

interface NewlyCreatedKey {
  id: number;
  name: string;
  rawKey: string;
}

type SnippetTabId = "curl" | "node" | "php";

const API_ENDPOINTS = [
  {
    method: "POST",
    path: "/api/v1/seller/products",
    description: "Upsert single product or batch (up to 50 items)",
    badgeClass: "bg-indigo-100 text-indigo-700 border-indigo-200",
  },
  {
    method: "GET",
    path: "/api/v1/seller/products",
    description: "List seller products, SKUs & active status",
    badgeClass: "bg-emerald-100 text-emerald-700 border-emerald-200",
  },
  {
    method: "PATCH",
    path: "/api/v1/seller/products/{externalId}",
    description: "Fast partial update for price, stock, or active flag",
    badgeClass: "bg-amber-100 text-amber-700 border-amber-200",
  },
  {
    method: "DELETE",
    path: "/api/v1/seller/products/{externalId}",
    description: "Soft-archive product & deactivate its variants",
    badgeClass: "bg-rose-100 text-rose-700 border-rose-200",
  },
] as const;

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

export default function CustomApiPanel({ token, onKeysChanged }: CustomApiPanelProps) {
  const [keys, setKeys] = useState<SellerApiKeyRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<number | null>(null);
  const [confirmRevokeId, setConfirmRevokeId] = useState<number | null>(null);
  const [keyName, setKeyName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [newlyCreatedKey, setNewlyCreatedKey] = useState<NewlyCreatedKey | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeSnippetTab, setActiveSnippetTab] = useState<SnippetTabId>("curl");
  const [baseUrl, setBaseUrl] = useState<string>("https://gazaarabia.com");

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

    const trimmedName = keyName.trim() || "My Website Sync";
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
        prev.map((item) => (item.id === id ? { ...item, isActive: false } : item))
      );
      setConfirmRevokeId(null);
      if (newlyCreatedKey?.id === id) {
        setNewlyCreatedKey(null);
      }
      setStatusMessage("API key revoked immediately.");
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

  const sampleApiKey = newlyCreatedKey?.rawKey || "ga_live_your_api_key_here";
  const baseEndpointUrl = `${baseUrl}/api/v1/seller/products`;

  const curlSnippet = useMemo(
    () =>
      `curl -X POST "${baseUrl}/api/v1/seller/products" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${sampleApiKey}" \\
  -d '{
    "externalProductId": "UK-ABAYA-105",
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
  }'`,
    [baseUrl, sampleApiKey]
  );

  const nodePatchSnippet = useMemo(
    () =>
      `// Sync stock or GBP price changes from your Node.js / ERP backend
await fetch(\`${baseUrl}/api/v1/seller/products/\${encodeURIComponent(product.externalId)}\`, {
  method: "PATCH",
  headers: {
    "Content-Type": "application/json",
    "X-API-Key": process.env.GAZAARABIA_API_KEY ?? "${sampleApiKey}",
  },
  body: JSON.stringify({
    currency: "GBP",
    sellingPrice: 74.00,
    discountPrice: 64.00,
    variants: [{ externalVariantId: "UK-105-54", stock: 7 }],
  }),
});`,
    [baseUrl, sampleApiKey]
  );

  const phpLaravelSnippet = useMemo(
    () =>
      `<?php
// Push or upsert a GBP product with variants from your Laravel / PHP backend
use Illuminate\\Support\\Facades\\Http;

$response = Http::withHeaders([
    'X-API-Key' => env('GAZAARABIA_API_KEY', '${sampleApiKey}'),
    'Accept' => 'application/json',
])->post('${baseUrl}/api/v1/seller/products', [
    'externalProductId' => 'UK-ABAYA-105',
    'title' => 'Emerald Silk Pleated Abaya',
    'categorySlug' => 'abayas',
    'shortDescription' => 'Lightweight flowing UK silk pleated open abaya.',
    'currency' => 'GBP',
    'sellingPrice' => 74.00,
    'discountPrice' => 64.00,
    'active' => true,
    'images' => ['https://myukshop.co.uk/uploads/emerald-abaya.jpg'],
    'variants' => [
        [
            'externalVariantId' => 'UK-105-54',
            'sku' => 'EM-54',
            'size' => '54',
            'color' => 'Emerald',
            'price' => 64.00,
            'stock' => 10,
        ],
    ],
]);

if ($response->failed()) {
    throw new \\RuntimeException('Gazaarabia sync failed: ' . $response->body());
}`,
    [baseUrl, sampleApiKey]
  );

  const snippetTabs = useMemo(
    () => [
      {
        id: "curl" as const,
        label: "cURL",
        copyLabel: "Copy cURL",
        subtitle: "POST /api/v1/seller/products — Push / Upsert Product (GBP, Variants & Images)",
        icon: Terminal,
        code: curlSnippet,
      },
      {
        id: "node" as const,
        label: "Node.js PATCH",
        copyLabel: "Copy Node.js",
        subtitle: "PATCH /api/v1/seller/products/{externalId} — Fast GBP Price & Stock Update",
        icon: Code2,
        code: nodePatchSnippet,
      },
      {
        id: "php" as const,
        label: "Laravel / PHP",
        copyLabel: "Copy PHP",
        subtitle: "POST /api/v1/seller/products — Laravel HTTP Client Inbound Sync (GBP)",
        icon: FileCode2,
        code: phpLaravelSnippet,
      },
    ],
    [curlSnippet, nodePatchSnippet, phpLaravelSnippet]
  );

  const activeSnippet =
    snippetTabs.find((tab) => tab.id === activeSnippetTab) ?? snippetTabs[0];

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Error / Status Alerts */}
      {error && (
        <div
          role="alert"
          className="p-4 rounded-2xl border border-rose-200 bg-rose-50 text-rose-700 flex items-center gap-3 text-sm font-semibold"
        >
          <div className="p-1.5 rounded-lg bg-rose-100 text-rose-600 shrink-0">
            <AlertCircle size={17} />
          </div>
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="p-1.5 rounded-lg hover:bg-rose-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
            aria-label="Dismiss error"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          className="p-4 rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-700 flex items-center gap-3 text-sm font-semibold"
        >
          <div className="p-1.5 rounded-lg bg-emerald-100 text-emerald-600 shrink-0">
            <CheckCircle2 size={17} />
          </div>
          <span className="flex-1">{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="p-1.5 rounded-lg hover:bg-emerald-100 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            aria-label="Dismiss message"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* One-Time Raw Key Reveal Banner */}
      {newlyCreatedKey && (
        <div className="rounded-3xl border-2 border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50/70 p-6 shadow-md shadow-amber-100/50 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-amber-500 text-white shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h4 className="font-bold text-slate-900 text-sm">
                  API Key Generated: {newlyCreatedKey.name}
                </h4>
                <p className="text-xs text-amber-900 font-semibold mt-0.5">
                  Save this secret key now — for security, it will never be shown again.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setNewlyCreatedKey(null)}
              className="px-3 py-1.5 rounded-xl text-xs font-bold text-amber-900 hover:bg-amber-200/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600"
            >
              Dismiss
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <code className="flex-1 bg-white border-2 border-amber-200 rounded-xl px-4 py-3 text-xs sm:text-sm font-mono font-bold text-slate-900 break-all select-all">
              {newlyCreatedKey.rawKey}
            </code>
            <button
              type="button"
              onClick={() => handleCopy(newlyCreatedKey.rawKey, "rawKey")}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-all active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-2"
            >
              {copiedId === "rawKey" ? <Check size={15} /> : <Copy size={15} />}
              {copiedId === "rawKey" ? "Copied!" : "Copy Key"}
            </button>
          </div>
        </div>
      )}

      {/* Key Generation Form */}
      <form
        onSubmit={handleCreateKey}
        className="rounded-3xl border border-indigo-100 bg-indigo-50/40 p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-600 text-white shrink-0">
              <KeyRound size={18} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Generate Custom API Key
              </h3>
              <p className="text-xs text-slate-600">
                Inbound catalog access only (
                <code className="font-mono text-[11px] bg-white/80 px-1.5 py-0.5 rounded border border-indigo-100">
                  products:read
                </code>
                ,{" "}
                <code className="font-mono text-[11px] bg-white/80 px-1.5 py-0.5 rounded border border-indigo-100">
                  products:write
                </code>
                )
              </p>
            </div>
          </div>
          <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-white border border-indigo-200 text-indigo-700 w-fit tabular-nums">
            {activeCount} / 10 Active Keys
          </span>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            maxLength={80}
            value={keyName}
            onChange={(e) => setKeyName(e.target.value)}
            placeholder="My Website Sync (e.g. Laravel Store)"
            aria-label="API Key Name"
            className="no-focus-ring flex-1 bg-white border-2 border-indigo-100 rounded-2xl py-3.5 px-4 text-sm font-medium text-slate-900 placeholder:text-slate-400 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20 outline-none transition-all"
          />
          <button
            type="submit"
            disabled={creating || activeCount >= 10}
            className="inline-flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-bold text-sm px-6 py-3.5 rounded-2xl shadow-md shadow-indigo-200 transition-all active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
          >
            {creating ? (
              <RefreshCw size={17} className="animate-spin" />
            ) : (
              <Plus size={17} />
            )}
            <span>{creating ? "Generating..." : "Generate API Key"}</span>
          </button>
        </div>
      </form>

      {/* API Keys Table / List */}
      <div className="rounded-3xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
        <div className="px-6 py-4 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck size={17} className="text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900">Your API Keys</h3>
          </div>
          <button
            type="button"
            onClick={fetchKeys}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:text-indigo-600 hover:bg-indigo-50/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="p-8 flex items-center justify-center gap-3 text-sm font-medium text-slate-500">
            <RefreshCw size={18} className="animate-spin text-indigo-600" />
            Loading API keys...
          </div>
        ) : keys.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <KeyRound size={28} className="mx-auto text-slate-300" />
            <p className="text-sm font-bold text-slate-700">No API keys created yet</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Create your first key above to push products directly from your Laravel, Node.js,
              or custom ERP backend.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-[10px] font-black uppercase tracking-widest text-slate-500 bg-slate-50/50">
                  <th className="py-3.5 px-5">Name</th>
                  <th className="py-3.5 px-5">Key Prefix</th>
                  <th className="py-3.5 px-5">Status</th>
                  <th className="py-3.5 px-5">Created</th>
                  <th className="py-3.5 px-5">Last Used</th>
                  <th className="py-3.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {keys.map((key) => {
                  const isConfirming = confirmRevokeId === key.id;
                  const isRevoking = revokingId === key.id;
                  return (
                    <tr key={key.id} className="hover:bg-slate-50/60 transition-colors">
                      <td className="py-3.5 px-5">
                        <p className="font-bold text-slate-900">{key.name}</p>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {(key.scopes || []).map((scope) => (
                            <span
                              key={scope}
                              className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px]"
                            >
                              {scope}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3.5 px-5">
                        <code className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-mono font-semibold">
                          {key.keyPrefix}••••••••
                        </code>
                      </td>
                      <td className="py-3.5 px-5">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                            key.isActive
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-slate-100 text-slate-600 border-slate-200"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              key.isActive ? "bg-emerald-500" : "bg-slate-400"
                            }`}
                          />
                          {key.isActive ? "Active" : "Revoked"}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-slate-600 whitespace-nowrap">
                        {formatDateTime(key.createdAt)}
                      </td>
                      <td className="py-3.5 px-5 text-slate-600 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Clock size={12} className="text-slate-400" />
                          {formatDateTime(key.lastUsedAt)}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        {key.isActive ? (
                          isConfirming ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isRevoking}
                                onClick={() => handleRevokeKey(key.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                              >
                                {isRevoking ? "Revoking..." : "Confirm"}
                              </button>
                              <button
                                type="button"
                                disabled={isRevoking}
                                onClick={() => setConfirmRevokeId(null)}
                                className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeId(key.id)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
                            >
                              <Trash2 size={13} />
                              Revoke
                            </button>
                          )
                        ) : (
                          <span className="text-slate-300 font-semibold">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Developer Quickstart & Endpoints Guide */}
      <div className="rounded-3xl border border-slate-200 bg-slate-50/70 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-slate-900 text-white shrink-0">
              <Terminal size={18} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Developer Quickstart &amp; Endpoints
              </h3>
              <p className="text-xs text-slate-600">
                Strict one-way inbound sync in GBP (£). Orders stay managed inside Gazaarabia.
              </p>
            </div>
          </div>
        </div>

        {/* Base Endpoint */}
        <div className="space-y-1.5">
          <label
            htmlFor="custom-api-base-endpoint"
            className="text-[10px] font-black uppercase tracking-widest text-slate-500"
          >
            Base Products Endpoint
          </label>
          <div className="flex items-center gap-2">
            <input
              id="custom-api-base-endpoint"
              readOnly
              value={baseEndpointUrl}
              className="no-focus-ring flex-1 bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-mono text-slate-800 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 outline-none"
            />
            <button
              type="button"
              onClick={() => handleCopy(baseEndpointUrl, "baseEndpoint")}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-all active:scale-95 shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-2"
            >
              {copiedId === "baseEndpoint" ? <Check size={14} /> : <Copy size={14} />}
              {copiedId === "baseEndpoint" ? "Copied!" : "Copy URL"}
            </button>
          </div>
        </div>

        {/* Endpoints Grid */}
        <div className="grid grid-cols-1 gap-2">
          {API_ENDPOINTS.map((ep) => {
            const fullUrl = `${baseUrl}${ep.path}`;
            const keyId = `ep-${ep.method}-${ep.path}`;
            return (
              <div
                key={keyId}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-slate-200/80 rounded-2xl px-4 py-3"
              >
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[10px] font-black tracking-wider shrink-0 ${ep.badgeClass}`}
                  >
                    {ep.method}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-mono font-bold text-slate-900 truncate">
                      {ep.path}
                    </p>
                    <p className="text-[11px] text-slate-600">{ep.description}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(fullUrl, keyId)}
                  className="inline-flex items-center gap-1 self-end sm:self-center px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  {copiedId === keyId ? <Check size={12} /> : <Copy size={12} />}
                  {copiedId === keyId ? "Copied" : "Copy"}
                </button>
              </div>
            );
          })}
        </div>

        {/* Security Note */}
        <div className="flex items-start gap-2.5 rounded-2xl bg-indigo-50/80 border border-indigo-200/80 px-4 py-3 text-xs text-indigo-950">
          <ShieldAlert size={16} className="text-indigo-600 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            Authenticate requests using{" "}
            <code className="font-mono font-bold bg-white px-1.5 py-0.5 rounded border border-indigo-100">
              X-API-Key: ga_live_...
            </code>{" "}
            (or{" "}
            <code className="font-mono font-bold bg-white px-1.5 py-0.5 rounded border border-indigo-100">
              Authorization: Bearer ...
            </code>
            ). Only <span className="font-bold">GBP</span> currency is accepted, and remote product
            images are automatically mirrored into WebP.
          </p>
        </div>

        {/* Copyable Code Snippet Tabs (cURL / Node.js PATCH / Laravel / PHP) */}
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="API code snippet languages"
              className="inline-flex flex-wrap items-center gap-1.5 p-1 rounded-2xl bg-white border border-slate-200 shadow-2xs w-fit"
            >
              {snippetTabs.map((tab) => {
                const Icon = tab.icon;
                const isSelected = activeSnippet.id === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    id={`snippet-tab-${tab.id}`}
                    aria-selected={isSelected}
                    aria-controls={`snippet-panel-${tab.id}`}
                    onClick={() => setActiveSnippetTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                      isSelected
                        ? "bg-indigo-600 text-white shadow-sm"
                        : "text-slate-600 hover:text-slate-900 hover:bg-slate-100"
                    }`}
                  >
                    <Icon size={14} />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => handleCopy(activeSnippet.code, activeSnippet.id)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/40 text-xs font-bold text-slate-800 transition-colors w-fit focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              {copiedId === activeSnippet.id ? (
                <Check size={14} className="text-emerald-600" />
              ) : (
                <Copy size={14} />
              )}
              {copiedId === activeSnippet.id ? "Copied!" : activeSnippet.copyLabel}
            </button>
          </div>

          <div
            role="tabpanel"
            id={`snippet-panel-${activeSnippet.id}`}
            aria-labelledby={`snippet-tab-${activeSnippet.id}`}
            className="rounded-2xl overflow-hidden border border-slate-800 bg-slate-950 shadow-sm"
          >
            <div className="px-4 py-2.5 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-300 font-mono truncate">
                {activeSnippet.subtitle}
              </span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-300 shrink-0">
                {activeSnippet.label}
              </span>
            </div>
            <pre className="p-4 sm:p-5 text-xs leading-relaxed font-mono text-slate-100 overflow-x-auto">
              <code>{activeSnippet.code}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
