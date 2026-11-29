"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import StoreConnect from "@/components/seller/StoreConnect";
import SellerLoader from "@/components/seller/SellerLoader";
import { ROUTES } from "@/constants/routes";
import {
  AlertCircle,
  ArrowUpRight,
  Info,
  LayoutGrid,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";

export default function IntegrationsPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [sellerId, setSellerId] = useState<number | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace(ROUTES.SELLER.LOGIN);
    } else if (status === "authenticated" && session?.user?.role && session.user.role !== "seller") {
      router.replace(ROUTES.HOME);
    }
  }, [status, session?.user?.role, router]);

  const fetchSeller = useCallback(async () => {
    if (!session?.user?.token) return;
    setProfileError(null);
    try {
      const res = await fetch("/api/seller/profile", {
        cache: "no-store",
        headers: {
          Authorization: `Bearer ${session.user.token}`,
        },
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.message || data?.error || "Failed to load seller profile.");
      }
      if (data.seller?.id) {
        setSellerId(data.seller.id);
      } else {
        throw new Error("Seller profile ID is missing.");
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Unable to load your seller account.";
      console.error("Failed to fetch seller profile:", err);
      setProfileError(message);
    }
  }, [session?.user?.token]);

  useEffect(() => {
    if (status === "authenticated" && session?.user?.token) {
      fetchSeller();
    }
  }, [status, session?.user?.token, fetchSeller]);

  if (status === "loading" || (status === "authenticated" && !sellerId && !profileError)) {
    return <SellerLoader />;
  }

  if (status !== "authenticated" || !session?.user?.token) {
    return <SellerLoader />;
  }

  if (profileError || !sellerId) {
    return (
      <div className="max-w-6xl mx-auto w-full px-2 sm:px-4 py-8 animate-fadeIn">
        <div className="rounded-3xl border border-rose-200 bg-rose-50 p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3 text-rose-700">
            <div className="p-2.5 rounded-xl bg-rose-100 shrink-0">
              <AlertCircle size={20} />
            </div>
            <div>
              <h2 className="text-base font-bold text-rose-900">
                Could not load store integrations
              </h2>
              <p className="text-sm text-rose-700 mt-1">
                {profileError || "Your seller profile could not be verified."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={fetchSeller}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 shrink-0"
          >
            <RefreshCw size={14} />
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto w-full px-2 sm:px-4 py-4 sm:py-6 space-y-6 sm:space-y-8 animate-fadeIn pb-20">
      {/* Header Section */}
      <section className="relative bg-white p-6 sm:p-9 rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden group">
        <div
          aria-hidden="true"
          className="absolute -top-4 right-4 p-6 opacity-[0.03] group-hover:opacity-[0.05] transition-opacity hidden sm:block pointer-events-none"
        >
          <LayoutGrid size={160} />
        </div>

        <div className="relative z-10 space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5">
              <div className="p-3.5 sm:p-4 bg-slate-900 text-white rounded-2xl shadow-md shadow-slate-900/10 w-fit shrink-0">
                <LayoutGrid size={28} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-1.5">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    One-Way Inbound Sync · GBP (£)
                  </span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight">
                  Apps &amp; Store Integrations
                </h1>
                <p className="text-sm sm:text-base text-slate-600 mt-1.5 font-medium max-w-2xl leading-relaxed">
                  Sync your catalog one-way from{" "}
                  <span className="font-semibold text-slate-800">Shopify</span>,{" "}
                  <span className="font-semibold text-slate-800">WooCommerce</span>, or{" "}
                  <span className="font-semibold text-slate-800">Custom Website API</span>{" "}
                  into your Gazaarabia GBP catalog.
                </p>
              </div>
            </div>

            <Link
              href="/seller/products"
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-bold transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2 w-fit shrink-0"
            >
              View Seller Catalog
              <ArrowUpRight size={15} />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="flex items-start gap-3.5 p-4 sm:p-5 bg-blue-50/60 text-blue-950 rounded-2xl border border-blue-100">
              <div className="p-2 bg-blue-100 text-blue-700 rounded-xl shrink-0">
                <Info size={18} />
              </div>
              <div>
                <p className="font-bold text-sm text-slate-900">
                  One-Way Inbound Catalog Sync
                </p>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed font-medium">
                  Products, GBP (£) prices, variants, WebP images, and stock flow inbound from
                  Shopify, WooCommerce, or your Custom Website API into Gazaarabia.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5 p-4 sm:p-5 bg-emerald-50/60 text-emerald-950 rounded-2xl border border-emerald-100">
              <div className="p-2 bg-emerald-100 text-emerald-700 rounded-xl shrink-0">
                <ShieldCheck size={18} />
              </div>
              <div>
                <p className="font-bold text-sm text-slate-900">
                  Native Checkout &amp; Fulfillment Inside Gazaarabia
                </p>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed font-medium">
                  All customer orders, GBP payouts, returns, and fulfillment stay natively inside
                  Gazaarabia—keeping your external store credentials protected and isolated.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main 3-Channel Inbound Sync Hub (full width aligned flush with header) */}
      <div className="w-full">
        <StoreConnect sellerId={sellerId} token={session.user.token} />
      </div>
    </div>
  );
}
