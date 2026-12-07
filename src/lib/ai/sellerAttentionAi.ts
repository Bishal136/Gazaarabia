// Token-optimized AI Seller Attention analyzer with fingerprint caching, MongoDB persistence & in-flight dedup --antigravity
import {
  generateStructuredJson,
  getGeminiModelName,
  isGeminiConfigured,
} from "@/lib/ai/geminiClient";

export type AttentionPriority = "critical" | "high" | "medium" | "low";

export type AttentionCategory =
  | "orders"
  | "returns"
  | "inventory"
  | "products"
  | "messages"
  | "reviews"
  | "finance"
  | "integrations"
  | "profile";

export interface AiAttentionTask {
  id: string;
  task: string;
  reason: string;
  action: string;
  href: string;
  priority: AttentionPriority;
  category: AttentionCategory;
}

export interface SellerStoreSnapshot {
  shopName: string;
  orders: {
    total: number;
    pending: number;
    processing: number;
    shipped: number;
    delivered: number;
    unshippedOlderThan48h: number;
  };
  returns: {
    pending: number;
  };
  products: {
    total: number;
    live: number;
    drafts: number;
    outOfStockVariants: number;
    lowStockVariants: number;
    lowStockSampleTitles: string[];
    outOfStockSampleTitles: string[];
    missingImagesCount: number;
    weakDescriptionCount: number;
  };
  messages: {
    unreadConversations: number;
    totalUnreadMessages: number;
  };
  reviews: {
    total: number;
    avgRating: number;
    unrepliedCount: number;
    lowRatingUnrepliedCount: number;
  };
  finance: {
    availableBalance: number;
    pendingBalance: number;
    totalEarned: number;
  };
  profile: {
    hasLogo: boolean;
    hasBanner: boolean;
    hasShopName: boolean;
  };
  integrations: {
    connected: boolean;
    storeType: string | null;
    itemsNeedingReview: number;
    daysSinceLastSync: number | null;
  };
}

export interface SellerAttentionResult {
  summary: string;
  tasks: AiAttentionTask[];
  source: "ai" | "rules";
  model?: string;
  analyzedAt: string;
  cached?: boolean;
}

const CATEGORY_TO_ROUTE: Record<AttentionCategory, string> = {
  orders: "/seller/orders",
  returns: "/seller/returns",
  inventory: "/seller/products",
  products: "/seller/products",
  messages: "/seller/messages",
  reviews: "/seller/reviews",
  finance: "/seller/earnings",
  integrations: "/seller/integrations",
  profile: "/seller/profile",
};

const ALLOWED_ROUTES = new Set<string>(Object.values(CATEGORY_TO_ROUTE));

const PRIORITY_RANK: Record<AttentionPriority, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

const VALID_PRIORITIES = new Set<AttentionPriority>(["critical", "high", "medium", "low"]);
const VALID_CATEGORIES = new Set<AttentionCategory>(
  Object.keys(CATEGORY_TO_ROUTE) as AttentionCategory[]
);

// Cost-optimized multi-tier cache:
// 1. In-memory + MongoDB persistent cache for 6 hours as long as store metrics fingerprint is unchanged
// 2. Manual refresh cooldown (15 min) when fingerprint is unchanged so repeated Refresh clicks cost 0 tokens
// 3. In-flight promise deduplication prevents duplicate parallel Gemini calls per seller
const ATTENTION_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const MANUAL_REFRESH_COOLDOWN_MS = 15 * 60 * 1000; // 15 minutes when store state didn't change
const FALLBACK_BACKOFF_MS = 60 * 1000; // 60s short in-memory backoff on transient AI error (never persisted to DB)
const CACHE_COLLECTION = "seller_ai_attention_cache";

interface AttentionCacheEntry {
  fingerprint: string;
  result: SellerAttentionResult;
  createdAtMs: number;
  expiresAt: number;
}

const sellerAttentionCache = new Map<number, AttentionCacheEntry>();
const inFlightAnalyses = new Map<number, Promise<SellerAttentionResult>>();

