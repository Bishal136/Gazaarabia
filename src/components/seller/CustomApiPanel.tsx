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
}

interface NewlyCreatedKey {
  id: number;
  name: string;
  rawKey: string;
}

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

export default function CustomApiPanel({ token }: CustomApiPanelProps) {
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
    } catch (err: any) {
      setError(err?.message || "Failed to load API keys.");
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
    } catch (err: any) {
      setError(err?.message || "Failed to generate API key.");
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
    } catch (err: any) {
      setError(err?.message || "Failed to revoke API key.");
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
      `// Sync stock or GBP price changes from your Laravel/Node/ERP backend
await fetch(\`${baseUrl}/api/v1/seller/products/\${product.externalId}\`, {
  method: "PATCH",
  headers: {
    "Content-Type": "application/json",
    "X-API-Key": process.env.GAZAARABIA_API_KEY,
  },
  body: JSON.stringify({
    sellingPrice: 74.00,
    variants: [{ externalVariantId: "UK-105-54", stock: 7 }],
  }),
});`,
    [baseUrl]
  );

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Error / Status Alerts */}
      {error && (
        <div className="p-4 rounded-2xl border-2 border-red-100 bg-red-50 text-red-700 flex items-center gap-3 text-sm font-semibold">
          <AlertCircle size={18} className="shrink-0" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="p-1 rounded-lg hover:bg-red-100 transition-colors"
            aria-label="Dismiss error"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {statusMessage && (
        <div className="p-4 rounded-2xl border-2 border-emerald-100 bg-emerald-50 text-emerald-700 flex items-center gap-3 text-sm font-semibold">
          <CheckCircle2 size={18} className="shrink-0" />
          <span className="flex-1">{statusMessage}</span>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="p-1 rounded-lg hover:bg-emerald-100 transition-colors"
            aria-label="Dismiss message"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* One-Time Raw Key Reveal Banner */}
      {newlyCreatedKey && (
        <div className="rounded-3xl border-2 border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50/70 p-6 shadow-lg shadow-amber-100/50 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-xl bg-amber-500 text-white shrink-0">
                <AlertTriangle size={20} />
              </div>
              <div>
                <h4 className="font-bold text-gray-900 text-sm">
                  API Key Generated: {newlyCreatedKey.name}
                </h4>
                <p className="text-xs text-amber-800 font-semibold mt-0.5">
                  Save this secret key now — for security, it will never be shown again.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setNewlyCreatedKey(null)}
              className="px-3 py-1.5 rounded-xl text-xs font-bold text-amber-800 hover:bg-amber-200/50 transition-colors"
            >
              Dismiss
            </button>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <code className="flex-1 bg-white border-2 border-amber-200 rounded-xl px-4 py-3 text-xs sm:text-sm font-mono font-bold text-gray-900 break-all select-all">
              {newlyCreatedKey.rawKey}
            </code>
            <button
              type="button"
              onClick={() => handleCopy(newlyCreatedKey.rawKey, "rawKey")}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-all active:scale-95 shrink-0"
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
        className="rounded-3xl border border-indigo-100 bg-indigo-50/30 p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-600 text-white">
              <KeyRound size={18} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900">Generate Custom API Key</h3>
              <p className="text-xs text-gray-500">
                Inbound catalog access only (`products:read`, `products:write`)
              </p>
            </div>
          </div>
          <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-white border border-indigo-100 text-indigo-700 w-fit">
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
            className="no-focus-ring flex-1 bg-white border-2 border-indigo-100 rounded-2xl py-3.5 px-4 text-sm font-medium text-gray-900 placeholder:text-gray-400 focus:border-indigo-600 outline-none transition-colors"
          />
          <button
            type="submit"
            disabled={creating || activeCount >= 10}
            className="inline-flex items-center justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white font-bold text-sm px-6 py-3.5 rounded-2xl shadow-lg shadow-indigo-200 transition-all active:scale-95 shrink-0"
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
      <div className="rounded-3xl border border-gray-100 bg-white shadow-sm overflow-hidden">
        <div className="px-6 py-4 bg-gray-50/70 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck size={17} className="text-indigo-600" />
            <h3 className="text-sm font-bold text-gray-900">Your API Keys</h3>
          </div>
          <button
            type="button"
            onClick={fetchKeys}
            disabled={loading}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-500 hover:text-indigo-600 transition-colors"
          >
            <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
            Refresh
          </button>
        </div>

        {loading ? (
          <div className="p-8 flex items-center justify-center gap-3 text-sm font-medium text-gray-500">
            <RefreshCw size={18} className="animate-spin text-indigo-600" />
            Loading API keys...
          </div>
        ) : keys.length === 0 ? (
          <div className="p-8 text-center space-y-2">
            <KeyRound size={28} className="mx-auto text-gray-300" />
            <p className="text-sm font-bold text-gray-700">No API keys created yet</p>
            <p className="text-xs text-gray-400">
              Create your first key above to push products directly from your website or ERP.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-gray-100 text-[10px] font-black uppercase tracking-widest text-gray-400 bg-gray-50/40">
                  <th className="py-3.5 px-5">Name</th>
                  <th className="py-3.5 px-5">Key Prefix</th>
                  <th className="py-3.5 px-5">Status</th>
                  <th className="py-3.5 px-5">Created</th>
                  <th className="py-3.5 px-5">Last Used</th>
                  <th className="py-3.5 px-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 text-xs">
                {keys.map((key) => {
                  const isConfirming = confirmRevokeId === key.id;
                  const isRevoking = revokingId === key.id;
                  return (
                    <tr key={key.id} className="hover:bg-gray-50/50 transition-colors">
                      <td className="py-3.5 px-5">
                        <p className="font-bold text-gray-900">{key.name}</p>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {(key.scopes || []).map((scope) => (
                            <span
                              key={scope}
                              className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px]"
                            >
                              {scope}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="py-3.5 px-5">
                        <code className="px-2.5 py-1 rounded-lg bg-gray-100 text-gray-800 font-mono font-semibold">
                          {key.keyPrefix}••••••••
                        </code>
                      </td>
                      <td className="py-3.5 px-5">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                            key.isActive
                              ? "bg-emerald-50 text-emerald-700 border-emerald-200"
                              : "bg-gray-100 text-gray-500 border-gray-200"
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              key.isActive ? "bg-emerald-500" : "bg-gray-400"
                            }`}
                          />
                          {key.isActive ? "Active" : "Revoked"}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-gray-500 whitespace-nowrap">
                        {formatDateTime(key.createdAt)}
                      </td>
                      <td className="py-3.5 px-5 text-gray-500 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <Clock size={12} className="text-gray-400" />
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
                                className="px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[11px] disabled:opacity-50 transition-colors"
                              >
                                {isRevoking ? "Revoking..." : "Confirm"}
                              </button>
                              <button
                                type="button"
                                disabled={isRevoking}
                                onClick={() => setConfirmRevokeId(null)}
                                className="px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-[11px] transition-colors"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmRevokeId(key.id)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 font-bold transition-colors"
                            >
                              <Trash2 size={13} />
                              Revoke
                            </button>
                          )
                        ) : (
                          <span className="text-gray-300 font-semibold">—</span>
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
      <div className="rounded-3xl border border-gray-200 bg-gray-50/70 p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-gray-900 text-white">
              <Terminal size={18} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-gray-900">
                Developer Quickstart &amp; Endpoints
              </h3>
              <p className="text-xs text-gray-500">
                Strict one-way inbound sync in GBP (£). Orders stay managed inside Gazaarabia.
              </p>
            </div>
          </div>
        </div>

        {/* Base Endpoint */}
        <div className="space-y-1.5">
          <label className="text-[10px] font-black uppercase tracking-widest text-gray-400">
            Base Products Endpoint
          </label>
          <div className="flex items-center gap-2">
            <input
              readOnly
              value={baseEndpointUrl}
              aria-label="Base Products Endpoint URL"
              className="no-focus-ring flex-1 bg-white border border-gray-200 rounded-xl px-3.5 py-2.5 text-xs font-mono text-gray-800 outline-none"
            />
            <button
              type="button"
              onClick={() => handleCopy(baseEndpointUrl, "baseEndpoint")}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-bold transition-all active:scale-95 shrink-0"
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
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-white border border-gray-200/80 rounded-2xl px-4 py-3"
              >
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[10px] font-black tracking-wider shrink-0 ${ep.badgeClass}`}
                  >
                    {ep.method}
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs font-mono font-bold text-gray-900 truncate">
                      {ep.path}
                    </p>
                    <p className="text-[11px] text-gray-500">{ep.description}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(fullUrl, keyId)}
                  className="inline-flex items-center gap-1 self-end sm:self-center px-3 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 text-[11px] font-bold transition-colors shrink-0"
                >
                  {copiedId === keyId ? <Check size={12} /> : <Copy size={12} />}
                  {copiedId === keyId ? "Copied" : "Copy"}
                </button>
              </div>
            );
          })}
        </div>

        {/* Security Note */}
        <div className="flex items-start gap-2.5 rounded-2xl bg-indigo-50/70 border border-indigo-100 px-4 py-3 text-xs text-indigo-900">
          <ShieldAlert size={16} className="text-indigo-600 shrink-0 mt-0.5" />
          <p>
            Authenticate requests using{" "}
            <code className="font-mono font-bold bg-white/80 px-1.5 py-0.5 rounded">
              X-API-Key: ga_live_...
            </code>{" "}
            (or <code className="font-mono font-bold">Authorization: Bearer ...</code>). Only{" "}
            <span className="font-bold">GBP</span> currency is accepted, and remote product images are automatically mirrored into WebP.
          </p>
        </div>

        {/* cURL Example */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
              <Terminal size={14} className="text-indigo-600" />
              Example 1: Push Product via cURL (GBP, Variants &amp; Images)
            </span>
            <button
              type="button"
              onClick={() => handleCopy(curlSnippet, "curl")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-200 hover:border-indigo-300 text-xs font-bold text-gray-700 transition-colors"
            >
              {copiedId === "curl" ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
              {copiedId === "curl" ? "Copied!" : "Copy cURL"}
            </button>
          </div>
          <pre className="bg-gray-950 text-gray-100 rounded-2xl p-4 text-[11px] leading-relaxed font-mono overflow-x-auto">
            <code>{curlSnippet}</code>
          </pre>
        </div>

        {/* Node.js / JS PATCH Example */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-gray-800 flex items-center gap-1.5">
              <Code2 size={14} className="text-indigo-600" />
              Example 2: Sync Price / Stock Changes in Node.js (PATCH)
            </span>
            <button
              type="button"
              onClick={() => handleCopy(nodePatchSnippet, "node")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-200 hover:border-indigo-300 text-xs font-bold text-gray-700 transition-colors"
            >
              {copiedId === "node" ? <Check size={13} className="text-emerald-600" /> : <Copy size={13} />}
              {copiedId === "node" ? "Copied!" : "Copy JS"}
            </button>
          </div>
          <pre className="bg-gray-950 text-gray-100 rounded-2xl p-4 text-[11px] leading-relaxed font-mono overflow-x-auto">
            <code>{nodePatchSnippet}</code>
          </pre>
        </div>
      </div>
    </div>
  );
}
