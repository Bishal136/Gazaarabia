"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import StoreConnect from "@/components/seller/StoreConnect";
import SellerLoader from "@/components/seller/SellerLoader";
import { ROUTES } from "@/constants/routes";
import { AlertCircle, RefreshCw } from "lucide-react";

export default function IntegrationsPage() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [sellerId, setSellerId] = useState<number | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace(ROUTES.SELLER.LOGIN);
    } else if (
      status === "authenticated" &&
      session?.user?.role &&
      session.user.role !== "seller"
    ) {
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
        throw new Error(
          data?.message || data?.error || "Failed to load seller profile."
        );
      }
      if (data.seller?.id) {
        setSellerId(data.seller.id);
      } else {
        throw new Error("Seller profile ID is missing.");
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error
          ? err.message
          : "Unable to load your seller account.";
      console.error("Failed to fetch seller profile:", err);
      setProfileError(message);
    }
  }, [session?.user?.token]);

  useEffect(() => {
    if (status === "authenticated" && session?.user?.token) {
      fetchSeller();
    }
  }, [status, session?.user?.token, fetchSeller]);

  if (
    status === "loading" ||
    (status === "authenticated" && !sellerId && !profileError)
  ) {
    return <SellerLoader />;
  }

  if (status !== "authenticated" || !session?.user?.token) {
    return <SellerLoader />;
  }

  if (profileError || !sellerId) {
    return (
      <div className="p-4 sm:p-6 lg:p-8 max-w-[1400px] mx-auto w-full">
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        >
          <div className="flex items-start gap-3 text-rose-800">
            <AlertCircle size={18} className="text-rose-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-semibold text-rose-900">
                Could not load store integrations
              </h2>
              <p className="text-xs text-rose-700 mt-0.5">
                {profileError || "Your seller profile could not be verified."}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={fetchSeller}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[var(--brand-primary)] hover:bg-[#c32230] text-white text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-primary)] focus-visible:ring-offset-2 shrink-0"
          >
            <RefreshCw size={14} />
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1400px] mx-auto w-full pb-16">
      <StoreConnect sellerId={sellerId} token={session.user.token} />
    </div>
  );
}