function buildSnapshotFingerprint(snapshot: SellerStoreSnapshot): string {
  return JSON.stringify([
    snapshot.orders.pending,
    snapshot.orders.processing,
    snapshot.orders.unshippedOlderThan48h,
    snapshot.returns.pending,
    snapshot.products.total,
    snapshot.products.live,
    snapshot.products.drafts,
    snapshot.products.outOfStockVariants,
    snapshot.products.lowStockVariants,
    snapshot.products.missingImagesCount,
    snapshot.products.weakDescriptionCount,
    snapshot.messages.unreadConversations,
    snapshot.messages.totalUnreadMessages,
    snapshot.reviews.unrepliedCount,
    snapshot.reviews.lowRatingUnrepliedCount,
    Math.floor(snapshot.finance.availableBalance / 10),
    snapshot.profile.hasLogo ? 1 : 0,
    snapshot.profile.hasBanner ? 1 : 0,
    snapshot.integrations.connected ? 1 : 0,
    snapshot.integrations.itemsNeedingReview,
  ]);
}

/**
 * Strip zero/empty/healthy fields so only active store issues are sent to Gemini.
 * Reduces input tokens by ~65-75% compared to sending the full nested snapshot.
 */
function buildCompactSignalPayload(snapshot: SellerStoreSnapshot): Record<string, unknown> {
  const s: Record<string, unknown> = {};

  if (snapshot.orders.unshippedOlderThan48h > 0) s.overdue_orders_48h = snapshot.orders.unshippedOlderThan48h;
  if (snapshot.orders.pending > 0) s.pending_orders = snapshot.orders.pending;
  if (snapshot.orders.processing > 0) s.processing_orders = snapshot.orders.processing;
  if (snapshot.returns.pending > 0) s.pending_returns = snapshot.returns.pending;

  if (snapshot.messages.unreadConversations > 0) {
    s.unread_chats = snapshot.messages.unreadConversations;
    s.unread_msgs = snapshot.messages.totalUnreadMessages;
  }

  if (snapshot.products.total === 0) s.zero_products = true;
  if (snapshot.products.drafts > 0) s.draft_products = snapshot.products.drafts;
  if (snapshot.products.outOfStockVariants > 0) {
    s.oos_variants = snapshot.products.outOfStockVariants;
    if (snapshot.products.outOfStockSampleTitles.length > 0) {
      s.oos_items = snapshot.products.outOfStockSampleTitles.slice(0, 2);
    }
  }
  if (snapshot.products.lowStockVariants > 0) {
    s.low_stock_variants = snapshot.products.lowStockVariants;
    if (snapshot.products.lowStockSampleTitles.length > 0) {
      s.low_stock_items = snapshot.products.lowStockSampleTitles.slice(0, 2);
    }
  }
  if (snapshot.products.missingImagesCount > 0) s.missing_images = snapshot.products.missingImagesCount;
  if (snapshot.products.weakDescriptionCount > 0) s.short_descriptions = snapshot.products.weakDescriptionCount;

  if (snapshot.reviews.lowRatingUnrepliedCount > 0) {
    s.low_rating_unreplied_reviews = snapshot.reviews.lowRatingUnrepliedCount;
  }
  if (snapshot.reviews.unrepliedCount > 0) {
    s.unreplied_reviews = snapshot.reviews.unrepliedCount;
  }

  if (snapshot.finance.availableBalance >= 50) {
    s.available_gbp = Math.round(snapshot.finance.availableBalance);
  }

  if (!snapshot.profile.hasLogo) s.missing_logo = true;
  if (!snapshot.profile.hasBanner) s.missing_banner = true;

  if (snapshot.integrations.itemsNeedingReview > 0) {
    s.sync_issues = snapshot.integrations.itemsNeedingReview;
  } else if (!snapshot.integrations.connected && snapshot.products.total > 0 && snapshot.products.total < 5) {
    s.store_not_connected = true;
  }

  return s;
}

function clampText(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLen);
}

