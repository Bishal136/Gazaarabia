import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { checkAuth } from "@/lib/authToken";
import { connectToDatabase, mongoose } from "@/lib/mongoose";
import { sendOrderLifecycleStatusEmail } from "@/lib/helpers/guestOrderEmails";

const prisma: any = new PrismaClient();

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

// UPDATE ORDER STATUS (Admin only) — supports PATCH & POST and guest orders with userId: null --antigravity
async function handleOrderUpdate(req: NextRequest) {
  const userId = await checkAuth(req);
  if (!userId) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }

  try {
    // Check if user is admin
    const user = await prisma.users.findUnique({
      where: { id: Number(userId) },
      include: { role: true },
    });

    if (!user || user.role?.name?.toLowerCase() !== "admin") {
      return NextResponse.json({ message: "Forbidden: Admin only" }, { status: 403 });
    }

    const { orderId, status, trackingNumber, carrier, note } = await req.json();

    if (!orderId || !status) {
      return NextResponse.json({ message: "orderId and status required" }, { status: 400 });
    }

    const normalizedStatus = String(status).toLowerCase().trim();

    await connectToDatabase();
    const db = mongoose.connection.db;
    if (!db) {
      return NextResponse.json({ message: "Database connection failed" }, { status: 500 });
    }

    // Support lookup by numeric internal ID or public orderNumber (GA-XXXX-XXXX) --antigravity
    const numericOrderId = Number(orderId);
    const orderQuery = !isNaN(numericOrderId) && String(orderId).trim() !== ""
      ? { id: numericOrderId }
      : { orderNumber: String(orderId).trim().toUpperCase() };

    const order = await db.collection("orders").findOne(orderQuery);

    if (!order) {
      return NextResponse.json({ message: "Order not found" }, { status: 404 });
    }

    // Preserve existing carrier/trackingNumber when omitted on subsequent transitions (e.g. shipped -> delivered) --antigravity
    const updateDoc: Record<string, any> = {
      status: normalizedStatus,
      updatedAt: new Date(),
    };
    if (trackingNumber !== undefined) {
      updateDoc.trackingNumber = trackingNumber ? String(trackingNumber).trim() : null;
    }
    if (carrier !== undefined) {
      updateDoc.carrier = carrier ? String(carrier).trim() : null;
    }

    await db.collection("orders").updateOne({ id: order.id }, { $set: updateDoc });

    // Keep seller_orders tracking/carrier in sync when updated by admin --antigravity
    if (carrier !== undefined || trackingNumber !== undefined) {
      const subOrderUpdate: Record<string, any> = { updatedAt: new Date() };
      if (carrier !== undefined) subOrderUpdate.carrier = updateDoc.carrier;
      if (trackingNumber !== undefined) subOrderUpdate.trackingNumber = updateDoc.trackingNumber;
      if (normalizedStatus === "shipped" || normalizedStatus === "dispatched") {
        subOrderUpdate.fulfillmentStatus = "shipped";
        subOrderUpdate.deliveryStatus = "dispatched";
        subOrderUpdate.dispatchedAt = new Date();
      } else if (normalizedStatus === "delivered" || normalizedStatus === "completed") {
        subOrderUpdate.fulfillmentStatus = "fulfilled";
        subOrderUpdate.deliveryStatus = "delivered";
      }
      await db.collection("seller_orders").updateMany(
        { orderId: order.id },
        { $set: subOrderUpdate }
      );
    }

    const updatedOrderDoc = await db.collection("orders").findOne({ id: order.id });
    const customerUser = updatedOrderDoc?.userId
      ? await db.collection("users").findOne(
          { id: updatedOrderDoc.userId },
          { projection: { _id: 0, id: 1, name: 1, email: 1 } }
        )
      : null;

    const updatedOrder = {
      ...updatedOrderDoc,
      user: customerUser || null,
    };

    // Safely resolve customer email (supports userId: null guest orders) & send lifecycle update email --antigravity
    if (EMAIL_TRIGGER_STATUSES.has(normalizedStatus)) {
      try {
        const customerEmail =
          updatedOrder.guestEmail || customerUser?.email || updatedOrder.email || null;
        const customerName =
          updatedOrder.guestName ||
          [updatedOrder.firstName, updatedOrder.lastName].filter(Boolean).join(" ").trim() ||
          customerUser?.name ||
          "Customer";

        if (customerEmail) {
          await sendOrderLifecycleStatusEmail({
            to: customerEmail,
            order: updatedOrder,
            customerEmail,
            customerName,
            orderNumber: updatedOrder.orderNumber || null,
            orderId: updatedOrder.id,
            userId: updatedOrder.userId ?? null,
            status: normalizedStatus,
            carrier: updatedOrder.carrier || null,
            trackingNumber: updatedOrder.trackingNumber || null,
            note: note || null,
          });
        }
      } catch (emailErr) {
        console.error("Failed to send order lifecycle email (admin update):", emailErr);
      }
    }

    return NextResponse.json({
      success: true,
      message: `Order status updated to ${normalizedStatus}`,
      order: updatedOrder,
    });
  } catch (error: any) {
    console.error("Order update error:", error);
    return NextResponse.json({ message: "Server error" }, { status: 500 });
  }
}

export const PATCH = handleOrderUpdate;
export const POST = handleOrderUpdate;
