"use client";

import { useState, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  User,
  LogOut,
  Package,
  Heart,
  Gift,
  Star,
  MessageSquare
} from "lucide-react";
import PopupAlert from "@/components/PopupAlert";
import AlertMessage from "@/components/AlertMessage";
import { ROUTES } from "@/constants/routes";
import { getRedirectUrlByRole } from "@/lib/authRedirect";
import { logoutUser } from "@/lib/logout";

const menuItems = [
  { key: "details", label: "My Details", path: "/account/details", icon: <User size={18} /> },
  { key: "orders", label: "My Orders", path: "/account/orders", icon: <Package size={18} /> },
  { key: "reviews", label: "My Reviews", path: "/account/reviews", icon: <Star size={18} /> },
  { key: "messages", label: "Messages", path: "/account/messages", icon: <MessageSquare size={18} /> },
  { key: "rewards", label: "Rewards", path: "/account/rewards", icon: <Gift size={18} /> },
  { key: "wishlist", label: "My Wishlist", path: "/account/wishlist", icon: <Heart size={18} /> },
  { key: "signout", label: "Sign Out", path: "", icon: <LogOut size={18} /> },
];

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { data: session, status } = useSession();

  const [alert, setAlert] = useState<{ isOpen: boolean; type: "success" | "error" | ""; message: string }>({
    isOpen: false,
    type: "",
    message: "",
  });

  const [confirmLogout, setConfirmLogout] = useState(false);

  //  Redirect if not logged in
  useEffect(() => {
    if (status === "loading") return;
    if (status === "unauthenticated") {
      router.replace(ROUTES.USER.LOGIN);
      return;
    }

    const role = (session?.user?.role || "customer").toLowerCase().trim();
    if (status === "authenticated" && role !== "customer") {
      const destination = getRedirectUrlByRole(role);
      router.replace(destination);
    }
  }, [status, session, router]);

  //  Handle logout after confirmation
  const handleLogout = async () => {
    setConfirmLogout(false);
    await logoutUser();
  };

  const isMessagesPage = pathname?.startsWith("/account/messages");

  // Lock outer body scroll only on the fixed-viewport Messages page
  useEffect(() => {
    if (!isMessagesPage) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow || "";
    };
  }, [isMessagesPage]);

  return (
    <>
      <div
        suppressHydrationWarning
        className={`bg-[var(--background)] text-[var(--text-primary)] ${
          isMessagesPage
            ? "fixed inset-0 z-10 h-dvh w-screen overflow-hidden pt-[118px] lg:pt-[130px] pb-4 sm:pb-5 px-4 sm:px-6 lg:px-8 flex flex-col"
            : "min-h-screen pt-24 pb-12 px-4 sm:px-6 lg:px-8"
        }`}
      >
        <div
          suppressHydrationWarning
          className={`mx-auto w-full max-w-7xl flex flex-col md:flex-row gap-6 lg:gap-8 ${
            isMessagesPage
              ? "flex-1 min-h-0 overflow-hidden items-stretch"
              : "items-start"
          }`}
        >
          {/* SIDEBAR — keeps identical width, padding, and styling across all User Panel tabs */}
          <aside
            suppressHydrationWarning
            className={`shrink-0 bg-white rounded-2xl border border-stone-200/80 shadow-xs w-full md:w-56 lg:w-60 p-3.5 h-fit ${
              isMessagesPage
                ? "md:self-start max-md:p-2"
                : "md:sticky md:top-24"
            }`}
          >
            <nav className={`flex ${isMessagesPage ? "flex-row md:flex-col overflow-x-auto no-scrollbar" : "flex-col"} gap-1`}>
              {menuItems.map((item) => (
                <button
                  key={item.key}
                  onClick={() => {
                    if (item.key === "signout") setConfirmLogout(true);
                    else router.push(item.path);
                  }}
                  title={item.label}
                  className={`shrink-0 md:shrink flex items-center gap-2.5 px-3.5 py-2 md:py-2.5 rounded-xl font-medium text-xs md:text-sm transition text-left whitespace-nowrap ${
                    pathname === item.path
                      ? "bg-[#b08a78] text-white shadow-xs font-semibold"
                      : "text-stone-700 hover:bg-[#e8d5c8]/25 hover:text-[#0a0808]"
                  }`}
                >
                  <span className="shrink-0">{item.icon}</span>
                  <span className="truncate">
                    {item.label}
                  </span>
                </button>
              ))}
            </nav>
          </aside>

          {/* MAIN CONTENT */}
          <main
            className={`min-w-0 w-full flex-1 ${
              isMessagesPage
                ? "h-full min-h-0 flex flex-col overflow-hidden"
                : ""
            }`}
          >
            {children}
          </main>
        </div>
      </div>


      {/*  Logout confirmation */}
      {confirmLogout && (
        <PopupAlert
          type="warning"
          message="Are you sure you want to sign out?"
          confirmText="Yes, Sign Out"
          cancelText="Cancel"
          onConfirm={handleLogout}
          onCancel={() => setConfirmLogout(false)}
          show={confirmLogout}
        />
      )}
    </>
  );
}
