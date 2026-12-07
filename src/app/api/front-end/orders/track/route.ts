import fs from "fs";
import path from "path";
import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase, mongoose } from "@/lib/mongoose";
import { rateLimit, rateLimitResponse, getClientIp } from "@/lib/rateLimit";
import {
  isValidGuestOrderId,
  normalizeGuestOrderId,
  maskPostcode,
  maskRecipientName,
} from "@/lib/helpers/guestOrderId";

const VIDEO_EXT_REGEX = /\.(mp4|mov|webm|avi|mkv|m4v)(\?.*)?$/i;

function isSafeImageUrl(url?: string | null): boolean {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed || VIDEO_EXT_REGEX.test(trimmed)) return false;

  // Reject broken local /images/* references that do not exist under public/images/ --antigravity
  const cleanPath = trimmed.split("?")[0];
  if (cleanPath.startsWith("/images/")) {
    const publicFile = path.join(/*turbopackIgnore: true*/ process.cwd(), "public", cleanPath.slice(1));
    return fs.existsSync(publicFile);
  }
  return true;
}

function hasLocalUploadFile(url?: string | null): boolean {
  if (!url || typeof url !== "string") return false;
  const cleanPath = url.trim().split("?")[0];
  if (!cleanPath.startsWith("/")) return true; // external HTTPS URL
  return (
    fs.existsSync(path.join(/*turbopackIgnore: true*/ process.cwd(), cleanPath.slice(1))) ||
    fs.existsSync(path.join(/*turbopackIgnore: true*/ process.cwd(), "public", cleanPath.slice(1)))
  );
}

/**
 * @route GET /api/front-end/orders/track?orderId=GA-XXXX-XXXX
 * @desc Privacy-safe 1-field public order tracking lookup using non-guessable GA-XXXX-XXXX Order ID --antigravity
 */
