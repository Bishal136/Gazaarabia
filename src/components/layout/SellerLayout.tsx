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

      {/* Main Content Area */}
      <div
        className={`flex flex-col flex-1 w-full min-w-0 relative z-10 transition-all duration-300 ease-in-out ${
          isFixedViewport ? "h-dvh overflow-hidden" : "min-h-screen"
        } ${collapsed ? "md:ml-[80px]" : "md:ml-64"}`}
      >
        {/* Header */}
        <SellerHeader onMenuToggle={() => setSidebarOpen(!sidebarOpen)} />

        {/* Main Area */}
        <main
          className={`flex-1 w-full min-w-0 bg-[#f5f6fa] ${
            isFixedViewport
              ? "min-h-0 p-2 sm:p-3 overflow-hidden flex flex-col"
              : "p-2 sm:p-3 overflow-y-auto overflow-x-hidden"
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
