"use client";

import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import SellerHeader from "../seller/SellerHeader";
import SellerSidebar from "../seller/SellerSidebar";

export default function SellerLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isFixedViewport = pathname?.startsWith("/seller/messages");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);

  // Close mobile sidebar drawer on route transitions so its backdrop never lingers --antigravity
  useEffect(() => {
    setSidebarOpen(false);
  }, [pathname]);

  // Prevent background scroll when sidebar drawer is open on mobile OR on fixed-viewport chat page
  useEffect(() => {
    if (sidebarOpen || isFixedViewport) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "auto";
    }
    return () => {
      document.body.style.overflow = "auto";
    };
  }, [sidebarOpen, isFixedViewport]);

  return (
    <div
      className={`flex bg-[#f5f6fa] ${
        isFixedViewport ? "fixed inset-0 h-dvh w-screen overflow-hidden" : "min-h-screen relative"
      }`}
    >
      {/* Sidebar */}
      <SellerSidebar
        isOpen={sidebarOpen}
        collapsed={collapsed}
        setCollapsed={setCollapsed}
      />

      {/* Main Content Area: avoid relative z-10 stacking trap so modals/portals never layer behind SellerSidebar --antigravity */}
      <div
        className={`flex flex-col flex-1 min-w-0 transition-[margin-left] duration-300 ease-in-out ${
          isFixedViewport ? "h-dvh overflow-hidden" : "min-h-screen"
        } ${collapsed ? "md:ml-[80px]" : "md:ml-64"}`}
      >
        {/* Header */}
        <SellerHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />

        {/* Main Area: use overflow-x-clip on scrollable pages so sticky elements stay viewport-bound without horizontal scroll --antigravity */}
        <main
          className={`flex-1 w-full min-w-0 bg-[#f5f6fa] ${
            isFixedViewport
              ? "min-h-0 p-2 sm:p-3 overflow-hidden flex flex-col"
              : "p-2 sm:p-3 overflow-x-clip"
          }`}
        >
          {children}
        </main>
      </div>

      {/* Overlay (for mobile drawer effect) */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-[9998] md:hidden"
          onClick={() => setSidebarOpen(false)}
        ></div>
      )}
    </div>
  );
}