export async function GET(req: NextRequest) {
  try {
    // 1. Rate limit: 20 lookups / 15 min per IP
    const rl = await rateLimit(req, {
      windowMs: 15 * 60 * 1000,
      maxRequests: 20,
      keyGenerator: (r) => `order_track:${getClientIp(r)}`,
    });
    if (!rl.allowed) {
      return rateLimitResponse(rl.resetTime);
    }

    // 2. Validate strict GA-XXXX-XXXX Order ID (rejects sequential numeric IDs)
    const rawOrderId =
      req.nextUrl.searchParams.get("orderId") ||
      req.nextUrl.searchParams.get("id") ||
      "";
    const normalizedOrderId = normalizeGuestOrderId(rawOrderId);

    if (!normalizedOrderId || !isValidGuestOrderId(normalizedOrderId)) {
      return NextResponse.json(
        {
          success: false,
          message: "Please enter a valid Gazaarabia Order ID (e.g. GA-84K9-2XM7).",
        },
        { status: 400 }
      );
    }

    await connectToDatabase();
    const db = mongoose.connection.db;
    if (!db) {
      return NextResponse.json(
        { success: false, message: "Database connection unavailable." },
        { status: 500 }
      );
    }

    // 3. Look up order strictly by orderNumber
    const order = await db
      .collection("orders")
      .findOne({ orderNumber: normalizedOrderId });

    if (!order) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Order not found. Please check your Order ID in your confirmation email and try again.",
        },
        { status: 404 }
      );
    }

    // 4. Hydrate items & carrier/tracking (including seller_orders fallback)
    const [orderItems, sellerOrders] = await Promise.all([
      db.collection("orders_item").find({ orderId: order.id }).toArray(),
      db.collection("seller_orders").find({ orderId: order.id }).toArray(),
    ]);

    const productIds = Array.from(
      new Set(orderItems.map((i: any) => i.productId).filter((v: any) => v != null))
    );
    const variantIds = Array.from(
      new Set(orderItems.map((i: any) => i.variantId).filter((v: any) => v != null))
    );

    const [products, productImages, variants, variantImages] = await Promise.all([
      productIds.length > 0
        ? db
            .collection("products")
            .find({ id: { $in: productIds } })
            .project({ id: 1, title: 1, slug: 1, image: 1 })
            .toArray()
        : [],
      productIds.length > 0
        ? db
            .collection("productimage")
            .find({ productId: { $in: productIds } })
            .sort({ primary: -1, id: 1 })
            .toArray()
        : [],
      variantIds.length > 0
        ? db
            .collection("productvariant")
            .find({ id: { $in: variantIds } })
            .project({ id: 1, productId: 1, colorId: 1, sizeId: 1, imageUrl: 1 })
            .toArray()
        : [],
      variantIds.length > 0
        ? db
            .collection("variant_images")
            .find({
              $or: [
                { variantId: { $in: variantIds } },
                { productVariantId: { $in: variantIds } },
              ],
            })
            .toArray()
        : [],
    ]);

    const variantMap = new Map<number, any>();
    for (const v of variants) {
      variantMap.set(v.id, v);
    }

    const colorIds = Array.from(
      new Set(
        [
          ...orderItems.map((i: any) => i.colorId),
          ...variants.map((v: any) => v.colorId),
        ].filter((v: any) => v != null)
      )
    );
    const sizeIds = Array.from(
      new Set(
        [
          ...orderItems.map((i: any) => i.sizeId),
          ...variants.map((v: any) => v.sizeId),
        ].filter((v: any) => v != null)
      )
    );

    const [colors, sizes] = await Promise.all([
      colorIds.length > 0
        ? db
            .collection("colors")
            .find({ id: { $in: colorIds } })
            .project({ id: 1, name: 1 })
            .toArray()
        : [],
      sizeIds.length > 0
        ? db
            .collection("sizes")
            .find({ id: { $in: sizeIds } })
            .project({ id: 1, name: 1 })
            .toArray()
        : [],
    ]);

    const productMap = new Map<number, any>();
    for (const p of products) productMap.set(p.id, p);

    const colorMap = new Map<number, string>();
    for (const c of colors) colorMap.set(c.id, c.name);

    const sizeMap = new Map<number, string>();
    for (const s of sizes) sizeMap.set(s.id, s.name);

    const productImageMap = new Map<number, string>();
    for (const img of productImages) {
      if (productImageMap.has(img.productId)) continue;
      const candidate = img.url || img.imageUrl || img.image;
      if (isSafeImageUrl(candidate)) {
        productImageMap.set(img.productId, candidate.trim());
      }
    }

    // Group variant_images scoped by (variantId + productId) so stale/colliding docs from other products are skipped --antigravity
    const pickBestVariantImage = (variantId: number, productId: number): string | null => {
      const candidates = variantImages
        .filter((vImg: any) => {
          const vId = vImg.variantId ?? vImg.productVariantId;
          if (Number(vId) !== Number(variantId)) return false;
          if (vImg.productId != null && Number(vImg.productId) !== Number(productId)) {
            return false;
          }
          const url = vImg.url || vImg.imageUrl || vImg.image;
          return isSafeImageUrl(url);
        })
        .map((vImg: any) => String(vImg.url || vImg.imageUrl || vImg.image).trim());

      return candidates.find((u) => hasLocalUploadFile(u)) || candidates[0] || null;
    };

    const hydratedItems = orderItems.map((item: any) => {
      const product = productMap.get(item.productId);
      const variant = variantMap.get(item.variantId);
      const resolvedColorId = item.colorId ?? variant?.colorId ?? null;
      const resolvedSizeId = item.sizeId ?? variant?.sizeId ?? null;

      // Prefer verified variant imageUrl -> product-scoped variant_images -> productimage -> product.image --antigravity
      const candidateUrls = [
        variant?.imageUrl,
        item.variantId ? pickBestVariantImage(item.variantId, item.productId) : null,
        productImageMap.get(item.productId),
        product?.image,
      ]
        .map((u) => (typeof u === "string" ? u.trim() : ""))
        .filter((u) => isSafeImageUrl(u));

      const image =
        candidateUrls.find((u) => hasLocalUploadFile(u)) ||
        candidateUrls[0] ||
        "/placeholder.png";

      return {
        title: product?.title || "Gazaarabia Piece",
        image,
        size: resolvedSizeId ? sizeMap.get(resolvedSizeId) || null : null,
        color: resolvedColorId ? colorMap.get(resolvedColorId) || null : null,
        quantity: Number(item.quantity || 1),
        price: Number(item.price || 0),
      };
    });

    // Resolve carrier & trackingNumber (parent order -> seller_orders -> orders_item)
    const sellerWithTracking = sellerOrders.find(
      (so: any) => so.trackingNumber || so.carrier
    );
    const itemWithTracking = orderItems.find((i: any) => i.trackingNumber);

    const carrier = order.carrier || sellerWithTracking?.carrier || null;
    const trackingNumber =
      order.trackingNumber ||
      sellerWithTracking?.trackingNumber ||
      itemWithTracking?.trackingNumber ||
      null;

    // 5. Return strictly sanitized, UK GDPR privacy-safe payload
    // NEVER expose raw address1, address2, phone, guestPhone, guestEmail, or userId
    return NextResponse.json(
      {
        success: true,
        data: {
          orderNumber: order.orderNumber,
          status: order.status || "pending",
          createdAt: order.createdAt || null,
          updatedAt: order.updatedAt || null,
          paymentMethod: order.paymentMethod || null,
          subtotal: Number(order.subtotal ?? order.itemsTotal ?? 0),
          shippingCost: Number(order.shippingCost ?? 0),
          discountTotal: Number(order.discountTotal ?? 0),
          charityAmount: Number(order.charityAmount ?? 0),
          totalAmount: Number(order.totalAmount ?? 0),
          carrier,
          trackingNumber,
          invoiceUrl: order.invoiceUrl || null,
          deliverySummary: {
            recipient: maskRecipientName(order.firstName, order.lastName),
            city: order.city || "",
            country: order.country || "",
            maskedPostcode: maskPostcode(order.postalCode),
          },
          items: hydratedItems,
        },
      },
      { status: 200 }
    );
  } catch (error) {
    console.error("GET /api/front-end/orders/track error:", error);
    return NextResponse.json(
      { success: false, message: "Failed to look up order." },
      { status: 500 }
    );
  }
}
