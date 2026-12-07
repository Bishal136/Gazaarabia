import { NextRequest, NextResponse } from "next/server";
import { generateCustomerInvoice } from "@/lib/utils/generateCustomerInvoice";
import { sendSubscribeConfirmationEmail } from "@/lib/helpers/emailHelper";
import { getAmbassadorForProduct } from "@/lib/helpers/ambassador";
import { prisma as rawPrisma } from "@/lib/prisma";
import { stripe } from "@/lib/stripe";
import { validateStockInTransaction, commitStockReservation } from "@/lib/helpers/stockHelper";
import { computeCouponDiscount } from "@/lib/helpers/couponDiscount";
import { pushExternalItemsForOrder } from "@/lib/orderPush";
import { deriveVerifiedOrderStatus } from "@/lib/payments/verifyPaymentStatus";
import { getAuthenticatedUser } from "@/lib/authToken";
import { connectToDatabase, mongoose } from "@/lib/mongoose";
import { ledgerService } from "@/lib/services/ledgerService";
import { rateLimit, rateLimitResponse, getClientIp } from "@/lib/rateLimit";
import { calculateShipping, roundCurrency } from "@/lib/utils/shipping";
import { generateUniqueGuestOrderNumber } from "@/lib/helpers/guestOrderId";
import {
  sendGuestOrderConfirmationEmail,
  type GuestOrderEmailItem,
} from "@/lib/helpers/guestOrderEmails";

const prisma: any = rawPrisma;

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_ALLOWED_REGEX = /^[+\d\s\-()]+$/;
const UK_POSTCODE_REGEX = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;
const UK_COUNTRY_NAMES = new Set([
  "uk",
  "united kingdom",
  "gb",
  "great britain",
  "england",
  "scotland",
  "wales",
  "northern ireland",
]);
const ALLOWED_PAYMENT_METHODS = new Set(["stripe", "paypal", "cod", "cash on delivery"]);

function formatOrderResponsePayload(order: any, invoiceUrl?: string | null) {
  return {
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      totalAmount: Number(order.totalAmount ?? 0),
      subtotal: Number(order.subtotal ?? order.itemsTotal ?? 0),
      shippingCost: Number(order.shippingCost ?? 0),
      discountTotal: Number(order.discountTotal ?? 0),
      charityAmount: Number(order.charityAmount ?? 0),
      guestEmail: order.guestEmail ?? null,
    },
    invoiceUrl: invoiceUrl ?? order.invoiceUrl ?? null,
  };
}

/**
 * @route POST /api/front-end/guest-checkout
 * @desc True account-free guest checkout with server-computed pricing/shipping,
 *       rate limiting, idempotency, UK GDPR opt-in, and GA-XXXX-XXXX Order ID --antigravity
 */
