"use client";

import { useEffect, useState, useCallback, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { Heart, ShoppingBag } from "lucide-react";
import ProductCard, { Product } from "@/components/SimpleProductCard";
import Pagination from "@/components/Pagination";
import { wishlistService } from "@/lib/services/front-end/wishlistService";
import { cartService } from "@/lib/services/front-end/cartService";
import Loader from "@/components/Loader";
import AlertMessage from "@/components/AlertMessage";
import CartDrawer from "@/components/CartDrawer";
import { ROUTES } from "@/constants/routes";
import { useCart } from "@/app/context/CartContext";

const VIDEO_EXT_RE = /\.(mp4|webm|mov|ogg|mkv|avi)(\?.*)?$/i;

function resolveWishlistImage(product: any): string {
  if (Array.isArray(product?.productimage)) {
    const validImg = product.productimage
      .map((img: any) => (typeof img === "string" ? img : img?.url))
      .find((u: any) => typeof u === "string" && u.trim() && !VIDEO_EXT_RE.test(u.trim()));
    if (validImg) return validImg.trim();
  }
  if (typeof product?.image === "string" && product.image.trim() && !VIDEO_EXT_RE.test(product.image.trim())) {
    return product.image.trim();
  }
  return "/images/placeholder.jpg";
}

function AccountWishlistContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session, status } = useSession();
  const token = session?.user?.token || null;

  const { refreshCart } = useCart();
  const [cartDrawer, setCartDrawer] = useState(false);
  const [wishlist, setWishlist] = useState<Product[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [currentPage, setCurrentPage] = useState(
    Number(searchParams.get("page")) || 1
  );
  const [loading, setLoading] = useState(true);
  const [alert, setAlert] = useState<{
    isOpen: boolean;
    type: "success" | "error" | "";
    message: string;
  }>({
    isOpen: false,
    type: "",
    message: "",
  });

  const isAuthenticated = status === "authenticated" && Boolean(session?.user);

  // Fetch wishlist
  const fetchWishlist = useCallback(async () => {
    try {
      setLoading(true);
      const data = await wishlistService.getAll(token, currentPage, 12);
      const rawList = Array.isArray(data?.wishlist) ? data.wishlist : [];

      const formatted: Product[] = rawList
        .filter((w: any) => Boolean(w?.product))
        .map((w: any) => ({
          id: w.product.id,
          slug: w.product.slug,
          title: w.product.title || "Product",
          img: resolveWishlistImage(w.product),
          price: `${w.product.discountPrice && Number(w.product.discountPrice) > 0 ? w.product.discountPrice : w.product.sellingPrice || 0}`,
          isNew: Boolean(w.product.isNew),
          isWishlisted: true,
        }));

      setWishlist(formatted);
      setTotalPages(Math.max(1, Number(data?.totalPages) || 1));
    } catch (err: any) {
      console.error("Failed to load wishlist:", err);
      setAlert({
        isOpen: true,
        type: "error",
        message: err.message || "Failed to load wishlist items.",
      });
      setWishlist([]);
    } finally {
      setLoading(false);
    }
  }, [token, currentPage]);

  useEffect(() => {
    if (status === "loading") return;

    if (status === "unauthenticated") {
      router.replace(ROUTES.USER.LOGIN);
      setLoading(false);
      return;
    }

    if (isAuthenticated) {
      fetchWishlist();
    }
  }, [status, isAuthenticated, fetchWishlist, router]);

  useEffect(() => {
    if (isAuthenticated && currentPage > 1) {
      router.replace(`?page=${currentPage}`, { scroll: false });
    }
  }, [currentPage, router, isAuthenticated]);

  // Remove item
  const handleRemove = async (product: Product) => {
    const productId = Number(product.id);
    setWishlist((prev) => prev.filter((p) => Number(p.id) !== productId));

    try {
      await wishlistService.remove(token, productId);
      setAlert({
        isOpen: true,
        type: "success",
        message: "Removed from wishlist.",
      });
    } catch (err: any) {
      fetchWishlist();
      setAlert({
        isOpen: true,
        type: "error",
        message: err.message || "Failed to remove item.",
      });
    }
  };

  // Add to bag
  const handleAddToBag = async (product: Product) => {
    if (!isAuthenticated) {
      setAlert({
        isOpen: true,
        type: "error",
        message: "Please login to add items to your bag.",
      });
      return;
    }

    const rawRole = (session?.user as any)?.role;
    const userRole = (rawRole || "customer").toLowerCase().trim();
    if (userRole !== "customer" && userRole !== "user") {
      setAlert({
        isOpen: true,
        type: "error",
        message:
          "Only standard customer accounts can add products to the bag. Admins and sellers cannot make purchases.",
      });
      return;
    }

    try {
      await cartService.add(token, Number(product.id), 1);
      await refreshCart();
      setAlert({
        isOpen: true,
        type: "success",
        message: `${product.title} added to your bag.`,
      });
      setCartDrawer(true);
    } catch (error: any) {
      setAlert({
        isOpen: true,
        type: "error",
        message: error.message || "Failed to add to bag.",
      });
    }
  };

  const handleWishlistToggle = (product: Product) => {
    handleRemove(product);
  };

  if (status === "loading" || loading) {
    return (
      <div className="max-w-6xl mx-auto px-1 sm:px-4 pt-1 pb-10">
        <div className="mb-6 md:mb-8">
          <h1 className="text-2xl md:text-3xl font-bold text-[#0a0808] tracking-tight">
            My Wishlist
          </h1>
        </div>
        <div className="bg-white rounded-2xl border border-stone-200/80 shadow-xs py-20 flex items-center justify-center">
          <Loader />
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="max-w-6xl mx-auto px-1 sm:px-4 pt-1 pb-10">
        <div className="mb-6 md:mb-8">
          <h1 className="text-2xl md:text-3xl font-bold text-[#0a0808] tracking-tight">
            My Wishlist
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-1">
            {wishlist.length > 0
              ? `${wishlist.length} item${wishlist.length !== 1 ? "s" : ""} saved in your collection`
              : "Save your favorite handcrafted styles for easy access."}
          </p>
        </div>

        {alert.isOpen && alert.type && (
          <div className="mb-6">
            <AlertMessage
              type={alert.type}
              message={alert.message}
              onClose={() => setAlert((p) => ({ ...p, isOpen: false }))}
            />
          </div>
        )}

        {wishlist.length === 0 ? (
          <div className="bg-white border border-stone-200/80 rounded-2xl p-8 sm:p-14 text-center shadow-xs">
            <div className="w-16 h-16 rounded-full bg-[#e8d5c8]/40 text-[#b08a78] flex items-center justify-center mx-auto mb-4">
              <Heart size={30} />
            </div>
            <h3 className="text-xl font-bold text-[#0a0808] mb-2">
              Your Wishlist is Empty
            </h3>
            <p className="text-gray-500 text-sm mb-6 max-w-md mx-auto">
              Explore our handcrafted collections and save your favorite styles here for easy access.
            </p>
            <Link
              href="/"
              className="inline-flex items-center gap-2 bg-[#b08a78] hover:bg-[#967262] text-white px-7 py-3 rounded-full font-semibold transition shadow-sm text-sm"
            >
              <ShoppingBag size={16} />
              <span>Explore Products</span>
            </Link>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5">
              {wishlist.map((item) => (
                <ProductCard
                  key={item.id}
                  product={item}
                  removable
                  onRemove={handleRemove}
                  onAddToBag={handleAddToBag}
                  onToggleWishlist={handleWishlistToggle}
                />
              ))}
            </div>

            {totalPages > 1 && (
              <div className="mt-10 flex justify-center">
                <Pagination
                  totalPages={totalPages}
                  currentPage={currentPage}
                  onPageChange={setCurrentPage}
                />
              </div>
            )}
          </>
        )}
      </div>

      {/* Cart Drawer */}
      <CartDrawer isOpen={cartDrawer} onClose={() => setCartDrawer(false)} />
    </>
  );
}

export default function AccountWishlistPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-6xl mx-auto px-1 sm:px-4 pt-1 pb-10">
          <div className="bg-white rounded-2xl border border-stone-200/80 shadow-xs py-20 flex items-center justify-center">
            <Loader />
          </div>
        </div>
      }
    >
      <AccountWishlistContent />
    </Suspense>
  );
}
