import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/authToken";
import { connectToDatabase, mongoose } from "@/lib/mongoose";
import { sendOrderLifecycleStatusEmail } from "@/lib/helpers/guestOrderEmails";

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// GET SELLER ORDERS (Includes partitioned seller sub-order details)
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

    const { searchParams } = new URL(req.url);
    const page = parseInt(searchParams.get("page") || "1");
    const limit = parseInt(searchParams.get("limit") || "50");
    const search = searchParams.get("search")?.trim() || "";
    const skip = (page - 1) * limit;

    const sellerItems = await db
      .collection("orders_item")
      .find({ sellerId: seller.id })
      .toArray();

    const orderIds = Array.from(new Set(sellerItems.map((i: any) => i.orderId)));

    // Build seller order filter with orderNumber & guest search support --antigravity
    const orderFilter: Record<string, any> = { id: { $in: orderIds } };
    if (search) {
      const regex = { $regex: escapeRegex(search), $options: "i" };
      const matchingUsers = await db
        .collection("users")
        .find(
          { $or: [{ name: regex }, { email: regex }] },
          { projection: { _id: 0, id: 1 } }
        )
        .toArray();
      const matchingUserIds = matchingUsers.map((u: any) => u.id).filter(Boolean);

      const orConditions: any[] = [
        { orderNumber: regex },
        { guestName: regex },
        { guestEmail: regex },
        { firstName: regex },
        { lastName: regex },
        { status: regex },
        { transactionId: regex },
      ];
      const numericSearch = Number(search);
      if (!isNaN(numericSearch)) {
        orConditions.push({ id: numericSearch });
      }
      if (matchingUserIds.length > 0) {
        orConditions.push({ userId: { $in: matchingUserIds } });
      }
      orderFilter.$or = orConditions;
    }

    const [total, orders, sellerSubOrders] = await Promise.all([
      db.collection("orders").countDocuments(orderFilter),
      db
        .collection("orders")
        .find(orderFilter)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      db
        .collection("seller_orders")
        .find({ sellerId: seller.id, orderId: { $in: orderIds } })
        .toArray(),
    ]);

    const subOrderMap = new Map(sellerSubOrders.map((so: any) => [so.orderId, so]));

    const userIds = Array.from(new Set(orders.map((o: any) => o.userId).filter(Boolean)));
    const productIds = Array.from(new Set(sellerItems.map((i: any) => i.productId).filter(Boolean)));
    const variantIds = Array.from(new Set(sellerItems.map((i: any) => i.variantId).filter(Boolean)));
    const colorIds = Array.from(new Set(sellerItems.map((i: any) => i.colorId).filter(Boolean)));
    const sizeIds = Array.from(new Set(sellerItems.map((i: any) => i.sizeId).filter(Boolean)));

    const [users, products, productImages, variants, variantImages, colors, sizes] = await Promise.all([
      userIds.length > 0
        ? db.collection("users").find({ id: { $in: userIds } }).toArray()
        : [],
      productIds.length > 0
        ? db.collection("products").find({ id: { $in: productIds } }).toArray()
        : [],
      productIds.length > 0
        ? db.collection("productimage").find({ productId: { $in: productIds } }).toArray()
        : [],
      variantIds.length > 0
        ? db.collection("productvariant").find({ id: { $in: variantIds } }).toArray()
        : [],
      variantIds.length > 0
        ? db.collection("variant_images").find({ variantId: { $in: variantIds } }).toArray()
        : [],
      colorIds.length > 0
        ? db.collection("colors").find({ id: { $in: colorIds } }).toArray()
        : [],
      sizeIds.length > 0
        ? db.collection("sizes").find({ id: { $in: sizeIds } }).toArray()
        : [],
    ]);

    // Guard against video URLs when resolving product thumbnails --antigravity
    const isPlayableVideoUrl = (url: unknown): boolean => {
      if (typeof url !== "string") return false;
      const lower = url.trim().toLowerCase();
      return (
        /\.(mp4|webm|ogg|mov|m4v)(\?.*)?$/i.test(lower) ||
        lower.includes("/uploads/variant-videos/") ||
        lower.includes("/uploads/videos/")
      );
    };

    const pickValidImage = (candidates: unknown[]): string | null => {
      for (const candidate of candidates) {
        if (typeof candidate === "string" && candidate.trim() && !isPlayableVideoUrl(candidate)) {
          return candidate.trim();
        }
      }
      return null;
    };

    const formattedOrders = orders.map((order: any) => {
      const matchedUser = order.userId ? users.find((u: any) => u.id === order.userId) : null;
      // Guest metadata & safe fallbacks when userId === null --antigravity
      const isGuestOrder = Boolean(order.isGuestOrder || !order.userId);
      const customerName =
        matchedUser?.name ||
        order.guestName ||
        [order.firstName, order.lastName].filter(Boolean).join(" ").trim() ||
        "Guest Customer";
      const customerEmail = matchedUser?.email || order.guestEmail || order.email || "";
      const customerPhone = order.guestPhone || order.phone || null;
      const mySubOrder: any = subOrderMap.get(order.id) || null;
      const effectiveCarrier = mySubOrder?.carrier || order.carrier || null;
      const effectiveTracking = mySubOrder?.trackingNumber || order.trackingNumber || null;

      return {
        ...order,
        orderNumber: order.orderNumber || null,
        isGuestOrder,
        guestEmail: order.guestEmail || null,
        guestName: order.guestName || (isGuestOrder ? customerName : null),
        guestPhone: customerPhone,
        deliveryNotes: order.deliveryNotes || null,
        carrier: effectiveCarrier,
        trackingNumber: effectiveTracking,
        customer: {
          name: customerName,
          email: customerEmail,
          phone: customerPhone,
          isGuest: isGuestOrder,
        },
        // Seller-specific sub-order fulfillment state
        subOrder: mySubOrder
          ? {
              id: mySubOrder._id?.toString() || mySubOrder.id,
              fulfillmentStatus: mySubOrder.fulfillmentStatus || "unfulfilled",
              deliveryStatus: mySubOrder.deliveryStatus || "pending_dispatch",
              carrier: mySubOrder.carrier || order.carrier || null,
              trackingNumber: mySubOrder.trackingNumber || order.trackingNumber || null,
              dispatchedAt: mySubOrder.dispatchedAt || null,
              sellerNetPayout: mySubOrder.sellerNetPayout || 0,
            }
          : {
              fulfillmentStatus: order.status === "shipped" || order.status === "delivered" ? order.status : "unfulfilled",
              deliveryStatus: "pending_dispatch",
              carrier: order.carrier || null,
              trackingNumber: order.trackingNumber || null,
            },
        user: {
          id: order.userId ?? null,
          name: customerName,
          email: customerEmail,
        },
        orderItems: sellerItems
          .filter((i: any) => i.orderId === order.id)
          .map((item: any) => {
            const matchedProduct = products.find((p: any) => p.id === item.productId);
            const matchedImages = productImages
              .filter((img: any) => img.productId === item.productId && !isPlayableVideoUrl(img?.url))
              .sort((a: any, b: any) => Number(Boolean(b?.primary)) - Number(Boolean(a?.primary)));
            const matchedVariant = variants.find((v: any) => v.id === item.variantId);
            const matchedVariantImgs = variantImages.filter(
              (vImg: any) => vImg.variantId === item.variantId && !isPlayableVideoUrl(vImg?.url)
            );
            const matchedColor = colors.find((c: any) => c.id === (item.colorId || matchedVariant?.colorId));
            const matchedSize = sizes.find((s: any) => s.id === (item.sizeId || matchedVariant?.sizeId));

            const imageUrl = pickValidImage([
              matchedVariant?.imageUrl,
              matchedVariantImgs[0]?.url,
              matchedImages[0]?.url,
              item.image,
              item.imageUrl,
            ]);

            return {
              ...item,
              product: {
                id: matchedProduct?.id ?? item.productId ?? null,
                slug: matchedProduct?.slug ?? null,
                title: matchedProduct?.title || item.productTitle || item.title || "Product",
                productimage: matchedImages.map((img: any) => ({ url: img.url })),
              },
              variant: {
                sku: matchedVariant?.sku || item.sku || "",
                imageUrl,
                color: matchedColor ? { name: matchedColor.name, hexCode: matchedColor.hexCode } : undefined,
                size: matchedSize ? { name: matchedSize.name } : undefined,
              },
              review: null,
            };
          }),
      };
    });

    return NextResponse.json({
      success: true,
      total,
      page,
      limit,
      data: formattedOrders,
    });
  } catch (error: any) {
    console.error("Orders GET Error:", error);
    return NextResponse.json(
      { success: false, message: "Failed to fetch orders" },
      { status: 500 }
    );
  }
}