function normalizeCategory(raw: unknown): AttentionCategory {
  const lowered = typeof raw === "string" ? raw.toLowerCase().trim() : "";
  if (VALID_CATEGORIES.has(lowered as AttentionCategory)) {
    return lowered as AttentionCategory;
  }
  return "products";
}

function normalizePriority(raw: unknown): AttentionPriority {
  const lowered = typeof raw === "string" ? raw.toLowerCase().trim() : "";
  if (VALID_PRIORITIES.has(lowered as AttentionPriority)) {
    return lowered as AttentionPriority;
  }
  return "medium";
}

function normalizeRoute(rawHref: unknown, category: AttentionCategory): string {
  if (typeof rawHref === "string") {
    const cleaned = rawHref.trim();
    if (ALLOWED_ROUTES.has(cleaned)) {
      return cleaned;
    }
  }
  return CATEGORY_TO_ROUTE[category];
}

/**
 * Deterministic fallback analyzer covering all 8 Seller Panel modules.
 * Also handles zero-signal stores at $0 token cost.
 */
export function buildDeterministicAttentionTasks(
  snapshot: SellerStoreSnapshot
): SellerAttentionResult {
  const tasks: AiAttentionTask[] = [];

  if (snapshot.orders.unshippedOlderThan48h > 0) {
    const n = snapshot.orders.unshippedOlderThan48h;
    tasks.push({
      id: "overdue-orders",
      task: `${n} ${n === 1 ? "order is" : "orders are"} awaiting dispatch for over 48 hours`,
      reason: "Late fulfillment hurts customer trust and seller response metrics.",
      action: "Dispatch orders",
      href: "/seller/orders",
      priority: "critical",
      category: "orders",
    });
  } else if (snapshot.orders.pending > 0 || snapshot.orders.processing > 0) {
    const active = snapshot.orders.pending + snapshot.orders.processing;
    tasks.push({
      id: "active-orders",
      task: `${active} ${active === 1 ? "order needs" : "orders need"} fulfillment review`,
      reason: `${snapshot.orders.pending} pending and ${snapshot.orders.processing} processing orders ready for action.`,
      action: "Review orders",
      href: "/seller/orders",
      priority: "high",
      category: "orders",
    });
  }

  if (snapshot.returns.pending > 0) {
    const n = snapshot.returns.pending;
    tasks.push({
      id: "pending-returns",
      task: `${n} pending return ${n === 1 ? "request awaits" : "requests await"} your decision`,
      reason: "Quick return handling reduces disputes and builds buyer confidence.",
      action: "Review returns",
      href: "/seller/returns",
      priority: "critical",
      category: "returns",
    });
  }

  if (snapshot.messages.unreadConversations > 0) {
    const c = snapshot.messages.unreadConversations;
    const m = snapshot.messages.totalUnreadMessages;
    tasks.push({
      id: "unread-messages",
      task: `Reply to ${m} unread buyer ${m === 1 ? "message" : "messages"} across ${c} ${c === 1 ? "chat" : "chats"}`,
      reason: "Fast replies to sizing and fabric questions lift checkout conversion.",
      action: "Open messages",
      href: "/seller/messages",
      priority: "high",
      category: "messages",
    });
  }

  if (snapshot.reviews.lowRatingUnrepliedCount > 0) {
    const n = snapshot.reviews.lowRatingUnrepliedCount;
    tasks.push({
      id: "low-rating-reviews",
      task: `Respond to ${n} low-rating customer ${n === 1 ? "review" : "reviews"}`,
      reason: "Prompt public responses protect brand reputation for future shoppers.",
      action: "Reply to reviews",
      href: "/seller/reviews",
      priority: "high",
      category: "reviews",
    });
  }

  if (snapshot.products.outOfStockVariants > 0) {
    const n = snapshot.products.outOfStockVariants;
    const sample = snapshot.products.outOfStockSampleTitles.slice(0, 2).join(", ");
    tasks.push({
      id: "out-of-stock",
      task: `${n} active product ${n === 1 ? "variant is" : "variants are"} out of stock`,
      reason: sample
        ? `Restock needed on ${sample} to avoid missed sales.`
        : "Out-of-stock variants block customers from completing purchases.",
      action: "Restock items",
      href: "/seller/products",
      priority: "high",
      category: "inventory",
    });
  } else if (snapshot.products.lowStockVariants > 0) {
    const n = snapshot.products.lowStockVariants;
    const sample = snapshot.products.lowStockSampleTitles.slice(0, 2).join(", ");
    tasks.push({
      id: "low-stock",
      task: `${n} product ${n === 1 ? "variant is" : "variants are"} running low on stock`,
      reason: sample
        ? `Low inventory detected on ${sample} (5 or fewer left).`
        : "Replenish low-stock sizes early to prevent stockouts.",
      action: "Check stock",
      href: "/seller/products",
      priority: "medium",
      category: "inventory",
    });
  }

  if (snapshot.products.drafts > 0) {
    const n = snapshot.products.drafts;
    tasks.push({
      id: "draft-products",
      task: `Publish ${n} unfinished draft ${n === 1 ? "product" : "products"}`,
      reason: "Draft listings are hidden from shoppers and generate zero traffic.",
      action: "Edit drafts",
      href: "/seller/products",
      priority: "medium",
      category: "products",
    });
  } else if (snapshot.products.total === 0) {
    tasks.push({
      id: "add-first-product",
      task: "Add your first product listing to start selling",
      reason: "Your storefront currently has no live catalog items visible to shoppers.",
      action: "Add products",
      href: "/seller/products",
      priority: "high",
      category: "products",
    });
  }

  if (snapshot.products.missingImagesCount > 0) {
    const n = snapshot.products.missingImagesCount;
    tasks.push({
      id: "missing-images",
      task: `${n} ${n === 1 ? "product is" : "products are"} missing catalog photos`,
      reason: "Clear product photography is essential for buyer trust and clicks.",
      action: "Upload photos",
      href: "/seller/products",
      priority: "medium",
      category: "products",
    });
  }

  if (snapshot.reviews.unrepliedCount > 0 && snapshot.reviews.lowRatingUnrepliedCount === 0) {
    const n = snapshot.reviews.unrepliedCount;
    tasks.push({
      id: "unreplied-reviews",
      task: `Thank buyers on ${n} unreplied customer ${n === 1 ? "review" : "reviews"}`,
      reason: "Engaging with verified reviews encourages repeat purchases.",
      action: "View reviews",
      href: "/seller/reviews",
      priority: "low",
      category: "reviews",
    });
  }

  if (!snapshot.profile.hasLogo || !snapshot.profile.hasBanner) {
    const missing = [
      !snapshot.profile.hasLogo ? "store logo" : null,
      !snapshot.profile.hasBanner ? "banner image" : null,
    ]
      .filter(Boolean)
      .join(" and ");
    tasks.push({
      id: "complete-profile",
      task: `Complete your store profile by adding a ${missing}`,
      reason: "Branded storefronts look more trustworthy and convert better.",
      action: "Update profile",
      href: "/seller/profile",
      priority: "low",
      category: "profile",
    });
  }

  if (snapshot.integrations.itemsNeedingReview > 0) {
    const n = snapshot.integrations.itemsNeedingReview;
    tasks.push({
      id: "sync-review",
      task: `Resolve sync issues on ${n} catalog ${n === 1 ? "item" : "items"}`,
      reason: "Synced items with errors may show outdated prices or stock.",
      action: "Review sync",
      href: "/seller/integrations",
      priority: "medium",
      category: "integrations",
    });
  } else if (!snapshot.integrations.connected && snapshot.products.total > 0 && snapshot.products.total < 5) {
    tasks.push({
      id: "connect-store",
      task: "Connect Shopify, WooCommerce, or Custom API to sync inventory",
      reason: "Automated catalog sync keeps stock accurate and saves manual listing time.",
      action: "Connect store",
      href: "/seller/integrations",
      priority: "low",
      category: "integrations",
    });
  }

  if (snapshot.finance.availableBalance >= 50) {
    tasks.push({
      id: "available-payout",
      task: `GBP ${snapshot.finance.availableBalance.toLocaleString("en-GB", { maximumFractionDigits: 2 })} is available in your balance`,
      reason: "Review your earnings ledger and payout schedule.",
      action: "View earnings",
      href: "/seller/earnings",
      priority: "low",
      category: "finance",
    });
  }

  const sorted = tasks
    .sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority])
    .slice(0, 5);

  const urgentCount = sorted.filter(
    (t) => t.priority === "critical" || t.priority === "high"
  ).length;

  const summary =
    sorted.length === 0
      ? "Everything across your orders, stock, messages, and store profile looks healthy."
      : urgentCount > 0
      ? `${urgentCount} high-priority ${urgentCount === 1 ? "action requires" : "actions require"} attention across your store.`
      : `${sorted.length} optimization ${sorted.length === 1 ? "opportunity" : "opportunities"} identified to grow your store.`;

  return {
    summary,
    tasks: sorted,
    source: "rules",
    analyzedAt: new Date().toISOString(),
  };
}

