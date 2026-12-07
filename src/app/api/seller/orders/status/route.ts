import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/authToken";
import { connectToDatabase, mongoose } from "@/lib/mongoose";
import { sendOrderLifecycleStatusEmail } from "@/lib/helpers/guestOrderEmails";

const EMAIL_TRIGGER_STATUSES = new Set([
  "processing",
  "confirmed",
  "shipped",
  "dispatched",
  "delivered",
  "completed",
  "cancelled",
  "refunded",
]);

export async function PATCH(req: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    const roleName = (authUser.role?.name || "").toLowerCase().trim();
    if (roleName !== "seller" && roleName !== "admin") {
      return NextResponse.json({ success: false, message: "Forbidden: Seller access only" }, { status: 403 });
    }

    await connectToDatabase();
    const db = mongoose.connection.db;
    if (!db) {
      return NextResponse.json({ success: false, message: "Database connection failed" }, { status: 500 });
    }

    const body = await req.json();
    const { orderId, status, trackingNumber, carrier, note } = body;

    if (!orderId || !status) {
      return NextResponse.json(
        { success: false, message: "Both orderId and status are required" },
        { status: 400 }
      );
    }

    const normalizedStatus = String(status).toLowerCase().trim();
    const validStatuses = [
      "pending",
      "processing",
      "confirmed",
      "shipped",
      "dispatched",
      "delivered",
      "completed",
      "cancelled",
      "refunded",
    ];
    if (!validStatuses.includes(normalizedStatus)) {
      return NextResponse.json(
        { success: false, message: `Invalid status: '${status}'. Allowed: ${validStatuses.join(", ")}` },
        { status: 400 }
      );
    }

    const numericOrderId = Number(orderId);
    const orderQuery = !isNaN(numericOrderId) && String(orderId).trim() !== ""
      ? { id: numericOrderId }
      : { orderNumber: String(orderId).trim().toUpperCase() };

    const order = await db.collection("orders").findOne(orderQuery);
    if (!order) {
      return NextResponse.json({ success: false, message: "Order not found" }, { status: 404 });
    }

    const numOrderId = order.id;
    let sellerIdForSubOrder: number | null = null;

    // If seller, ensure this order contains items from their shop
    if (roleName === "seller") {
      const seller = await db.collection("sellers").findOne({ userId: authUser.id });
      if (!seller) {
        return NextResponse.json({ success: false, message: "Seller profile not found" }, { status: 404 });
      }
      sellerIdForSubOrder = seller.id;

      const sellerItem = await db.collection("orders_item").findOne({
        orderId: numOrderId,
        sellerId: seller.id,
      });

      if (!sellerItem) {
        return NextResponse.json(
          { success: false, message: "You are not authorized to manage this order" },
          { status: 403 }
        );
      }
    }

    const now = new Date();

    // Update order status, carrier, and trackingNumber in orders collection --antigravity
    const updateDoc: any = {
      status: normalizedStatus,
      updatedAt: now,
    };
    if (trackingNumber !== undefined) {
      updateDoc.trackingNumber = trackingNumber ? String(trackingNumber).trim() : null;
    }
    if (carrier !== undefined) {
      updateDoc.carrier = carrier ? String(carrier).trim() : null;
    }

    await db.collection("orders").updateOne({ id: numOrderId }, { $set: updateDoc });

    // Persist carrier/trackingNumber and fulfillment state onto seller_orders for /api/front-end/orders/track --antigravity
    const subOrderUpdate: Record<string, any> = { updatedAt: now };
    if (carrier !== undefined) {
      subOrderUpdate.carrier = updateDoc.carrier;
    }
    if (trackingNumber !== undefined) {
      subOrderUpdate.trackingNumber = updateDoc.trackingNumber;
    }
    if (normalizedStatus === "processing" || normalizedStatus === "confirmed") {
      subOrderUpdate.fulfillmentStatus = "processing";
    } else if (normalizedStatus === "shipped" || normalizedStatus === "dispatched") {
      subOrderUpdate.fulfillmentStatus = "shipped";
      subOrderUpdate.deliveryStatus = "dispatched";
      subOrderUpdate.dispatchedAt = now;
    } else if (normalizedStatus === "delivered" || normalizedStatus === "completed") {
      subOrderUpdate.fulfillmentStatus = "fulfilled";
      subOrderUpdate.deliveryStatus = "delivered";
    } else if (normalizedStatus === "cancelled" || normalizedStatus === "refunded") {
      subOrderUpdate.fulfillmentStatus = normalizedStatus;
    }

    if (sellerIdForSubOrder !== null) {
      await db.collection("seller_orders").updateOne(
        { orderId: numOrderId, sellerId: sellerIdForSubOrder },
        { $set: subOrderUpdate },
        { upsert: true }
      );
    } else {
      await db.collection("seller_orders").updateMany(
        { orderId: numOrderId },
        { $set: subOrderUpdate }
      );
    }

    // Update fulfillment on orders_item
    if (
      normalizedStatus === "shipped" ||
      normalizedStatus === "dispatched" ||
      normalizedStatus === "delivered" ||
      normalizedStatus === "completed"
    ) {
      const itemFulfillment =
        normalizedStatus === "delivered" || normalizedStatus === "completed" ? "fulfilled" : "shipped";
      const itemUpdate: any = {
        fulfillmentStatus: itemFulfillment,
        updatedAt: now,
      };
      if (trackingNumber !== undefined && trackingNumber) {
        itemUpdate.trackingNumber = String(trackingNumber).trim();
      }
      if (carrier !== undefined && carrier) {
        itemUpdate.carrier = String(carrier).trim();
      }
      const itemFilter =
        sellerIdForSubOrder !== null
          ? { orderId: numOrderId, sellerId: sellerIdForSubOrder }
          : { orderId: numOrderId };
      await db.collection("orders_item").updateMany(itemFilter, { $set: itemUpdate });
    }

    const effectiveCarrier =
      updateDoc.carrier !== undefined ? updateDoc.carrier : order.carrier || null;
    const effectiveTracking =
      updateDoc.trackingNumber !== undefined ? updateDoc.trackingNumber : order.trackingNumber || null;

    // Safely resolve guest or registered customer email and send lifecycle update email --antigravity
    if (EMAIL_TRIGGER_STATUSES.has(normalizedStatus)) {
      try {
        const customerUser = order.userId
          ? await db.collection("users").findOne(
              { id: order.userId },
              { projection: { _id: 0, id: 1, name: 1, email: 1 } }
            )
          : null;
        const customerEmail = order.guestEmail || customerUser?.email || order.email || null;
        const customerName =
          order.guestName ||
          [order.firstName, order.lastName].filter(Boolean).join(" ").trim() ||
          customerUser?.name ||
          "Customer";

        if (customerEmail) {
          await sendOrderLifecycleStatusEmail({
            to: customerEmail,
            order: { ...order, user: customerUser },
            customerEmail,
            customerName,
            orderNumber: order.orderNumber || null,
            orderId: order.id,
            userId: order.userId ?? null,
            status: normalizedStatus,
            carrier: effectiveCarrier,
            trackingNumber: effectiveTracking,
            note: note || null,
          });
        }
      } catch (emailErr) {
        console.error("Failed to send order lifecycle notification email (seller):", emailErr);
      }
    }

    return NextResponse.json({
      success: true,
      message: `Order ${order.orderNumber || `#${numOrderId}`} status updated to ${normalizedStatus.toUpperCase()}`,
      status: normalizedStatus,
      carrier: effectiveCarrier,
      trackingNumber: effectiveTracking,
    });
  } catch (error: any) {
    console.error("Seller order status update error:", error);
    return NextResponse.json(
      { success: false, message: error?.message || "Failed to update order status" },
      { status: 500 }
    );
  }
}