// PATCH: SELLER INDEPENDENT FULFILLMENT (Update sub-order tracking & status)
export async function PATCH(req: NextRequest) {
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

    const body = await req.json();
    const { orderId, fulfillmentStatus, carrier, trackingNumber } = body;

    if (!orderId) {
      return NextResponse.json({ message: "orderId is required" }, { status: 400 });
    }

    const now = new Date();
    const normalizedFulfillment = String(fulfillmentStatus || "fulfilled").toLowerCase().trim();
    const isDispatched =
      normalizedFulfillment === "shipped" ||
      normalizedFulfillment === "dispatched" ||
      normalizedFulfillment === "fulfilled";
    const cleanCarrier = carrier !== undefined ? (carrier ? String(carrier).trim() : null) : undefined;
    const cleanTracking =
      trackingNumber !== undefined ? (trackingNumber ? String(trackingNumber).trim() : null) : undefined;

    // 1. Upsert / Update seller sub-order
    const subOrderSet: Record<string, any> = {
      fulfillmentStatus: normalizedFulfillment,
      deliveryStatus:
        normalizedFulfillment === "delivered"
          ? "delivered"
          : isDispatched
            ? "dispatched"
            : "pending_dispatch",
      ...(isDispatched ? { dispatchedAt: now } : {}),
      updatedAt: now,
    };
    if (cleanCarrier !== undefined) subOrderSet.carrier = cleanCarrier;
    if (cleanTracking !== undefined) subOrderSet.trackingNumber = cleanTracking;

    await db.collection("seller_orders").updateOne(
      { orderId: Number(orderId), sellerId: seller.id },
      { $set: subOrderSet },
      { upsert: true }
    );

    // 2. Update line items belonging to this seller
    const itemSet: Record<string, any> = {
      fulfillmentStatus: normalizedFulfillment,
    };
    if (cleanCarrier !== undefined) itemSet.carrier = cleanCarrier;
    if (cleanTracking !== undefined) itemSet.trackingNumber = cleanTracking;

    await db.collection("orders_item").updateMany(
      { orderId: Number(orderId), sellerId: seller.id },
      { $set: itemSet }
    );

    // 3. Persist carrier/trackingNumber on parent order (accessible to /api/front-end/orders/track) & check full fulfillment --antigravity
    const allItems = await db.collection("orders_item").find({ orderId: Number(orderId) }).toArray();
    const allFulfilled = allItems.every(
      (i: any) =>
        i.fulfillmentStatus === "shipped" ||
        i.fulfillmentStatus === "dispatched" ||
        i.fulfillmentStatus === "fulfilled" ||
        i.fulfillmentStatus === "delivered"
    );

    const parentOrderUpdate: Record<string, any> = { updatedAt: now };
    if (cleanCarrier !== undefined) parentOrderUpdate.carrier = cleanCarrier;
    if (cleanTracking !== undefined) parentOrderUpdate.trackingNumber = cleanTracking;
    if (allFulfilled) {
      parentOrderUpdate.status = normalizedFulfillment === "delivered" ? "delivered" : "shipped";
    } else if (normalizedFulfillment === "processing" || normalizedFulfillment === "confirmed") {
      parentOrderUpdate.status = normalizedFulfillment;
    }

    if (Object.keys(parentOrderUpdate).length > 1) {
      await db.collection("orders").updateOne(
        { id: Number(orderId) },
        { $set: parentOrderUpdate }
      );
    }

    // 4. Send automatic lifecycle email when transitioning to processing/shipped/delivered --antigravity
    const lifecycleStatus =
      parentOrderUpdate.status || (isDispatched ? "shipped" : null);
    if (
      lifecycleStatus &&
      ["processing", "confirmed", "shipped", "dispatched", "delivered", "completed"].includes(
        lifecycleStatus
      )
    ) {
      try {
        const parentOrder = await db.collection("orders").findOne({ id: Number(orderId) });
        if (parentOrder) {
          const customerUser = parentOrder.userId
            ? await db.collection("users").findOne(
                { id: parentOrder.userId },
                { projection: { _id: 0, id: 1, name: 1, email: 1 } }
              )
            : null;
          const customerEmail =
            parentOrder.guestEmail || customerUser?.email || parentOrder.email || null;
          const customerName =
            parentOrder.guestName ||
            [parentOrder.firstName, parentOrder.lastName].filter(Boolean).join(" ").trim() ||
            customerUser?.name ||
            "Customer";

          if (customerEmail) {
            await sendOrderLifecycleStatusEmail({
              to: customerEmail,
              order: { ...parentOrder, user: customerUser },
              customerEmail,
              customerName,
              orderNumber: parentOrder.orderNumber || null,
              orderId: parentOrder.id,
              userId: parentOrder.userId ?? null,
              status: lifecycleStatus,
              carrier: cleanCarrier ?? parentOrder.carrier ?? null,
              trackingNumber: cleanTracking ?? parentOrder.trackingNumber ?? null,
            });
          }
        }
      } catch (emailErr) {
        console.error("Failed to send seller sub-order lifecycle email:", emailErr);
      }
    }

    return NextResponse.json({
      success: true,
      message: "Sub-order fulfillment updated successfully",
      sellerOrderId: `${orderId}-${seller.id}`,
      fulfillmentStatus: normalizedFulfillment,
      carrier: cleanCarrier ?? null,
      trackingNumber: cleanTracking ?? null,
    });
  } catch (error: any) {
    console.error("Seller Order PATCH Error:", error);
    return NextResponse.json(
      { success: false, message: "Failed to update sub-order fulfillment" },
      { status: 500 }
    );
  }
}
