import { NextRequest, NextResponse } from "next/server";
import { guardSellerApiKey } from "@/lib/helpers/sellerApiKeyAuth";
import { parseCustomApiPatchProduct } from "@/lib/validations/customApiProduct";
import {
  patchExternalProduct,
  archiveExternalProduct,
} from "@/lib/channels/productNormalizer";
import { MediaMirrorError } from "@/lib/channels/mediaMirrorService";

type RouteContext = { params: Promise<{ externalId: string }> };

const CUSTOM_API_SOURCE = "custom_api";

/** Decodes and trims the dynamic externalId route parameter cleanly. */
async function resolveExternalId(context: RouteContext): Promise<string | null> {
  const { externalId } = await context.params;
  if (!externalId) {
    return null;
  }

  try {
    const decoded = decodeURIComponent(externalId).trim();
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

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

/**
 * GET /api/v1/seller/products/[externalId]
 * Fetches a single custom-API product along with its images and variants.
 */
export async function GET(req: NextRequest, context: RouteContext) {
  try {
    const auth = await guardSellerApiKey(req, "products:read");
    if (!auth.ok) {
      return auth.response;
    }

    const decodedId = await resolveExternalId(context);
    if (!decodedId) {
      return NextResponse.json(
        { success: false, message: "Invalid external product ID" },
        { status: 400 }
      );
    }

    const { seller, db } = auth.ctx;
    const product = await db.collection("products").findOne({
      sellerId: seller.id,
      externalSource: CUSTOM_API_SOURCE,
      externalProductId: decodedId,
      isDeleted: { $ne: true },
    });

    if (!product) {
      return NextResponse.json(
        { success: false, message: "Product not found" },
        { status: 404 }
      );
    }

    const [images, variants, variantImages] = await Promise.all([
      db.collection("productimage").find({ productId: product.id }).toArray(),
      db.collection("productvariant").find({ productId: product.id }).toArray(),
      db.collection("variant_images").find({ productId: product.id }).toArray(),
    ]);

    const variantImgMap = new Map<number, any[]>();
    for (const img of variantImages) {
      if (!variantImgMap.has(img.variantId)) {
        variantImgMap.set(img.variantId, []);
      }
      variantImgMap.get(img.variantId)!.push(img);
    }

    const enrichedVariants = variants.map((variant: any) => ({
      ...variant,
      images:
        variantImgMap.get(variant.id) ||
        (variant.imageUrl ? [{ url: variant.imageUrl }] : []),
    }));

    return NextResponse.json(
      {
        success: true,
        data: {
          ...product,
          images,
          variants: enrichedVariants,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[API v1 GET /seller/products/[externalId]] Error:", error);
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 }
    );
  }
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
 * PATCH /api/v1/seller/products/[externalId]
 * Performs a lightweight partial update on price, status, or variant stock.
 */
export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    const auth = await guardSellerApiKey(req, "products:write");
    if (!auth.ok) {
      return auth.response;
    }

    const decodedId = await resolveExternalId(context);
    if (!decodedId) {
      return NextResponse.json(
        { success: false, message: "Invalid external product ID" },
        { status: 400 }
      );
    }

    const jsonResult = await readJsonBody(req);
    if (!jsonResult.ok) {
      return jsonResult.response;
    }

    const parsed = parseCustomApiPatchProduct(jsonResult.data);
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

    const { seller, db } = auth.ctx;
    const updated = await patchExternalProduct(
      db,
      seller,
      decodedId,
      parsed.data,
      CUSTOM_API_SOURCE
    );

    if (!updated) {
      return NextResponse.json(
        { success: false, message: "Product not found" },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        data: updated,
      },
      { status: 200 }
    );
  } catch (error) {
    const statusCode = extractHttpStatus(error, 500);
    const message =
      error instanceof Error && error.message
        ? error.message
        : "Failed to update product";

    if (statusCode >= 500) {
      console.error("[API v1 PATCH /seller/products/[externalId]] Error:", error);
    }

    return NextResponse.json(
      { success: false, message },
      { status: statusCode }
    );
  }
}

/**
 * DELETE /api/v1/seller/products/[externalId]
 * Soft-archives a custom-API product and deactivates its variants.
 */
export async function DELETE(req: NextRequest, context: RouteContext) {
  try {
    const auth = await guardSellerApiKey(req, "products:write");
    if (!auth.ok) {
      return auth.response;
    }

    const decodedId = await resolveExternalId(context);
    if (!decodedId) {
      return NextResponse.json(
        { success: false, message: "Invalid external product ID" },
        { status: 400 }
      );
    }

    const { seller, db } = auth.ctx;
    const archived = await archiveExternalProduct(
      db,
      seller,
      decodedId,
      CUSTOM_API_SOURCE
    );

    if (!archived) {
      return NextResponse.json(
        { success: false, message: "Product not found" },
        { status: 404 }
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: "Product archived",
        data: archived,
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("[API v1 DELETE /seller/products/[externalId]] Error:", error);
    return NextResponse.json(
      { success: false, message: "Internal server error" },
      { status: 500 }
    );
  }
}