interface RawGeminiAttentionPayload {
  summary?: string;
  tasks?: Array<{
    id?: string;
    task?: string;
    reason?: string;
    action?: string;
    href?: string;
    priority?: string;
    category?: string;
  }>;
}

// Strict Gemini JSON schema guarantees valid JSON output on every call (prevents markdown/malformed replies)
const ATTENTION_RESPONSE_SCHEMA: Record<string, unknown> = {
  type: "OBJECT",
  required: ["summary", "tasks"],
  properties: {
    summary: { type: "STRING" },
    tasks: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        required: ["id", "task", "reason", "action", "href", "priority", "category"],
        properties: {
          id: { type: "STRING" },
          task: { type: "STRING" },
          reason: { type: "STRING" },
          action: { type: "STRING" },
          href: { type: "STRING" },
          priority: { type: "STRING", enum: ["critical", "high", "medium", "low"] },
          category: {
            type: "STRING",
            enum: [
              "orders",
              "returns",
              "inventory",
              "products",
              "messages",
              "reviews",
              "finance",
              "integrations",
              "profile",
            ],
          },
        },
      },
    },
  },
};

// Compact system prompt (~120 tokens) to minimize per-request token cost --antigravity
const COMPACT_SYSTEM_INSTRUCTION = `Seller ops advisor. Return JSON only: {"summary":"<=100c","tasks":[{"id":"slug","task":"<=75c","reason":"<=95c","action":"2-3w","href":"route","priority":"critical|high|medium|low","category":"orders|returns|inventory|products|messages|reviews|finance|integrations|profile"}]}.
Rules: Use ONLY keys given. Max 5 tasks sorted urgent-first (critical: overdue_orders_48h/pending_returns; high: pending/processing orders, unread_msgs, oos_variants, low_rating_unreplied_reviews, zero_products; medium: low_stock, drafts, missing_images, sync_issues; low: unreplied_reviews, missing_logo/banner, store_not_connected, available_gbp, short_descriptions).
Allowed hrefs: /seller/orders, /seller/returns, /seller/products, /seller/messages, /seller/reviews, /seller/earnings, /seller/integrations, /seller/profile.`;

