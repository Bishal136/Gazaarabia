// GET /api/seller/dashboard/ai-attention — AI-prioritized Seller Panel action recommendations --antigravity
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/authToken";
import { connectToDatabase, mongoose } from "@/lib/mongoose";
import {
  analyzeSellerAttentionWithAi,
  SellerStoreSnapshot,
} from "@/lib/ai/sellerAttentionAi";

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    if (!user.role || user.role.name.toLowerCase() !== "seller") {
      return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }

    await connectToDatabase();
    const db = mongoose.connection.db;
    if (!db) {
      return NextResponse.json({ message: "Database not connected" }, { status: 500 });
    }

    const seller = await db.collection("sellers").findOne({ userId: user.id });
    if (!seller) {
      return NextResponse.json({ message: "Seller profile not found" }, { status: 404 });
    }

    const forceRefresh = req.nextUrl.searchParams.get("refresh") === "true";

    // Gather store-wide signals in parallel for grounded AI prioritization
    const [
      sellerProducts,
      sellerItems,
      pendingReturnsCount,
      unreadConvs,
      activeApiKeysCount,
    ] = await Promise.all([
      db
        .collection("products")
        .find({ sellerId: seller.id, isDeleted: { $ne: true } })
        .project({
          id: 1,
          title: 1,
          active: 1,
          description: 1,
          syncIssue: 1,
        })
        .limit(200)
        .toArray(),
      db
        .collection("orders_item")
        .find({ sellerId: seller.id })
        .project({ orderId: 1 })
        .toArray(),
      db.collection("return_requests").countDocuments({
        sellerId: seller.id,
        status: "pending",
      }),
      db
        .collection("conversations")
        .find({
          sellerId: seller.id,
          unreadCountSeller: { $gt: 0 },
        })
        .project({ unreadCountSeller: 1 })
        .toArray(),
      db.collection("seller_api_keys").countDocuments({
        sellerId: seller.id,
        isActive: true,
      }),
    ]);

    const productIds = sellerProducts.map((p: any) => p.id).filter(Boolean);
    const productTitleMap = new Map<number, string>(
      sellerProducts.map((p: any) => [p.id, p.title || `Product #${p.id}`])
    );
    const orderIds = Array.from(
      new Set(sellerItems.map((i: any) => i.orderId).filter(Boolean))
    );

    const [orders, variants, productImages, reviews] = await Promise.all([
      orderIds.length > 0
        ? db
            .collection("orders")
            .find({ id: { $in: orderIds } })
            .project({ id: 1, status: 1, createdAt: 1 })
            .toArray()
        : [],
      productIds.length > 0
        ? db
            .collection("productvariant")
            .find({ productId: { $in: productIds }, isActive: { $ne: false } })
            .project({ productId: 1, stock: 1, imageUrl: 1 })
            .toArray()
        : [],
      productIds.length > 0
        ? db
            .collection("productimage")
            .find({ productId: { $in: productIds } })
            .project({ productId: 1, url: 1 })
            .toArray()
        : [],
      productIds.length > 0
        ? db
            .collection("review")
            .find({ productId: { $in: productIds } })
            .project({ rating: 1, sellerReply: 1 })
            .toArray()
        : [],
    ]);

    // 1. Orders metrics
    const fortyEightHoursAgo = Date.now() - 48 * 60 * 60 * 1000;
    let pendingOrders = 0;
    let processingOrders = 0;
    let shippedOrders = 0;
    let deliveredOrders = 0;
    let unshippedOlderThan48h = 0;

    for (const o of orders) {
      const s = String(o.status || "pending").toLowerCase();
      if (s === "pending") pendingOrders++;
      else if (s === "processing" || s === "confirmed" || s === "paid" || s === "preparing") {
        processingOrders++;
      } else if (s === "shipped" || s === "dispatched") shippedOrders++;
      else if (s === "delivered" || s === "completed") deliveredOrders++;

      if (
        (s === "pending" || s === "processing" || s === "confirmed" || s === "paid") &&
        o.createdAt &&
        new Date(o.createdAt).getTime() < fortyEightHoursAgo
      ) {
        unshippedOlderThan48h++;
      }
    }

    // 2. Products & Inventory metrics
    let liveProducts = 0;
    let draftProducts = 0;
    let itemsNeedingReview = 0;
    let weakDescriptionCount = 0;

    const productIdsWithImages = new Set<number>(
      productImages.filter((img: any) => Boolean(img?.url)).map((img: any) => img.productId)
    );
    for (const v of variants) {
      if (v?.imageUrl) productIdsWithImages.add(v.productId);
    }

    let missingImagesCount = 0;
    for (const p of sellerProducts) {
      if (p.active) liveProducts++;
      else draftProducts++;

      if (!p.active || p.syncIssue) itemsNeedingReview++;

      const plainDesc = String(p.description || "")
        .replace(/<[^>]+>/g, " ")
        .trim();
      if (plainDesc.length < 20) weakDescriptionCount++;

      if (!productIdsWithImages.has(p.id)) missingImagesCount++;
    }

    let outOfStockVariants = 0;
    let lowStockVariants = 0;
    const outOfStockTitles = new Set<string>();
    const lowStockTitles = new Set<string>();

    for (const v of variants) {
      const stockNum = Number(v.stock ?? 0);
      const title = productTitleMap.get(v.productId) || `Product #${v.productId}`;
      if (stockNum <= 0) {
        outOfStockVariants++;
        if (outOfStockTitles.size < 3) outOfStockTitles.add(title);
      } else if (stockNum <= 5) {
        lowStockVariants++;
        if (lowStockTitles.size < 3) lowStockTitles.add(title);
      }
    }

    // 3. Messages metrics
    const unreadConversations = unreadConvs.length;
    const totalUnreadMessages = unreadConvs.reduce(
      (sum: number, c: any) => sum + Number(c.unreadCountSeller || 0),
      0
    );

    // 4. Reviews metrics
    const totalReviews = reviews.length;
    const avgRating =
      totalReviews > 0
        ? Number(
            (
              reviews.reduce((sum: number, r: any) => sum + Number(r.rating || 0), 0) /
              totalReviews
            ).toFixed(1)
          )
        : 0;
    const unrepliedReviews = reviews.filter(
      (r: any) => !r.sellerReply || String(r.sellerReply).trim() === ""
    );
    const unrepliedCount = unrepliedReviews.length;
    const lowRatingUnrepliedCount = unrepliedReviews.filter(
      (r: any) => Number(r.rating || 5) <= 3
    ).length;

    // 5. Integrations & Profile metrics
    const hasShopify = Boolean(seller.shopifyDomain || seller.storeType === "shopify");
    const hasWooCommerce = Boolean(
      (seller.storeType === "woocommerce" && seller.wooSiteUrl) ||
        (seller.wooSiteUrl && seller.wooConsumerKey)
    );
    const hasCustomApi = activeApiKeysCount > 0;
    const isConnected = Boolean(hasShopify || hasWooCommerce || hasCustomApi);
    const resolvedStoreType = hasShopify
      ? "shopify"
      : hasWooCommerce
      ? "woocommerce"
      : hasCustomApi
      ? "custom_api"
      : seller.storeType || null;

    const lastSyncedAt = seller.lastSyncedAt || seller.updatedAt || null;
    const daysSinceLastSync = lastSyncedAt
      ? Math.max(
          0,
          Math.floor((Date.now() - new Date(lastSyncedAt).getTime()) / (1000 * 60 * 60 * 24))
        )
      : null;

    const snapshot: SellerStoreSnapshot = {
      shopName: seller.shopName || "Seller Store",
      orders: {
        total: orders.length,
        pending: pendingOrders,
        processing: processingOrders,
        shipped: shippedOrders,
        delivered: deliveredOrders,
        unshippedOlderThan48h,
      },
      returns: {
        pending: pendingReturnsCount,
      },
      products: {
        total: sellerProducts.length,
        live: liveProducts,
        drafts: draftProducts,
        outOfStockVariants,
        lowStockVariants,
        lowStockSampleTitles: Array.from(lowStockTitles),
        outOfStockSampleTitles: Array.from(outOfStockTitles),
        missingImagesCount,
        weakDescriptionCount,
      },
      messages: {
        unreadConversations,
        totalUnreadMessages,
      },
      reviews: {
        total: totalReviews,
        avgRating,
        unrepliedCount,
        lowRatingUnrepliedCount,
      },
      finance: {
        availableBalance: Number(seller.availableBalance || 0),
        pendingBalance: Number(seller.pendingBalance || 0),
        totalEarned: Number(seller.totalEarned || 0),
      },
      profile: {
        hasLogo: Boolean(seller.logo && String(seller.logo).trim()),
        hasBanner: Boolean(seller.banner && String(seller.banner).trim()),
        hasShopName: Boolean(seller.shopName && String(seller.shopName).trim()),
      },
      integrations: {
        connected: isConnected,
        storeType: resolvedStoreType,
        itemsNeedingReview,
        daysSinceLastSync,
      },
    };

    const analysis = await analyzeSellerAttentionWithAi(seller.id, snapshot, {
      forceRefresh,
      db,
    });

    return NextResponse.json({
      success: true,
      ...analysis,
    });
  } catch (error: any) {
    console.error("Seller AI Attention API Error:", error);
    return NextResponse.json(
      { success: false, message: "Failed to analyze seller actions" },
      { status: 500 }
    );
  }
}
