import { NextRequest, NextResponse } from "next/server";
import { PrismaClient } from "@prisma/client";
import { getAuthenticatedUser } from "@/lib/authToken"; // JWT + role verification --antigravity

const prisma: any = new PrismaClient();

/**
 * @route GET /api/front-end/orders/[id]
 * @desc Get single order by ID for authenticated owner (or admin); guest ?userId= bypass removed (GC-01) --antigravity
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const orderId = Number(id);
    if (isNaN(orderId)) {
      return NextResponse.json({ success: false, message: "Invalid order ID" }, { status: 400 });
    }

    // Require valid authenticated session (GC-01: no ?userId= IDOR bypass) --antigravity
    const authUser = await getAuthenticatedUser(req);
    if (!authUser) {
      return NextResponse.json({ success: false, message: "Unauthorized" }, { status: 401 });
    }

    //  Fetch order with products and variants
    const order = await prisma.orders.findUnique({
      where: { id: orderId },
      include: {
        orderItems: {
          include: {
            product: {
              include: {
                productimage: true,
                productvariant: {
                  include: {
                    color: true,
                    size: true,
                    variantImages: true,
                  },
                },
              },
            },
            returnRequests: {
              include: {
                reason: true,
              },
            },
          },
        },
      },
    });

    if (!order) {
      return NextResponse.json(
        { success: false, message: "Order not found" },
        { status: 404 }
      );
    }

    // Ensure authenticated user owns this order (or is admin) --antigravity
    const isAdmin = (authUser.role?.name || "").toLowerCase().trim() === "admin";
    if (!isAdmin && (order.userId == null || Number(order.userId) !== Number(authUser.id))) {
      return NextResponse.json({ success: false, message: "Forbidden" }, { status: 403 });
    }

    // Enrich orderItems with selected variant details
    const enrichedOrderItems = (order?.orderItems || []).map((item: any) => {
      const variants = item?.product?.productvariant || [];
      const selectedVariant = Array.isArray(variants)
        ? variants.find((variant: any) => variant.id === item.variantId)
        : null;

      const selectedVariantData = selectedVariant
        ? {
          id: selectedVariant.id,
          sizeId: selectedVariant.sizeId,
          colorId: selectedVariant.colorId,
          sizeName: selectedVariant.size?.name || null,
          colorName: selectedVariant.color?.name || null,
          hexCode: selectedVariant.color?.hexCode || null,
          price: selectedVariant.price,
          imageUrl: selectedVariant.imageUrl || null,
          sku: selectedVariant.sku || null,
          variantImages: selectedVariant.variantImages || []
        }
        : null;

      return {
        ...item,
        selectedVariantData,
        reviewed: item?.reviewed ?? false,
      };
    });

    const enrichedOrder = {
      ...order,
      orderItems: enrichedOrderItems,
    };

    return NextResponse.json({
      success: true,
      message: "Order fetched successfully",
      data: enrichedOrder,
    });
  } catch (error) {
    console.error(" GET Order by ID Error:", error);
    return NextResponse.json(
      { success: false, message: "Failed to fetch order" },
      { status: 500 }
    );
  }
}
