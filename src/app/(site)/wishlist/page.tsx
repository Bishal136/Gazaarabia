"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { Heart, ArrowRight } from "lucide-react";
import Loader from "@/components/Loader";
import { ROUTES } from "@/constants/routes";
import { getRedirectUrlByRole } from "@/lib/authRedirect";

export default function WishlistPage() {
  const router = useRouter();
  const { data: session, status } = useSession();

  const isAuthenticated = status === "authenticated" && Boolean(session?.user);
  const role = ((session?.user as any)?.role || "customer").toLowerCase().trim();

  useEffect(() => {
    if (status === "loading") return;
    if (isAuthenticated) {
      if (role === "customer" || role === "user") {
        router.replace("/account/wishlist");
      } else {
        router.replace(getRedirectUrlByRole(role));
      }
    }
  }, [status, isAuthenticated, role, router]);

  if (status === "loading" || isAuthenticated) {
    return (
      <div className="py-28 flex items-center justify-center min-h-[50vh]">
        <Loader />
      </div>
    );
  }

  return (
    <div className="max-w-xl mx-auto px-4 py-24 sm:py-32 flex flex-col items-center text-center">
      <div className="w-20 h-20 rounded-full bg-[#e8d5c8]/40 flex items-center justify-center mb-6 text-[#b08a78]">
        <Heart size={36} />
      </div>
      <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0a0808] mb-3">
        Sign In to View Your Wishlist
      </h2>
      <p className="text-gray-600 text-sm sm:text-base mb-8 max-w-md leading-relaxed">
        Keep track of your favorite abayas, thobes, and ethical items across all your devices.
      </p>
      <Link
        href={ROUTES.USER.LOGIN}
        className="inline-flex items-center gap-2 bg-[#b08a78] hover:bg-[#967262] text-white px-8 py-3.5 rounded-full font-semibold transition shadow-sm active:scale-95"
      >
        <span>Sign In / Register</span>
        <ArrowRight size={18} />
      </Link>
    </div>
  );
}
