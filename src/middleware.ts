import { getToken } from "next-auth/jwt";
import { NextRequest, NextResponse } from "next/server";
import { ROUTES } from "./constants/routes";

export async function middleware(request: NextRequest) {
    const { pathname } = request.nextUrl;

    // Prepare base response with pathname header and optional affiliate referral cookie
    const response = NextResponse.next();
    response.headers.set("x-pathname", pathname);

    // =========== cookies section start ==========
    const ref = request.nextUrl.searchParams.get("ref");
    if (ref) {
        response.cookies.set("gaza_arabia_affiliate_ref", ref, {
            maxAge: 60 * 60 * 24 * 30, // 30 days
            path: "/",
            sameSite: "lax",
        });
    }
    // =========== cookies section end ==========


    // Get token from the request
    const token = await getToken({
        req: request,
        secret: process.env.NEXTAUTH_SECRET
    });

    // Extract role
    const role = token?.role;

    // Protected route groups (use exact match or trailing slash so sibling slugs like /ambassador-terms remain public)
    const isAdminRoute =
        (pathname === "/admin" || pathname.startsWith("/admin/")) && pathname !== "/admin/login";
    const isAffiliateRoute =
        (pathname === "/affiliate" || pathname.startsWith("/affiliate/")) &&
        pathname !== "/affiliate/login" &&
        pathname !== "/affiliate/register";
    const isSellerRoute =
        (pathname === "/seller" || pathname.startsWith("/seller/")) &&
        pathname !== "/seller/login" &&
        pathname !== "/seller/register";
    const isAmbassadorRoute =
        (pathname === "/ambassador" || pathname.startsWith("/ambassador/")) &&
        pathname !== "/ambassador/login" &&
        pathname !== "/ambassador/register";

    // ================= ADMIN ROUTES ====================
    if (isAdminRoute) {
        // Not logged in
        if (!token) {
            return NextResponse.redirect(new URL(ROUTES.ADMIN.LOGIN, request.url));
        }

        // ----- ADMIN FULL ACCESS -----
        if (role === "admin") {
            // admin allowed everywhere under /admin
            return response;
        }

        // ----- CONTENT MANAGER ACCESS ONLY TO BLOGS -----
        if (role === "content_manager") {
            const isBlogsRoute = pathname.startsWith("/admin/blogs") || pathname.startsWith("/admin/blog-categories");

            if (isBlogsRoute) {
                return response; // allowed
            }

            // Not allowed
            return NextResponse.redirect(new URL("/unauthorized", request.url));
        }

        // Any other role (like affiliate) trying admin → blocked
        return NextResponse.redirect(new URL("/unauthorized", request.url));
    }

    // ================= AFFILIATE ROUTES ====================
    if (isAffiliateRoute) {
        if (!token) {
            return NextResponse.redirect(new URL(ROUTES.AFFILIATE.LOGIN, request.url));
        }

        // Only affiliate / ambassador has access
        if (role !== "affiliate" && role !== "ambassador") {
            return NextResponse.redirect(new URL("/unauthorized", request.url));
        }
    }

    if (isAmbassadorRoute) {
        if (!token) {
            return NextResponse.redirect(new URL(ROUTES.AMBASSADOR.LOGIN, request.url));
        }
        
        // Only ambassador has access
        if (role !== "ambassador") {
            return NextResponse.redirect(new URL("/unauthorized", request.url));
        }
    }

    // ================= SELLER ROUTES ====================
    if (isSellerRoute) {
        if (!token) {
            return NextResponse.redirect(new URL(ROUTES.SELLER.LOGIN, request.url));
        }

        // Only seller has access
        if (role !== "seller") {
            return NextResponse.redirect(new URL("/unauthorized", request.url));
        }
    }

    // ================= CUSTOMER USER PANEL ROUTES ====================
    const isUserPanelRoute =
        pathname.startsWith("/account") &&
        !pathname.startsWith("/account/login") &&
        !pathname.startsWith("/account/register") &&
        !pathname.startsWith("/account/forgot-password") &&
        !pathname.startsWith("/account/reset-password");

    if (isUserPanelRoute) {
        if (!token) {
            return NextResponse.redirect(new URL(ROUTES.USER.LOGIN, request.url));
        }

        // Only standard customer role can access customer panel
        if (role !== "customer") {
            const roleRedirects: Record<string, string> = {
                admin: ROUTES.ADMIN.DASHBOARD || "/admin",
                seller: ROUTES.SELLER.DASHBOARD || "/seller",
                affiliate: ROUTES.AFFILIATE.DASHBOARD || "/affiliate",
                ambassador: ROUTES.AFFILIATE.DASHBOARD || "/affiliate",
                content_manager: "/admin/blogs",
            };
            const target = (role && roleRedirects[role]) || "/unauthorized";
            return NextResponse.redirect(new URL(target, request.url));
        }
    }

    // ================= CHECKOUT ROUTE ====================
    if (pathname.startsWith("/checkout")) {
        // Only standard customers (or unauthenticated guests) can checkout; restrict Admins & Sellers
        if (token && role && role !== "customer") {
            const roleRedirects: Record<string, string> = {
                admin: ROUTES.ADMIN.DASHBOARD || "/admin",
                seller: ROUTES.SELLER.DASHBOARD || "/seller",
                affiliate: ROUTES.AFFILIATE.DASHBOARD || "/affiliate",
                ambassador: ROUTES.AFFILIATE.DASHBOARD || "/affiliate",
                content_manager: "/admin/blogs",
            };
            const target = roleRedirects[role] || "/";
            return NextResponse.redirect(new URL(target, request.url));
        }
    }

    return response;
}

export const config = {
    matcher: ["/((?!api|_next|static|favicon.ico).*)"],
};
