import crypto from "crypto";
import { NextResponse } from "next/server";
import { connectToDatabase, mongoose } from "@/lib/mongoose";
import { ensureCustomApiIndexes } from "@/lib/helpers/ensureCustomApiIndexes";
import { rateLimit, rateLimitResponse } from "@/lib/rateLimit";

export type SellerApiScope = "products:read" | "products:write";

export interface SellerApiAuthContext {
  seller: any;
  apiKey: any;
  db: any;
}

const API_KEY_PREFIX = "ga_live_";

function authFailure(
  message: string,
  status: number
): { ok: false; response: NextResponse } {
  return {
    ok: false,
    response: NextResponse.json({ success: false, message }, { status }),
  };
}

function extractRawApiKey(req: Request): string | null {
  const headerKey = req.headers.get("x-api-key")?.trim();
  if (headerKey) {
    return headerKey;
  }

  const authHeader = req.headers.get("authorization")?.trim();
  if (!authHeader) {
    return null;
  }

  const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
  return bearerMatch?.[1]?.trim() || null;
}

/**
 * Authenticates inbound requests to `/api/v1/seller/*` using SHA-256 hashed
 * seller API keys, verifies scope and seller active status, and enforces
 * cluster-safe per-seller rate limits.
 */
export async function guardSellerApiKey(
  req: Request,
  requiredScope: SellerApiScope
): Promise<
  { ok: true; ctx: SellerApiAuthContext } | { ok: false; response: NextResponse }
> {
  try {
    const rawKey = extractRawApiKey(req);
    if (
      !rawKey ||
      !rawKey.startsWith(API_KEY_PREFIX) ||
      rawKey.length <= API_KEY_PREFIX.length
    ) {
      return authFailure("Missing or invalid API key", 401);
    }

    const keyHash = crypto.createHash("sha256").update(rawKey).digest("hex");

    await connectToDatabase();
    const db = mongoose.connection.db;
    if (!db) {
      return authFailure("Database not connected", 500);
    }

    await ensureCustomApiIndexes(db);

    const apiKey = await db
      .collection("seller_api_keys")
      .findOne({ keyHash, isActive: true });

    if (!apiKey) {
      return authFailure("Invalid or revoked API key", 401);
    }

    const scopes = Array.isArray(apiKey.scopes) ? apiKey.scopes : [];
    if (!scopes.includes(requiredScope)) {
      return authFailure("Insufficient API key scope", 403);
    }

    const seller = await db
      .collection("sellers")
      .findOne({ id: apiKey.sellerId });

    // Existing sellers data stores `isActive` as boolean `true` or integer `1`
    if (!seller || !Boolean(seller.isActive)) {
      return authFailure("Seller account is not active", 403);
    }

    const rl = await rateLimit(req, {
      windowMs: 60_000,
      maxRequests: 120,
      keyGenerator: () => `api_v1:seller:${seller.id}`,
    });

    if (!rl.allowed) {
      return {
        ok: false,
        response: rateLimitResponse(rl.resetTime),
      };
    }

    const keySelector = apiKey._id ? { _id: apiKey._id } : { keyHash };
    const now = new Date();
    void db
      .collection("seller_api_keys")
      .updateOne(keySelector, { $set: { lastUsedAt: now, updatedAt: now } })
      .catch((err: unknown) => {
        console.warn("[sellerApiKeyAuth] Failed to update lastUsedAt:", err);
      });

    return {
      ok: true,
      ctx: {
        seller,
        apiKey,
        db,
      },
    };
  } catch (error) {
    console.error("[sellerApiKeyAuth] Unexpected error:", error);
    return authFailure("Internal server error", 500);
  }
}
