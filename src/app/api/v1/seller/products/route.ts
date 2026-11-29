import { NextRequest, NextResponse } from "next/server";
import { guardSellerApiKey } from "@/lib/helpers/sellerApiKeyAuth";
import {
  parseCustomApiBatchOrSingle,
  type CustomApiProductInput,
} from "@/lib/validations/customApiProduct";
import {
  upsertExternalProduct,
  listExternalProducts,
} from "@/lib/channels/productNormalizer";
import { MediaMirrorError } from "@/lib/channels/mediaMirrorService";

const MAX_BATCH_SIZE = 50;
const CUSTOM_API_SOURCE = "custom_api";

interface SyncItemFailure {
  externalProductId: string;
  status: "failed";
  error: string;
}

type SyncItemResult =
  | Awaited<ReturnType<typeof upsertExternalProduct>>
  | SyncItemFailure;

type BatchValidationEntry =
  | {
      index: number;
      success: true;
      data: CustomApiProductInput;
    }
  | {
      index: number;
      success: false;
      externalProductId: string | null;
      error: string;
      errors: Array<{ path: string; message: string }>;
    };

/** Safely parses a JSON request body, returning a 400 response if malformed. */
async function readJsonBody(
  req: NextRequest
): Promise<{ ok: true; data: unknown } | { ok: false; response: NextResponse }> {
  try {
    const data = await req.json();
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: "Invalid JSON body" },
        { status: 400 }
      ),
    };
  }
}

/** Parses and bounds pagination and filter query parameters for GET listings. */
function parseListQueryParams(searchParams: URLSearchParams) {
  const rawPage = Number.parseInt(searchParams.get("page") || "1", 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;

  const rawLimit = Number.parseInt(searchParams.get("limit") || "50", 10);
  const limit = Number.isFinite(rawLimit)
    ? Math.min(100, Math.max(1, rawLimit))
    : 50;

  const rawSource = searchParams.get("source")?.trim();
  const source = rawSource && rawSource !== "all" ? rawSource : undefined;

  const search = searchParams.get("search")?.trim() || undefined;

  const rawActive = searchParams.get("active")?.trim().toLowerCase();
  const active =
    rawActive === "true" ? true : rawActive === "false" ? false : undefined;

  return { page, limit, source, search, active };
}

/** Extracts a valid 4xx/5xx HTTP status from MediaMirrorError or statusCode-bearing errors. */
function extractHttpStatus(err: unknown, fallbackStatus: number): number {
  const rawCode =
    err instanceof MediaMirrorError ||
    (typeof err === "object" && err !== null && "statusCode" in err)
      ? (err as { statusCode?: unknown }).statusCode
      : undefined;

  if (
    typeof rawCode === "number" &&
    Number.isInteger(rawCode) &&
    rawCode >= 400 &&
    rawCode < 600
  ) {
    return rawCode;
  }
  return fallbackStatus;
}

/**
 * Processes validated and invalid batch entries in original order so Sharp image
 * mirroring and dynamic color/size creation run sequentially without contention,
 * while schema-invalid items report per-item failures cleanly in batch responses.
 */
async function syncProductBatch(
  db: any,
  seller: any,
  entries: BatchValidationEntry[]
): Promise<{
  synced: number;
  failed: number;
  results: SyncItemResult[];
  firstErrorStatus: number;
}> {
  const results: SyncItemResult[] = [];
  let synced = 0;
  let failed = 0;
  let firstErrorStatus = 400;
  let hasRecordedErrorStatus = false;

  for (const entry of entries) {
    if (!entry.success) {
      if (!hasRecordedErrorStatus) {
        firstErrorStatus = 400;
        hasRecordedErrorStatus = true;
      }

      results.push({
        externalProductId: entry.externalProductId ?? "unknown",
        status: "failed",
        error: entry.error,
      });
      failed += 1;
      continue;
    }

    const item = entry.data;
    try {
      const result = await upsertExternalProduct(
        db,
        seller,
        item,
        CUSTOM_API_SOURCE
      );
      results.push(result);
      synced += 1;
    } catch (err) {
      const errorMessage =
        err instanceof Error && err.message
          ? err.message
          : "Failed to sync product";
      const statusCode = extractHttpStatus(err, 400);

      if (!hasRecordedErrorStatus) {
        firstErrorStatus = statusCode;
        hasRecordedErrorStatus = true;
      }

      results.push({
        externalProductId: item.externalProductId,
        status: "failed",
        error: errorMessage,
      });
      failed += 1;
    }
  }

  return { synced, failed, results, firstErrorStatus };
}

/**
 * POST /api/v1/seller/products
 * Upserts a single custom-API product or a batch of up to 50 products.
 */
export async function POST(req: NextRequest) {
  try {
    const auth = await guardSellerApiKey(req, "products:write");
    if (!auth.ok) {
      return auth.response;
    }

    const jsonResult = await readJsonBody(req);
    if (!jsonResult.ok) {
      return jsonResult.response;
    }

    const parsed = parseCustomApiBatchOrSingle(jsonResult.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          message: parsed.message,
          errors: parsed.errors,
        },
        { status: 400 }
      );
    }

    const entries: BatchValidationEntry[] =
      "entries" in parsed && Array.isArray(parsed.entries)
        ? parsed.entries
        : parsed.items.map((data: CustomApiProductInput, index: number) => ({
            index,
            success: true as const,
            data,
          }));

    if (entries.length === 0 || entries.length > MAX_BATCH_SIZE) {
      return NextResponse.json(
        {
          success: false,
          message:
            entries.length === 0
              ? "At least 1 product is required"
              : `Batch size cannot exceed ${MAX_BATCH_SIZE} products`,
        },
        { status: 400 }
      );
    }

    const { seller, db } = auth.ctx;
    const { synced, failed, results, firstErrorStatus } = await syncProductBatch(
      db,
      seller,
      entries
    );

    if (!parsed.isBatch) {
      const singleResult = results[0];
      if (!singleResult || singleResult.status === "failed") {
        const message =
          (singleResult && "error" in singleResult && singleResult.error) ||
          "Failed to sync product";
        return NextResponse.json(
          { success: false, message, error: message },
          { status: firstErrorStatus }
        );
      }

      return NextResponse.json(
        {
          success: true,
          synced: 1,
          failed: 0,
          results: [singleResult],
        },
        { status: singleResult.status === "created" ? 201 : 200 }
      );
    }

    const batchStatus = failed === 0 ? 200 : synced > 0 ? 207 : 400;
    return NextResponse.json(
      {
        success: synced > 0,
        synced,
        failed,
        results,
      },
      { status: batchStatus }
    );
  } catch (error) {
    console.error("[API v1 POST /seller/products] Error:", error);
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 }
    );
  }
}

/**
 * GET /api/v1/seller/products
 * Lists the authenticated seller's products with optional source/search/active filters.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await guardSellerApiKey(req, "products:read");
    if (!auth.ok) {
      return auth.response;
    }

    const { searchParams } = new URL(req.url);
    const opts = parseListQueryParams(searchParams);
    const { seller, db } = auth.ctx;

    const { total, page, limit, products } = await listExternalProducts(
      db,
      seller,
      opts
    );

    return NextResponse.json(
      {
        success: true,
        total,
        page,
        limit,
        data: products,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[API v1 GET /seller/products] Error:", error);
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 }
    );
  }
}
