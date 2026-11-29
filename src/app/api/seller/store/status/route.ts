// app/api/seller/store/status/route.ts

import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/authToken";
import { connectToDatabase, mongoose } from "@/lib/mongoose";
import type { MultiChannelStoreStatus, StoreSyncLogEntry } from "@/types/store";

function toIsoString(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export async function GET(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    if (!user) {
      return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
    }

    if (!user.role || user.role.name?.toLowerCase() !== "seller") {
      return NextResponse.json({ message: "Forbidden" }, { status: 403 });
    }

    await connectToDatabase();
    const db = mongoose.connection.db;
    if (!db) {
      return NextResponse.json({ message: "Database not connected" }, { status: 500 });
    }

    const seller = await db.collection("sellers").findOne({ userId: user.id });
    if (!seller) {
      return NextResponse.json({ error: "Seller profile not found" }, { status: 404 });
    }

    const requestOrigin = req.nextUrl?.origin || new URL(req.url).origin;
    const origin = (process.env.APP_URL || requestOrigin).replace(/\/+$/, "");
    const wooWebhookUrl = `${origin}/api/webhooks/woocommerce?sellerId=${seller.id}`;

    const [activeKeysCount, latestUsedKeys, productChannelGroups, recentSyncDocs] =
      await Promise.all([
        db.collection("seller_api_keys").countDocuments({
          sellerId: seller.id,
          isActive: true,
        }),
        db
          .collection("seller_api_keys")
          .find({ sellerId: seller.id, lastUsedAt: { $ne: null } })
          .sort({ lastUsedAt: -1 })
          .limit(1)
          .project({ _id: 0, lastUsedAt: 1 })
          .toArray(),
        db
          .collection("products")
          .aggregate([
            {
              $match: {
                sellerId: seller.id,
                isDeleted: { $ne: true },
              },
            },
            {
              $group: {
                _id: {
                  isExternal: { $eq: ["$isExternalProduct", true] },
                  source: { $ifNull: ["$externalSource", null] },
                },
                count: { $sum: 1 },
              },
            },
          ])
          .toArray(),
        db
          .collection("store_syncs")
          .find({ sellerId: seller.id })
          .project({
            _id: 0,
            id: 1,
            status: 1,
            syncType: 1,
            imported: 1,
            skipped: 1,
            error: 1,
            createdAt: 1,
          })
          .sort({ createdAt: -1, id: -1 })
          .limit(5)
          .toArray(),
      ]);

    let shopifyProductCount = 0;
    let wooProductCount = 0;
    let customApiProductCount = 0;
    let manualProductCount = 0;

    for (const row of productChannelGroups) {
      const count = Number(row?.count) || 0;
      const isExternal = row?._id?.isExternal === true;
      const rawSource =
        typeof row?._id?.source === "string"
          ? row._id.source.trim().toLowerCase()
          : "";

      if (!isExternal || !rawSource || rawSource === "manual") {
        manualProductCount += count;
      } else if (rawSource === "shopify") {
        shopifyProductCount += count;
      } else if (rawSource === "woocommerce") {
        wooProductCount += count;
      } else if (rawSource === "custom_api") {
        customApiProductCount += count;
      }
    }

    const recentSyncs: StoreSyncLogEntry[] = recentSyncDocs.map(
      (doc: any, idx: number) => ({
        id: typeof doc.id === "number" ? doc.id : idx + 1,
        status: typeof doc.status === "string" ? doc.status : "unknown",
        syncType: typeof doc.syncType === "string" ? doc.syncType : "manual",
        imported: Number(doc.imported) || 0,
        skipped: Number(doc.skipped) || 0,
        error:
          typeof doc.error === "string" && doc.error.length > 0
            ? doc.error
            : null,
        createdAt: toIsoString(doc.createdAt) ?? "",
      })
    );

    const shopifyConnected = Boolean(
      seller.shopifyDomain || seller.storeType === "shopify"
    );
    const woocommerceConnected = Boolean(
      seller.wooSiteUrl && seller.wooConsumerKey
    );
    const sellerLastSyncedAt = toIsoString(seller.lastSyncedAt);

    const latestShopifySync = recentSyncs.find(
      (entry) =>
        entry.status === "success" &&
        entry.syncType.toLowerCase().startsWith("shopify")
    );
    const latestWooSync = recentSyncs.find(
      (entry) =>
        entry.status === "success" &&
        !entry.syncType.toLowerCase().startsWith("shopify")
    );

    const shopifyLastSyncedAt = shopifyConnected
      ? latestShopifySync?.createdAt ||
        (seller.storeType === "shopify" || !woocommerceConnected
          ? sellerLastSyncedAt
          : null)
      : null;

    const wooLastSyncedAt = woocommerceConnected
      ? latestWooSync?.createdAt ||
        (seller.storeType === "woocommerce" || !shopifyConnected
          ? sellerLastSyncedAt
          : null)
      : null;

    const payload: MultiChannelStoreStatus = {
      id: seller.id,
      storeType: seller.storeType || null,
      wooSiteUrl: seller.wooSiteUrl || null,
      wooConsumerKey: seller.wooConsumerKey || null,
      wooConsumerSecret: seller.wooConsumerSecret || null,
      lastSyncedAt: sellerLastSyncedAt,
      wooWebhookUrl,
      shopify: {
        connected: shopifyConnected,
        shopDomain: seller.shopifyDomain || null,
        lastSyncedAt: shopifyLastSyncedAt,
        productCount: shopifyProductCount,
      },
      woocommerce: {
        connected: woocommerceConnected,
        siteUrl: seller.wooSiteUrl || null,
        hasConsumerSecret: Boolean(seller.wooConsumerSecret),
        lastSyncedAt: wooLastSyncedAt,
        webhookUrl: wooWebhookUrl,
        productCount: wooProductCount,
      },
      customApi: {
        connected: activeKeysCount > 0,
        activeKeysCount,
        lastUsedAt: toIsoString(latestUsedKeys[0]?.lastUsedAt),
        productCount: customApiProductCount,
      },
      manualProductCount,
      recentSyncs,
    };

    return NextResponse.json(payload);
  } catch (error: any) {
    console.error("GET Store Status Error:", error);
    return NextResponse.json({ message: "Internal Server Error" }, { status: 500 });
  }
}