export async function POST(req: NextRequest) {
  try {
    // 1. Rate limit: 8 requests / 15 min per IP --antigravity
    const rl = await rateLimit(req, {
      windowMs: 15 * 60 * 1000,
      maxRequests: 8,
      keyGenerator: (r) => `guest_checkout:${getClientIp(r)}`,
    });
    if (!rl.allowed) {
      return rateLimitResponse(rl.resetTime);
    }

    // 2. Block non-customer authenticated roles (Admin/Seller/Affiliate)
    const authUser = await getAuthenticatedUser(req);
    if (authUser) {
      const roleName = (authUser.role?.name || "").toLowerCase().trim();
      if (roleName && roleName !== "customer") {
        return NextResponse.json(
          {
            success: false,
            message:
              "Only standard customer accounts can place orders. Management and vendor accounts cannot make purchases.",
          },
          { status: 403 }
        );
      }
    }

    const body = await req.json();
    const { address, orderItems, payment, coupon, charity, referral } = body || {};

    // 3. Idempotency check (header or transactionId) --antigravity
    const rawHeaderKey =
      req.headers.get("idempotency-key") ||
      req.headers.get("x-idempotency-key") ||
      body?.idempotencyKey;
    const headerIdempotencyKey =
      typeof rawHeaderKey === "string" ? rawHeaderKey.trim().slice(0, 128) : "";
    const rawTransactionId =
      typeof payment?.transactionId === "string" ? payment.transactionId.trim() : "";
    const effectiveIdempotencyKey =
      headerIdempotencyKey || (rawTransactionId ? `tx:${rawTransactionId}` : "");

    await connectToDatabase();
    const db = mongoose.connection.db;
    if (!db) {
      return NextResponse.json(
        { success: false, message: "Database connection unavailable." },
        { status: 500 }
      );
    }

    if (effectiveIdempotencyKey || rawTransactionId) {
      const orClauses: any[] = [];
      if (effectiveIdempotencyKey) {
        orClauses.push({ idempotencyKey: effectiveIdempotencyKey });
      }
      if (rawTransactionId) {
        orClauses.push({ transactionId: rawTransactionId });
      }

      const existingOrder = await db.collection("orders").findOne({ $or: orClauses });
      if (existingOrder) {
        return NextResponse.json(
          {
            success: true,
            idempotent: true,
            message: "Order received successfully",
            data: formatOrderResponsePayload(existingOrder, existingOrder.invoiceUrl),
          },
          { status: 200 }
        );
      }
    }

    // 4. Strict server-side delivery & contact validation (GC-05) --antigravity
    if (!address || typeof address !== "object" || !Array.isArray(orderItems) || orderItems.length === 0) {
      return NextResponse.json(
        { success: false, message: "Missing required delivery details or order items." },
        { status: 400 }
      );
    }

    const email = String(address.email || "").trim().toLowerCase();
    const phone = String(address.phone || "").trim();
    const firstName = String(address.firstName || "").trim();
    const lastName = String(address.lastName || "").trim();
    const company = address.company ? String(address.company).trim().slice(0, 100) : null;
    const address1 = String(address.address1 || "").trim();
    const address2 = address.address2 ? String(address.address2).trim().slice(0, 200) : null;
    const city = String(address.city || "").trim();
    const country = String(address.country || "").trim();
    const postalCode = String(address.postalCode || "").trim().toUpperCase();
    const deliveryNotesRaw = String(body?.deliveryNotes ?? address.deliveryNotes ?? "").trim();
    const marketingOptIn = Boolean(body?.marketingOptIn ?? address.marketingOptIn ?? false) === true;

    const validationErrors: string[] = [];

    if (!email || !EMAIL_REGEX.test(email)) {
      validationErrors.push("A valid email address is required.");
    }

    const phoneDigits = phone.replace(/\D/g, "");
    if (!phone || !PHONE_ALLOWED_REGEX.test(phone) || phoneDigits.length < 8 || phoneDigits.length > 16) {
      validationErrors.push("A valid contact phone number (8-16 digits) is required.");
    }

    if (firstName.length < 2) {
      validationErrors.push("First name must be at least 2 characters.");
    }

    if (lastName.length < 1) {
      validationErrors.push("Last name is required.");
    }

    if (address1.length < 4) {
      validationErrors.push("Street address must be at least 4 characters.");
    }

    if (city.length < 2) {
      validationErrors.push("City is required (minimum 2 characters).");
    }

    if (!country || country.length < 2) {
      validationErrors.push("Country is required.");
    }

    if (!postalCode) {
      validationErrors.push("Postal code is required.");
    } else if (UK_COUNTRY_NAMES.has(country.toLowerCase()) && !UK_POSTCODE_REGEX.test(postalCode)) {
      validationErrors.push("Please enter a valid UK postcode (e.g. E1 6RF or SW1A 1AA).");
    }

    if (deliveryNotesRaw.length > 250) {
      validationErrors.push("Delivery notes must be 250 characters or fewer.");
    }

    const rawPaymentMethod = String(payment?.paymentMethod || "").toLowerCase().trim();
    if (!rawPaymentMethod || !ALLOWED_PAYMENT_METHODS.has(rawPaymentMethod)) {
      validationErrors.push("A valid payment method (stripe, paypal, or cod) is required.");
    }

    if (validationErrors.length > 0) {
      return NextResponse.json(
        {
          success: false,
          message: validationErrors[0],
          errors: validationErrors,
        },
        { status: 400 }
      );
    }

    const paymentMethod = rawPaymentMethod === "cash on delivery" ? "cod" : rawPaymentMethod;
    const deliveryNotes = deliveryNotesRaw || null;

    // 5. Server-side authoritative product & variant price resolution (GC-06) --antigravity
    const resolvedItems: Array<{
      productId: number;
      variantId: number;
      colorId: number | null;
      sizeId: number | null;
      quantity: number;
      unitPrice: number;
      subtotal: number;
      product: any;
      colorName: string | null;
      sizeName: string | null;
    }> = [];

    for (const rawItem of orderItems) {
      const variantId = Number(rawItem?.variantId);
      const quantity = Number(rawItem?.quantity);

      if (!Number.isInteger(variantId) || variantId <= 0 || !Number.isInteger(quantity) || quantity < 1) {
        return NextResponse.json(
          { success: false, message: "Each order item must include a valid variantId and quantity." },
          { status: 400 }
        );
      }

      const dbVariant = await prisma.productvariant.findUnique({
        where: { id: variantId },
      });

      if (!dbVariant) {
        return NextResponse.json(
          { success: false, message: `Variant ${variantId} not found.` },
          { status: 400 }
        );
      }

      const productId = Number(dbVariant.productId || rawItem.productId);
      const dbProduct = await prisma.products.findUnique({
        where: { id: productId },
        include: {
          seller: true,
          categories: true,
          subcategories: true,
        },
      });

      if (!dbProduct) {
        return NextResponse.json(
          { success: false, message: `Product ${productId} not found.` },
          { status: 400 }
        );
      }

      // Compute authoritative price from DB (never trust client item.price or item.subtotal)
      let unitPrice = Number(dbVariant.price || 0);
      const sellingPrice = Number(dbProduct.sellingPrice || 0);
      const discountPrice = Number(dbProduct.discountPrice || 0);
      const hasActiveProductDiscount = discountPrice > 0 && discountPrice < sellingPrice;

      if (unitPrice <= 0) {
        unitPrice = hasActiveProductDiscount ? discountPrice : sellingPrice;
      } else if (hasActiveProductDiscount && Math.abs(unitPrice - sellingPrice) < 0.01) {
        unitPrice = discountPrice;
      }

      unitPrice = roundCurrency(unitPrice);
      const itemSubtotal = roundCurrency(unitPrice * quantity);

      const resolvedColorId = dbVariant.colorId ?? rawItem.colorId ?? null;
      const resolvedSizeId = dbVariant.sizeId ?? rawItem.sizeId ?? null;

      let colorName: string | null = null;
      let sizeName: string | null = null;
      if (resolvedColorId) {
        const cDoc = await db.collection("colors").findOne({ id: Number(resolvedColorId) }, { projection: { name: 1 } });
        colorName = cDoc?.name || null;
      }
      if (resolvedSizeId) {
        const sDoc = await db.collection("sizes").findOne({ id: Number(resolvedSizeId) }, { projection: { name: 1 } });
        sizeName = sDoc?.name || null;
      }

      resolvedItems.push({
        productId,
        variantId,
        colorId: resolvedColorId ? Number(resolvedColorId) : null,
        sizeId: resolvedSizeId ? Number(resolvedSizeId) : null,
        quantity,
        unitPrice,
        subtotal: itemSubtotal,
        product: dbProduct,
        colorName,
        sizeName,
      });
    }

    const calculatedItemsTotal = roundCurrency(
      resolvedItems.reduce((sum, item) => sum + item.subtotal, 0)
    );

    // 6. Validate coupon server-side --antigravity
    let couponData: any = null;
    if (coupon?.code) {
      const normalizedCode = String(coupon.code).trim();
      couponData = await prisma.coupon.findUnique({
        where: { code: normalizedCode },
      });

      if (!couponData || !couponData.isActive) {
        return NextResponse.json(
          { success: false, message: "Invalid or inactive coupon." },
          { status: 400 }
        );
      }

      if (couponData.expiresAt && new Date(couponData.expiresAt) < new Date()) {
        return NextResponse.json(
          { success: false, message: "This coupon has expired." },
          { status: 400 }
        );
      }

      if (couponData.maxUsage != null && couponData.usageCount >= couponData.maxUsage) {
        return NextResponse.json(
          { success: false, message: "This coupon has reached its maximum usage limit." },
          { status: 400 }
        );
      }
    }

    // 7. Compute referral discount strictly server-side (never trust client referral.discount) --antigravity
    let referralAffiliate: any = null;
    let referralAffiliateDiscount = 0;
    if (referral?.affiliateId) {
      referralAffiliate = await prisma.affiliate.findUnique({
        where: { id: Number(referral.affiliateId) },
        select: { id: true, shareCommission: true, isActive: true },
      });

      if (referralAffiliate && referralAffiliate.isActive !== false) {
        referralAffiliateDiscount = roundCurrency(
          (calculatedItemsTotal * Number(referralAffiliate.shareCommission || 0)) / 100
        );
      } else {
        referralAffiliate = null;
      }
    }

    const couponDiscount = roundCurrency(computeCouponDiscount(couponData, calculatedItemsTotal));

    // Apply ONLY the higher discount between coupon and referral
    let finalDiscountTotal = 0;
    let discountSource: "coupon" | "referral" | null = null;
    let finalAffiliateId: number | null = null;

    if (couponData && referralAffiliate) {
      if (couponDiscount >= referralAffiliateDiscount) {
        finalDiscountTotal = couponDiscount;
        discountSource = "coupon";
        finalAffiliateId = couponData.affiliateId || null;
      } else {
        finalDiscountTotal = referralAffiliateDiscount;
        discountSource = "referral";
        finalAffiliateId = referralAffiliate.id;
      }
    } else if (couponData) {
      finalDiscountTotal = couponDiscount;
      discountSource = "coupon";
      finalAffiliateId = couponData.affiliateId || null;
    } else if (referralAffiliate) {
      finalDiscountTotal = referralAffiliateDiscount;
      discountSource = "referral";
      finalAffiliateId = referralAffiliate.id;
    }

    // 8. Compute authoritative shipping & grand total server-side (GC-06) --antigravity
    const subtotalAfterDiscount = roundCurrency(
      Math.max(0, calculatedItemsTotal - finalDiscountTotal)
    );
    const shippingCalc = calculateShipping(subtotalAfterDiscount, country);
    const shippingFee = roundCurrency(shippingCalc.fee);
    const rawCharityAmount = Number(charity?.amount || 0);
    const charityAmount =
      Number.isFinite(rawCharityAmount) && rawCharityAmount > 0
        ? roundCurrency(rawCharityAmount)
        : 0;

    const serverTotalAmount = roundCurrency(
      subtotalAfterDiscount + shippingFee + charityAmount
    );

    // 9. Verify Stripe PaymentIntent amount if paid via Stripe --antigravity
    if (paymentMethod === "stripe" && rawTransactionId) {
      try {
        const pi = await stripe.paymentIntents.retrieve(rawTransactionId);
        const expectedPence = Math.round(serverTotalAmount * 100);
        if (pi.status === "succeeded" && pi.amount < expectedPence - 1) {
          return NextResponse.json(
            {
              success: false,
              message: "Payment amount does not match server-calculated order total.",
            },
            { status: 400 }
          );
        }
      } catch (stripeErr) {
        console.warn("Stripe PaymentIntent pre-check warning:", stripeErr);
      }
    }

    // 10. Affiliate earning calculation (using server totals)
    const affiliateId = finalAffiliateId;
    let affiliateCommission: number | null = null;
    let affiliateEarning: number | null = null;

    if (affiliateId) {
      const affiliateInfo = await prisma.affiliate.findUnique({
        where: { id: affiliateId },
        select: { baseCommission: true },
      });

      affiliateCommission = affiliateInfo?.baseCommission ?? 0;
      const earningBeforeDiscount = (calculatedItemsTotal * affiliateCommission) / 100;
      const earningAfterDiscount = earningBeforeDiscount - finalDiscountTotal;
      affiliateEarning = Number(Math.max(earningAfterDiscount, 0).toFixed(2));
    }

    // 11. Platform / Seller / Ambassador per-item commission calculations
    const platform = await prisma.platformSettings.findFirst();
    const platformCommission = platform?.defaultCommissionValue || 0;

    const orderItemsWithSeller = [];
    for (const item of resolvedItems) {
      const product = item.product;
      const ambassadorInfo: any = await getAmbassadorForProduct(item.productId);

      const sellerCommission = product?.seller?.commissionValue || 0;
      const productCommission = product?.commissionValue || 0;

      let categoryCommission = 0;
      if (product.categoryId) {
        const cat = await prisma.categoryCommission.findUnique({
          where: { categoryId: product.categoryId },
        });

        if (cat && cat.isActive) {
          categoryCommission = cat.commission;
        } else if (product.subcategoryId) {
          const sub = await prisma.subcategoryCommission.findUnique({
            where: { subcategoryId: product.subcategoryId },
          });
          if (sub && sub.isActive) {
            categoryCommission = sub.commission;
          }
        }
      }

      const totalPercent =
        sellerCommission + productCommission + categoryCommission + platformCommission;
      const commissionAmount = Number(((item.subtotal * totalPercent) / 100).toFixed(2));
      const sellerEarning = Number((item.subtotal - commissionAmount).toFixed(2));
      const payoutDays = product?.seller?.payoutDays || 30;
      const payoutEligibleAt = new Date();
      payoutEligibleAt.setDate(payoutEligibleAt.getDate() + payoutDays);

      let ambassadorEarning: number | null = null;
      if (ambassadorInfo?.isAmbassadorProduct) {
        ambassadorEarning = Number(
          ((item.subtotal * ambassadorInfo.commissionPercent) / 100).toFixed(2)
        );
      }

      let affiliateItemEarning: number | null = null;
      if (affiliateId && affiliateCommission && calculatedItemsTotal > 0) {
        const proportion = item.subtotal / calculatedItemsTotal;
        const earningBeforeDiscount = (calculatedItemsTotal * affiliateCommission) / 100;
        const earningAfterDiscount = earningBeforeDiscount - finalDiscountTotal;
        affiliateItemEarning = Number(
          Math.max(earningAfterDiscount * proportion, 0).toFixed(2)
        );
      }

      orderItemsWithSeller.push({
        productId: item.productId,
        variantId: item.variantId,
        colorId: item.colorId,
        sizeId: item.sizeId,
        quantity: item.quantity,
        price: item.unitPrice,
        subtotal: item.subtotal,

        sellerId: product?.sellerId || 1,
        commissionType: "percentage",
        commissionValue: totalPercent,
        commissionAmount,
        sellerEarning,
        payoutDays,
        payoutEligibleAt,

        affiliateEarning: affiliateItemEarning,

        ambassadorId: ambassadorInfo?.ambassadorId || null,
        ambassadorCommission: ambassadorInfo?.commissionPercent || 0,
        ambassadorEarning,
        ambassadorPaid: false,
      });
    }

    const firstItemWithAmbassador = orderItemsWithSeller.find((i) => i.ambassadorId);
    const ambassadorIdForOrder = firstItemWithAmbassador?.ambassadorId || null;

    // 12. Atomic stock validation
    try {
      await validateStockInTransaction(
        resolvedItems.map((item) => ({
          variantId: item.variantId,
          quantity: item.quantity,
        }))
      );
    } catch (stockError: any) {
      return NextResponse.json(
        {
          success: false,
          message: stockError.message || "Insufficient stock for one or more items",
        },
        { status: 400 }
      );
    }

    // 13. Create true account-free guest order (GC-02: NO users creation, NO roleId fallback) --antigravity
    const verifiedStatus = await deriveVerifiedOrderStatus({
      paymentMethod,
      transactionId: rawTransactionId || null,
    });
    const orderNumber = await generateUniqueGuestOrderNumber(db);
    const guestName = `${firstName} ${lastName}`.trim();

    const orderData: Record<string, any> = {
      userId: null,
      isGuestOrder: true,
      orderNumber,
      guestEmail: email,
      guestPhone: phone,
      guestName,
      deliveryNotes,

      // Server-computed Payment Info
      totalAmount: serverTotalAmount,
      itemsTotal: calculatedItemsTotal,
      subtotal: calculatedItemsTotal,
      shippingCost: shippingFee,
      paymentMethod,
      transactionId: rawTransactionId || null,
      status: verifiedStatus,
      paymentResponse: payment?.paymentResponse || null,

      // Delivery Address Snapshot (stored directly on order)
      addressId: null,
      firstName,
      lastName,
      company,
      address1,
      address2,
      city,
      country,
      postalCode,
      phone,

      // Coupon & Affiliate Info
      couponId: couponData?.id || null,
      couponCode: couponData?.code || null,
      discountTotal: finalDiscountTotal,
      couponDiscount: discountSource === "coupon" ? finalDiscountTotal : 0,
      referralDiscount: discountSource === "referral" ? finalDiscountTotal : 0,
      affiliateId: finalAffiliateId,
      affiliateCommission,
      affiliateEarning,

      // Ambassador & Charity
      ambassadorId: ambassadorIdForOrder,
      ambassadorPaid: false,
      charityAmount,

      orderItems: {
        create: orderItemsWithSeller,
      },
    };

    // Only set idempotencyKey when provided (keeps sparse unique index clean)
    if (effectiveIdempotencyKey) {
      orderData.idempotencyKey = effectiveIdempotencyKey;
    }

    let newOrder: any;
    try {
      newOrder = await prisma.orders.create({
        data: orderData,
        include: { orderItems: true },
      });
    } catch (createErr: any) {
      // Handle concurrent idempotency race cleanly
      if (createErr?.code === 11000 && effectiveIdempotencyKey) {
        const dupOrder = await db
          .collection("orders")
          .findOne({ idempotencyKey: effectiveIdempotencyKey });
        if (dupOrder) {
          return NextResponse.json(
            {
              success: true,
              idempotent: true,
              message: "Order received successfully",
              data: formatOrderResponsePayload(dupOrder, dupOrder.invoiceUrl),
            },
            { status: 200 }
          );
        }
      }
      throw createErr;
    }

    // 14. Update Stripe PaymentIntent metadata (guest-safe, no userId crash) --antigravity
    if (paymentMethod === "stripe" && rawTransactionId) {
      try {
        await stripe.paymentIntents.update(rawTransactionId, {
          metadata: {
            orderId: newOrder.id.toString(),
            orderNumber,
            isGuestOrder: "true",
          },
        });
      } catch (metaErr) {
        console.warn("Stripe metadata update warning:", metaErr);
      }
    }

    // 15. Partition sub-orders per seller, commit stock reservation & write financial ledger
    try {
      if (newOrder.orderItems && newOrder.orderItems.length > 0) {
        const sellerGroups = new Map<number, any[]>();
        for (const item of newOrder.orderItems) {
          const sId = item.sellerId;
          const list = sellerGroups.get(sId) || [];
          list.push(item);
          sellerGroups.set(sId, list);
        }

        const sellerSubOrders = [];
        const sellerEarningsList: Array<{ sellerId: number; earning: number }> = [];

        for (const [sellerId, items] of sellerGroups.entries()) {
          const sellerSubtotal = items.reduce(
            (sum, i) => sum + (i.subtotal || i.price * i.quantity),
            0
          );
          const sellerCommission = items.reduce(
            (sum, i) => sum + (i.commissionAmount || 0),
            0
          );
          const sellerNet = items.reduce((sum, i) => sum + (i.sellerEarning || 0), 0);

          sellerEarningsList.push({ sellerId, earning: sellerNet });

          sellerSubOrders.push({
            orderId: newOrder.id,
            orderNumber,
            sellerId,
            items: items.map((i) => ({
              orderItemId: i.id,
              productId: i.productId,
              variantId: i.variantId,
              quantity: i.quantity,
              price: i.price,
              subtotal: i.subtotal,
              sellerEarning: i.sellerEarning,
            })),
            subtotal: sellerSubtotal,
            commissionTotal: sellerCommission,
            sellerNetPayout: sellerNet,
            fulfillmentStatus: "unfulfilled",
            deliveryStatus: "pending_dispatch",
            carrier: null,
            trackingNumber: null,
            dispatchedAt: null,
            deliveredAt: null,
            createdAt: new Date(),
          });
        }

        if (sellerSubOrders.length > 0) {
          await db.collection("seller_orders").insertMany(sellerSubOrders);
        }

        const sessionKey = rawTransactionId || `order_${newOrder.id}`;
        await commitStockReservation(sessionKey);

        await ledgerService.recordOrderCapture({
          orderId: newOrder.id,
          transactionId: rawTransactionId || `tx_${newOrder.id}`,
          totalAmount: serverTotalAmount,
          itemsTotal: calculatedItemsTotal,
          shippingCost: shippingFee,
          sellerEarnings: sellerEarningsList,
          platformCommission,
          discountTotal: finalDiscountTotal,
          discountFundedBy: couponData?.fundedBy || "PLATFORM",
          charityAmount,
        });
      }
    } catch (subOrderErr) {
      console.warn("Sub-order / ledger recording warning:", subOrderErr);
    }

    // 16. Charity donation record
    if (charityAmount > 0) {
      try {
        const donationRecord = await prisma.charityDonations.create({
          data: {
            name: charity?.anonymous ? null : charity?.name || guestName,
            email,
            amount: charityAmount,
            anonymous: Boolean(charity?.anonymous),
            transactionId: rawTransactionId || null,
            paymentMethod,
            paymentStatus: verifiedStatus,
            orderId: newOrder.id,
          },
        });

        await prisma.orders.update({
          where: { id: newOrder.id },
          data: { charityDonationId: donationRecord.id },
        });
      } catch (charityErr) {
        console.warn("Charity donation recording warning:", charityErr);
      }
    }

    // 17. Generate Customer Invoice PDF
    let invoice: { invoiceNumber?: string; invoiceUrl?: string } | null = null;
    try {
      invoice = await generateCustomerInvoice(newOrder.id);
    } catch (invoiceErr) {
      console.warn("Invoice PDF generation warning:", invoiceErr);
    }

    // 18. Increment coupon usage
    if (couponData) {
      await prisma.coupon.update({
        where: { id: couponData.id },
        data: { usageCount: { increment: 1 } },
      });
    }

    // 19. Send branded "Order Received" email (non-blocking catch) --antigravity
    const emailItems: GuestOrderEmailItem[] = resolvedItems.map((item) => ({
      title: item.product?.title || "Gazaarabia Piece",
      quantity: item.quantity,
      price: item.unitPrice,
      subtotal: item.subtotal,
      size: item.sizeName,
      color: item.colorName,
    }));

    const formattedAddress = [address1, address2, city, postalCode, country]
      .filter(Boolean)
      .join(", ");

    void sendGuestOrderConfirmationEmail({
      to: email,
      customerName: guestName,
      orderNumber,
      orderId: newOrder.id,
      items: emailItems,
      subtotal: calculatedItemsTotal,
      shippingCost: shippingFee,
      discountTotal: finalDiscountTotal,
      charityAmount,
      totalAmount: serverTotalAmount,
      paymentMethod,
      deliveryAddress: formattedAddress,
      deliveryNotes,
      invoiceNumber: invoice?.invoiceNumber || null,
      invoiceUrl: invoice?.invoiceUrl || null,
    }).catch((emailErr) => {
      console.warn("Guest order confirmation email warning:", emailErr);
    });

    // 20. UK GDPR marketing opt-in (GC-07: ONLY subscribe when explicitly ticked) --antigravity
    if (marketingOptIn === true) {
      try {
        const subscriberExists = await prisma.subscriber.findUnique({
          where: { email },
        });

        if (!subscriberExists) {
          const newSubscriber = await prisma.subscriber.create({
            data: {
              email,
              name: guestName,
              phone,
              isActive: true,
            },
          });

          void sendSubscribeConfirmationEmail({
            to: newSubscriber.email,
            name: newSubscriber.name || undefined,
          }).catch((subEmailErr) => {
            console.warn("Subscriber confirmation email warning:", subEmailErr);
          });
        } else {
          await prisma.subscriber.update({
            where: { email },
            data: {
              name: guestName,
              phone,
              isActive: true,
            },
          });
        }
      } catch (subErr) {
        console.warn("Marketing opt-in subscriber warning:", subErr);
      }
    }

    // 21. Forward external-store items for non-Stripe, server-verified paid orders
    if (verifiedStatus === "paid" && paymentMethod !== "stripe") {
      void pushExternalItemsForOrder(newOrder.id).catch((e) =>
        console.error("External store push failed (cron will retry):", (e as Error).message)
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: "Order received successfully",
        data: formatOrderResponsePayload(newOrder, invoice?.invoiceUrl || null),
      },
      { status: 201 }
    );
  } catch (err: any) {
    console.error("Guest Checkout Error:", err);
    return NextResponse.json(
      { success: false, message: "Failed to process guest checkout." },
      { status: 500 }
    );
  }
}