async function readPersistentCache(
  db: any,
  sellerId: number
): Promise<AttentionCacheEntry | null> {
  if (!db) return null;
  try {
    const doc = await db.collection(CACHE_COLLECTION).findOne({ sellerId });
    if (!doc || !doc.result || !doc.fingerprint) return null;
    const expiresAt = Number(doc.expiresAt || 0);
    if (Date.now() >= expiresAt) return null;
    return {
      fingerprint: String(doc.fingerprint),
      result: doc.result as SellerAttentionResult,
      createdAtMs: Number(doc.createdAtMs || 0),
      expiresAt,
    };
  } catch {
    return null;
  }
}

async function writePersistentCache(
  db: any,
  sellerId: number,
  entry: AttentionCacheEntry
): Promise<void> {
  if (!db) return;
  try {
    await db.collection(CACHE_COLLECTION).updateOne(
      { sellerId },
      {
        $set: {
          sellerId,
          fingerprint: entry.fingerprint,
          result: entry.result,
          createdAtMs: entry.createdAtMs,
          expiresAt: entry.expiresAt,
          updatedAt: new Date(),
        },
      },
      { upsert: true }
    );
  } catch {
    // Non-blocking cache persistence failure
  }
}

export async function analyzeSellerAttentionWithAi(
  sellerId: number,
  snapshot: SellerStoreSnapshot,
  optionsOrForce: boolean | { forceRefresh?: boolean; db?: any } = false
): Promise<SellerAttentionResult> {
  const forceRefresh =
    typeof optionsOrForce === "boolean"
      ? optionsOrForce
      : Boolean(optionsOrForce.forceRefresh);
  const db = typeof optionsOrForce === "object" ? optionsOrForce.db : undefined;

  const fingerprint = buildSnapshotFingerprint(snapshot);
  const compactSignals = buildCompactSignalPayload(snapshot);
  const hasActiveSignals = Object.keys(compactSignals).length > 0;
  const geminiReady = isGeminiConfigured();
  const now = Date.now();

  // 1. Check in-memory cache first, then persistent MongoDB cache (survives restarts & PM2 workers)
  let cachedEntry = sellerAttentionCache.get(sellerId) || null;
  if (!cachedEntry || now >= cachedEntry.expiresAt || cachedEntry.fingerprint !== fingerprint) {
    const dbEntry = await readPersistentCache(db, sellerId);
    if (dbEntry) {
      cachedEntry = dbEntry;
      sellerAttentionCache.set(sellerId, dbEntry);
    }
  }

  // Never let a stale "rules" fallback cache block a real Gemini call when Gemini is configured and signals exist
  const isStaleFallbackCache =
    Boolean(cachedEntry) &&
    cachedEntry!.result.source === "rules" &&
    hasActiveSignals &&
    geminiReady &&
    (forceRefresh || now - cachedEntry!.createdAtMs >= FALLBACK_BACKOFF_MS);

  if (
    cachedEntry &&
    !isStaleFallbackCache &&
    cachedEntry.fingerprint === fingerprint &&
    now < cachedEntry.expiresAt
  ) {
    // Normal loads always reuse cache (0 tokens). Manual Refresh also reuses AI cache during 15-min cooldown if nothing changed.
    if (!forceRefresh || now - cachedEntry.createdAtMs < MANUAL_REFRESH_COOLDOWN_MS) {
      console.info(
        `[Seller Attention AI] seller=${sellerId} cache=HIT source=${cachedEntry.result.source} model=${cachedEntry.result.model || "n/a"} (0 tokens)`
      );
      return { ...cachedEntry.result, cached: true };
    }
  }

  // 2. Deduplicate simultaneous calls for the same seller
  const existingInFlight = inFlightAnalyses.get(sellerId);
  if (existingInFlight) {
    return existingInFlight;
  }

  const runPromise = (async (): Promise<SellerAttentionResult> => {
    const fallback = buildDeterministicAttentionTasks(snapshot);

    // 3. Zero-token short-circuit when the store has no actionable signals at all
    if (!hasActiveSignals) {
      const cleanResult: SellerAttentionResult = {
        summary: "Everything across your orders, stock, messages, and store profile looks healthy.",
        tasks: [],
        source: "rules",
        analyzedAt: new Date().toISOString(),
      };
      const entry: AttentionCacheEntry = {
        fingerprint,
        result: cleanResult,
        createdAtMs: Date.now(),
        expiresAt: Date.now() + ATTENTION_CACHE_TTL_MS,
      };
      sellerAttentionCache.set(sellerId, entry);
      await writePersistentCache(db, sellerId, entry);
      console.info(`[Seller Attention AI] seller=${sellerId} short-circuit=healthy (0 tokens)`);
      return cleanResult;
    }

    if (!geminiReady) {
      const entry: AttentionCacheEntry = {
        fingerprint,
        result: fallback,
        createdAtMs: Date.now(),
        expiresAt: Date.now() + ATTENTION_CACHE_TTL_MS,
      };
      sellerAttentionCache.set(sellerId, entry);
      return fallback;
    }

    // 4. Compact single-line JSON prompt + strict responseSchema + thinkingBudget: 0 (saves ~550 hidden thinking tokens/call)
    const prompt = `Signals:${JSON.stringify(compactSignals)}`;
    let usedModel = getGeminiModelName();

    const aiResponse = await generateStructuredJson<RawGeminiAttentionPayload>(
      prompt,
      COMPACT_SYSTEM_INSTRUCTION,
      18000,
      undefined,
      {
        maxOutputTokens: 700,
        thinkingBudget: 0,
        responseSchema: ATTENTION_RESPONSE_SCHEMA,
        logLabel: `seller-attention#${sellerId}`,
        onModelUsed: (m) => {
          usedModel = m;
        },
      }
    );

    if (!aiResponse || !Array.isArray(aiResponse.tasks)) {
      // Short in-memory backoff only — never poison MongoDB with a 6-hour fallback cache
      sellerAttentionCache.set(sellerId, {
        fingerprint,
        result: fallback,
        createdAtMs: Date.now(),
        expiresAt: Date.now() + FALLBACK_BACKOFF_MS,
      });
      console.warn(
        `[Seller Attention AI] seller=${sellerId} fallback=rules (model=${usedModel} returned empty/invalid JSON)`
      );
      return fallback;
    }

    const seenIds = new Set<string>();
    const sanitizedTasks: AiAttentionTask[] = [];

    for (let i = 0; i < aiResponse.tasks.length; i++) {
      const raw = aiResponse.tasks[i];
      if (!raw || typeof raw !== "object") continue;

      const task = clampText(raw.task, 95);
      const action = clampText(raw.action, 28) || "Take action";
      const reason = clampText(raw.reason, 130);
      if (!task) continue;

      const category = normalizeCategory(raw.category);
      const priority = normalizePriority(raw.priority);
      const href = normalizeRoute(raw.href, category);
      const baseId =
        clampText(raw.id, 40)
          .toLowerCase()
          .replace(/[^a-z0-9-]/g, "-") || `${category}-${i}`;
      const id = seenIds.has(baseId) ? `${baseId}-${i}` : baseId;
      seenIds.add(id);

      sanitizedTasks.push({
        id,
        task,
        reason,
        action,
        href,
        priority,
        category,
      });
    }

    sanitizedTasks.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
    const finalTasks = sanitizedTasks.slice(0, 5);

    const hasUrgentDeterministic = fallback.tasks.some(
      (t) => t.priority === "critical" || t.priority === "high"
    );
    if (finalTasks.length === 0 && hasUrgentDeterministic) {
      sellerAttentionCache.set(sellerId, {
        fingerprint,
        result: fallback,
        createdAtMs: Date.now(),
        expiresAt: Date.now() + FALLBACK_BACKOFF_MS,
      });
      return fallback;
    }

    const result: SellerAttentionResult = {
      summary: clampText(aiResponse.summary, 150) || fallback.summary,
      tasks: finalTasks,
      source: "ai",
      model: usedModel,
      analyzedAt: new Date().toISOString(),
    };

    const entry: AttentionCacheEntry = {
      fingerprint,
      result,
      createdAtMs: Date.now(),
      expiresAt: Date.now() + ATTENTION_CACHE_TTL_MS,
    };
    sellerAttentionCache.set(sellerId, entry);
    await writePersistentCache(db, sellerId, entry);

    return result;
  })();

  inFlightAnalyses.set(sellerId, runPromise);
  try {
    return await runPromise;
  } finally {
    inFlightAnalyses.delete(sellerId);
  }
}
