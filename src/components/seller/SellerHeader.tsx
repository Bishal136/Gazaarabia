"use client";

import { Download, Menu, Plus } from "lucide-react";
import { usePathname } from "next/navigation";
import { useModalStore } from "@/lib/stores/modalStore";
import Link from "next/link";

export default function SellerHeader({ onMenuToggle }: { onMenuToggle: () => void }) {
  const pathname = usePathname();
  const openModal = useModalStore((state) => state.openModal);

  const titles: Record<
    string,
    { title: string; subtitle?: string; action?: { label: string; href?: string; modalKey?: string, type?: string } }
  > = {
    "/seller": {
      title: "Dashboard",
      subtitle: "Overview of your store content and modules.",
    },
    "/seller/products": {
      title: "Products",
      subtitle: "Manage the available products.",
    },
    "/seller/integrations": {
      title: "Integrations",
      subtitle: "Connect Shopify, WooCommerce, or your Custom Website API.",
    },

    "/seller/delivery-options": {
      title: "Delivery Options",
      subtitle: "Manage the delivery options.",
      action: { label: "Add Delivery Option", href: "/seller/delivery-options/form" },
    },
    "/seller/return-reasons": {
      title: "Return Reasons",
      subtitle: "Manage the return reasons for your product catalog.",
      action: { label: "Add Reason", modalKey: "returnReason" },
    },
    "/seller/messages": {
      title: "Messages",
      subtitle: "Respond to customer inquiries and platform support.",
    },

  };

  const current = titles[pathname] || {
    title: "Seller Panel",
    subtitle: "Manage your dashboard",
  };

  const handleActionClick = () => {
    if (current.action?.modalKey) {
      openModal(current.action.modalKey);  // fire global modal trigger
    }
  };

  const isCompact = pathname?.startsWith("/seller/messages");

  // Keep sticky header at z-[45]: above page sticky sub-bars (z-40), below z-50+ modals, mobile overlay (z-[9998]), SellerSidebar (z-[9999]), and modal portals --antigravity
  return (
    <header
      className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 sm:gap-4 px-4 sm:px-6 ${
        isCompact ? "py-2.5" : "py-3.5 sm:py-4"
      } sticky top-0 z-[45] shrink-0 w-full min-w-0 backdrop-blur-md`}
      style={{
        backgroundColor: "rgba(255, 255, 255, 0.95)",
        borderBottom: "1px solid var(--soft-gray)",
        boxShadow: "0 2px 8px rgba(0, 0, 0, 0.04)",
      }}
    >
      <div className="flex items-start sm:items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onMenuToggle}
          className="md:hidden shrink-0 -ml-1 p-2 rounded-lg text-[var(--text-primary)] hover:bg-[var(--soft-gray)] transition"
          aria-label="Toggle Sidebar"
        >
          <Menu size={22} />
        </button>
        <div className="min-w-0">
          <h1 className="text-lg sm:text-xl font-semibold text-[var(--text-primary)] tracking-tight leading-snug break-words">
            {current.title}
          </h1>
          {current.subtitle && (
            <p className="text-xs sm:text-sm text-[var(--text-muted)] mt-0.5 leading-snug break-words">
              {current.subtitle}
            </p>
          )}
        </div>
      </div>

      {/* {current.action && (
        current.action.href ? (
          <Link
            href={current.action.href}
            className="flex items-center gap-2 bg-[var(--brand-primary)] text-white text-sm font-medium px-4 py-2 rounded-md shadow-md hover:bg-[var(--brand-secondary)] transition"
          >
            <Plus size={18} />
            {current.action.label}
          </Link>
        ) : (
          <button
            onClick={handleActionClick}
            className="flex items-center gap-2 bg-[var(--brand-primary)] text-white text-sm font-medium px-4 py-2 rounded-md shadow-md hover:bg-[var(--brand-secondary)] transition"
          >
            <Plus size={18} />
            {current.action.label}
          </button>
        )
      )} */}

      {current.action && (
        current.action.href ? (
          /* Standard Link Button */
          <Link
            href={current.action.href}
            className={`inline-flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-md shadow-md transition self-start sm:self-auto shrink-0 whitespace-nowrap
        ${current.action.type === "download"
                ? "bg-blue-600 text-white hover:bg-blue-700"
                : "bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-secondary)]"
              }`}
          >
            {current.action.type === "download" ? (
              <Download size={18} />
            ) : (
              <Plus size={18} />
            )}
            {current.action.label}
          </Link>
        ) : (
          /* Modal-triggering Button */
          <button
            type="button"
            onClick={handleActionClick}
            className={`inline-flex items-center gap-2 text-sm font-medium px-4 py-2 rounded-md shadow-md transition self-start sm:self-auto shrink-0 whitespace-nowrap
        ${current.action.type === "download"
                ? "bg-blue-600 text-white hover:bg-blue-700"
                : "bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-secondary)]"
              }`}
          >
            {current.action.type === "download" ? (
              <Download size={18} />
            ) : (
              <Plus size={18} />
            )}
            {current.action.label}
          </button>
        )
      )}


    </header>
  );
}
