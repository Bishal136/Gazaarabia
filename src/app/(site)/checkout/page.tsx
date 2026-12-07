"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import Image from "next/image";
import Link from "next/link";
import { loadStripe, PaymentIntent, Stripe } from "@stripe/stripe-js";
import { Elements } from "@stripe/react-stripe-js";
import {
  ArrowLeft,
  MapPin,
  ShoppingBag,
  PlusCircle,
  Edit3,
  CheckCircle,
  Trash2,
  X,
  Plus,
  Minus,
  CreditCard,
  Banknote,
  AlertCircle,
  RefreshCw,
  Loader2,
  Lock,
} from "lucide-react";

import { cartService } from "@/lib/services/front-end/cartService";
import { localCartService } from "@/lib/services/front-end/localCartService";
import { addressService } from "@/lib/services/front-end/addressService";
import { orderService } from "@/lib/services/front-end/orderService";
import Loader from "@/components/Loader";
import PaypalModal from "@/components/PaypalModal";
import AddressForm from "@/components/AddressForm";
import { useCart } from "@/app/context/CartContext";
import UnavailableStockAlert from "@/components/UnavailableStockAlert";
import ErrorAlert from "@/components/ErrorAlert";
import { frontCouponService } from "@/lib/services/front-end/couponService";
import { referralService } from "@/lib/services/referralService";
import StripePaymentModal from "@/components/StripePaymentModal";
import StripeCardForm from "@/components/StripeCardForm";
import CODConfirmationModal from "@/components/CODConfirmationModal";
import { fbEvent } from "@/components/analytics/FacebookPixel";
import { gaEvent } from "@/components/analytics/GoogleAnalytics";
import { calculateShipping, formatGBP, roundCurrency } from "@/lib/utils/shipping";
import GuestCheckoutForm, {
  DEFAULT_GUEST_FORM_VALUES,
  GuestCheckoutFormErrors,
  GuestCheckoutFormValues,
  validateGuestForm,
} from "@/components/checkout/GuestCheckoutForm";

// Guest express checkout & inline form constants --antigravity
const GUEST_EXPRESS_STORAGE_KEY = "gaza_guest_express_item";
const GUEST_FORM_STORAGE_KEY = "gaza_guest_checkout_form";
const GUEST_LAST_ORDER_STORAGE_KEY = "gaza_last_guest_order";

interface AffiliateInfo {
  id: number;
  referralCode: string;
  baseCommission: number;
  shareCommission: number;
  isActive: boolean;
}

interface GuestExpressItem {
  productId: number;
  variantId: number;
  quantity: number;
  title: string;
  slug?: string;
  image?: string | null;
  colorId?: number | null;
  sizeId?: number | null;
  colorName?: string | null;
  sizeName?: string | null;
  hexCode?: string | null;
  price: number;
  availableStock?: number | null;
  sellerId?: number | null;
}

function generateUuidV4(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

let guestStripePromiseCache: Promise<Stripe | null> | null = null;
function getGuestStripePromise(): Promise<Stripe | null> {
  if (!guestStripePromiseCache) {
    const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || "";
    if (publishableKey) {
      guestStripePromiseCache = loadStripe(publishableKey);
    }
  }
  return guestStripePromiseCache || Promise.resolve(null);
}

// Guest Stripe Payment Modal passing guest email so Stripe sets receipt_email --antigravity
function GuestStripePaymentModal({
  open,
  onClose,
  amount,
  guestEmail,
  onSuccess,
}: {
  open: boolean;
  onClose: () => void;
  amount: number;
  guestEmail: string;
  onSuccess: (pi: PaymentIntent) => void;
}) {
  const [clientSecret, setClientSecret] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [stripeInstance, setStripeInstance] = useState<Promise<Stripe | null>>(
    getGuestStripePromise
  );

  const elementsOptions = useMemo(() => ({ clientSecret }), [clientSecret]);

  useEffect(() => {
    if (!open) return;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  const initPayment = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      setClientSecret("");

      const cleanEmail = (guestEmail || "").trim().toLowerCase();
      const res = await fetch("/api/stripe/create-payment-intent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount,
          email: cleanEmail || undefined,
          guestEmail: cleanEmail || undefined,
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        setError(data?.error || "Unable to initialize card payment. Please try again.");
      } else if (data.clientSecret) {
        setClientSecret(data.clientSecret);
      } else {
        setError("Unable to obtain payment authorization. Please try again.");
      }
    } catch (err: any) {
      setError(err?.message || "Failed to connect to payment server. Please try again.");
    } finally {
      setLoading(false);
    }
  }, [amount, guestEmail]);

  useEffect(() => {
    if (open) {
      initPayment();
    }
  }, [open, initPayment]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 bg-black/60 z-[250] flex items-center justify-center p-4 overflow-y-auto backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Secure Card Payment"
    >
      <div className="bg-white w-full max-w-lg rounded-2xl p-6 sm:p-8 shadow-2xl relative my-8 max-h-[90vh] overflow-y-auto border border-stone-200">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 p-2 rounded-full text-stone-400 hover:text-[#0a0808] hover:bg-stone-100 transition cursor-pointer"
          aria-label="Close modal"
        >
          <X size={18} />
        </button>

        <div className="text-center mb-6">
          <h2 className="font-serif text-xl sm:text-2xl font-normal text-[#0a0808]">
            Card Payment
          </h2>
          <p className="text-sm text-stone-500 mt-1">
            Total due: <span className="font-semibold text-[#0a0808]">{formatGBP(amount)}</span>
          </p>
        </div>

        {error && (
          <div className="mb-6 p-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm space-y-3">
            <div className="flex items-start gap-3">
              <AlertCircle size={18} className="text-red-600 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="font-medium text-red-900">Payment Connection Error</p>
                <p className="text-xs text-red-700 mt-0.5">{error}</p>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  guestStripePromiseCache = null;
                  setStripeInstance(getGuestStripePromise());
                  initPayment();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0a0808] text-white text-xs font-medium cursor-pointer"
              >
                <RefreshCw size={13} />
                <span>Try Again</span>
              </button>
            </div>
          </div>
        )}

        {loading && !clientSecret && (
          <div className="py-10 flex flex-col items-center justify-center text-center space-y-3">
            <Loader2 size={28} className="text-[#b08a78] animate-spin" />
            <p className="text-sm text-stone-500">Connecting to secure payment gateway...</p>
          </div>
        )}

        {!loading && clientSecret && (
          <Elements key={clientSecret} stripe={stripeInstance} options={elementsOptions}>
            <StripeCardForm amount={amount} onSuccess={onSuccess} />
          </Elements>
        )}
      </div>
    </div>
  );
}

function CheckoutPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { data: session, status: sessionStatus } = useSession();
  const token = session?.user?.token || null;
  const isAuthenticated = Boolean(token || session?.user);
  const isGuestModeParam = searchParams?.get("mode") === "guest";

  // Logged-in addresses
  const [addresses, setAddresses] = useState<any[]>([]);
  const [selectedAddress, setSelectedAddress] = useState<any>(null);

  // Inline Guest Checkout Form state --antigravity
  const [guestForm, setGuestForm] = useState<GuestCheckoutFormValues>(DEFAULT_GUEST_FORM_VALUES);
  const [guestFormErrors, setGuestFormErrors] = useState<GuestCheckoutFormErrors>({});
  const [guestFormHydrated, setGuestFormHydrated] = useState(false);

  // Guest Express Item state (direct from ProductDetails "Buy Now / Guest Checkout") --antigravity
  const [expressItem, setExpressItem] = useState<GuestExpressItem | null>(null);
  const [expressHydrated, setExpressHydrated] = useState(false);

  // Stable Idempotency-Key per guest checkout attempt --antigravity
  const idempotencyKeyRef = useRef<string>(generateUuidV4());

  // Address slide-over drawer states (for logged-in accounts)
  const [isAddressDrawerOpen, setIsAddressDrawerOpen] = useState(false);
  const [tempAddressId, setTempAddressId] = useState<number | null>(null);
  const [showAddressModal, setShowAddressModal] = useState(false);
  const [editingAddress, setEditingAddress] = useState<any | null>(null);

  const { cart, subtotal: cartSubtotal, loading: cartLoading, refreshCart } = useCart();

  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [paypalOpen, setPaypalOpen] = useState(false);
  const [removingItemId, setRemovingItemId] = useState<string | null>(null);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [unavailableItems, setUnavailableItems] = useState<any[]>([]);
  const [showUnavailableAlert, setShowUnavailableAlert] = useState(false);

  // Coupon & charity & affiliate state
  const [couponCode, setCouponCode] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<any>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [discountAmount, setDiscountAmount] = useState<number>(0);

  const [charityAmount, setCharityAmount] = useState<string>("");
  const [affiliateInfo, setAffiliateInfo] = useState<AffiliateInfo | null>(null);
  const [affiliateDiscountAmount, setAffiliateDiscountAmount] = useState(0);

  const [stripeOpen, setStripeOpen] = useState(false);
  const [codOpen, setCodOpen] = useState(false);
  const [hasTrackedInit, setHasTrackedInit] = useState(false);

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const isValidEmail = (email?: string | null) => !!email && emailRegex.test(email.trim());

  // Hydrate guest express item & guest form draft from sessionStorage --antigravity
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const rawExpress = sessionStorage.getItem(GUEST_EXPRESS_STORAGE_KEY);
      if (rawExpress) {
        const parsed = JSON.parse(rawExpress);
        if (parsed && parsed.productId && parsed.variantId) {
          setExpressItem({
            ...parsed,
            quantity: Math.max(1, Number(parsed.quantity || 1)),
            price: Number(parsed.price || 0),
          });
        }
      }
    } catch {
      // Ignore invalid storage JSON
    } finally {
      setExpressHydrated(true);
    }

    try {
      const rawForm = sessionStorage.getItem(GUEST_FORM_STORAGE_KEY);
      if (rawForm) {
        const parsedForm = JSON.parse(rawForm);
        if (parsedForm && typeof parsedForm === "object") {
          setGuestForm({
            ...DEFAULT_GUEST_FORM_VALUES,
            ...parsedForm,
            country: parsedForm.country || "United Kingdom",
            marketingOptIn: Boolean(parsedForm.marketingOptIn),
          });
        }
      }
    } catch {
      // Ignore invalid draft JSON
    } finally {
      setGuestFormHydrated(true);
    }
  }, []);

  // Auto-save guest form draft to sessionStorage --antigravity
  useEffect(() => {
    if (!guestFormHydrated || isAuthenticated || typeof window === "undefined") return;
    try {
      sessionStorage.setItem(GUEST_FORM_STORAGE_KEY, JSON.stringify(guestForm));
    } catch {
      // Non-fatal
    }
  }, [guestForm, guestFormHydrated, isAuthenticated]);

  // Determine whether checkout is using direct guest express item or cart items --antigravity
  const isUsingExpressItem =
    !isAuthenticated &&
    Boolean(expressItem) &&
    (isGuestModeParam || cart.length === 0);

  const checkoutItems = useMemo(() => {
    if (isUsingExpressItem && expressItem) {
      return [
        {
          productId: expressItem.productId,
          variantId: expressItem.variantId,
          quantity: expressItem.quantity,
          product: {
            id: expressItem.productId,
            title: expressItem.title,
            slug: expressItem.slug,
            sellingPrice: expressItem.price,
            productimage: expressItem.image ? [{ url: expressItem.image }] : [],
          },
          selectedVariantData: {
            id: expressItem.variantId,
            price: expressItem.price,
            colorId: expressItem.colorId ?? null,
            sizeId: expressItem.sizeId ?? null,
            colorName: expressItem.colorName ?? null,
            sizeName: expressItem.sizeName ?? null,
            hexCode: expressItem.hexCode ?? null,
            availableStock: expressItem.availableStock ?? null,
            variantImages: expressItem.image ? [{ url: expressItem.image }] : [],
          },
        },
      ];
    }
    return cart;
  }, [isUsingExpressItem, expressItem, cart]);

  const activeSubtotal = useMemo(() => {
    if (isUsingExpressItem && expressItem) {
      return roundCurrency(Number(expressItem.price || 0) * Number(expressItem.quantity || 1));
    }
    return roundCurrency(cartSubtotal);
  }, [isUsingExpressItem, expressItem, cartSubtotal]);

  // Inline quantity adjuster for guest express item --antigravity
  const handleExpressQuantityChange = async (delta: number) => {
    if (!expressItem) return;
    const maxStock =
      expressItem.availableStock && expressItem.availableStock > 0
        ? expressItem.availableStock
        : 99;
    const nextQty = Math.min(maxStock, Math.max(1, expressItem.quantity + delta));
    if (nextQty === expressItem.quantity) return;

    const updated = { ...expressItem, quantity: nextQty };
    setExpressItem(updated);
    idempotencyKeyRef.current = generateUuidV4();

    try {
      sessionStorage.setItem(GUEST_EXPRESS_STORAGE_KEY, JSON.stringify(updated));
    } catch {}

    // Revalidate applied coupon if subtotal changed
    if (appliedCoupon?.code) {
      const nextSubtotal = roundCurrency(Number(updated.price || 0) * nextQty);
      try {
        const data = await frontCouponService.validate(token, appliedCoupon.code, nextSubtotal);
        setAppliedCoupon(data.coupon);
        setDiscountAmount(data.coupon.discountAmount);
      } catch {
        setAppliedCoupon(null);
        setDiscountAmount(0);
      }
    }
  };

  const handleClearExpressItem = () => {
    setExpressItem(null);
    try {
      sessionStorage.removeItem(GUEST_EXPRESS_STORAGE_KEY);
    } catch {}
  };

  // Final calculated totals matching server authoritative math --antigravity
  const donation = Math.max(0, parseFloat(charityAmount || "0") || 0);

  const finalAffiliateDiscount =
    !appliedCoupon || affiliateDiscountAmount > discountAmount
      ? roundCurrency(affiliateDiscountAmount)
      : 0;

  const finalCouponDiscount =
    appliedCoupon && discountAmount >= affiliateDiscountAmount
      ? roundCurrency(discountAmount)
      : 0;

  const subtotalAfterDiscount = roundCurrency(
    Math.max(0, activeSubtotal - finalAffiliateDiscount - finalCouponDiscount)
  );

  const currentCountry = isAuthenticated
    ? selectedAddress?.country || "United Kingdom"
    : guestForm.country || "United Kingdom";

  const shippingInfo = calculateShipping(subtotalAfterDiscount, currentCountry);
  const shippingFee = shippingInfo.fee;

  const grandTotal = roundCurrency(subtotalAfterDiscount + donation + shippingFee);

  // Rotate Idempotency-Key when order composition changes (remains stable across double-clicks) --antigravity
  const idempotencySignature = `${checkoutItems
    .map((i: any) => `${i.productId}:${i.variantId}:${i.quantity}`)
    .join("|")}|${appliedCoupon?.code || ""}|${donation}|${currentCountry}`;
  const prevSignatureRef = useRef<string>("");
  useEffect(() => {
    if (prevSignatureRef.current && prevSignatureRef.current !== idempotencySignature) {
      idempotencyKeyRef.current = generateUuidV4();
    }
    prevSignatureRef.current = idempotencySignature;
  }, [idempotencySignature]);

  // Affiliate referral discount
  useEffect(() => {
    const cookie = document.cookie
      .split("; ")
      .find((c) => c.startsWith("gaza_arabia_affiliate_ref="));

    if (!cookie) return;
    const ref = cookie.split("=")[1];

    (async () => {
      try {
        const data = await referralService.resolveReferral(ref);
        if (data.success) {
          const affiliate = data.affiliate;
          setAffiliateInfo(affiliate);
          const discount = (activeSubtotal * affiliate.shareCommission) / 100;
          setAffiliateDiscountAmount(discount);
        }
      } catch (err: any) {
        console.error("Referral error:", err.message);
      }
    })();
  }, [activeSubtotal]);

  const handleOpenAddressDrawer = () => {
    setTempAddressId(selectedAddress?.id ?? addresses[0]?.id ?? null);
    setIsAddressDrawerOpen(true);
  };

  const handleSaveAddress = async (data: any) => {
    try {
      let savedId: number | null = null;
      if (editingAddress?.id) {
        await addressService.update(token, editingAddress.id, data);
        savedId = editingAddress.id;
      } else {
        const created = await addressService.create(token, data);
        savedId = created?.id ?? null;
      }
      const res = await addressService.getAll(token);
      const userEmail = session?.user?.email || "";
      const enriched = (res || []).map((addr: any) => ({
        ...addr,
        email: addr.email || userEmail,
      }));
      setAddresses(enriched);
      const activeSaved =
        (savedId && enriched.find((a: any) => a.id === savedId)) || enriched[0];
      if (activeSaved) {
        setSelectedAddress(activeSaved);
        setTempAddressId(activeSaved.id);
      }
      setShowAddressModal(false);
      setEditingAddress(null);
    } catch (err: any) {
      console.error("Failed to save address:", err);
      setErrorMsg(err.message || "Failed to save address.");
      throw err;
    }
  };

  useEffect(() => {
    if (isAddressDrawerOpen) {
      document.body.style.overflow = "hidden";
      const handleKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") setIsAddressDrawerOpen(false);
      };
      window.addEventListener("keydown", handleKeyDown);
      return () => {
        document.body.style.overflow = "";
        window.removeEventListener("keydown", handleKeyDown);
      };
    } else {
      document.body.style.overflow = "";
    }
  }, [isAddressDrawerOpen]);

  const handleRemoveItem = async (productId: number, variantId?: number) => {
    if (isUsingExpressItem) {
      handleClearExpressItem();
      return;
    }
    const key = `${productId}-${variantId || 0}`;
    try {
      setRemovingItemId(key);
      await cartService.remove(token, productId, variantId || 0);
      await refreshCart();
    } catch (err: any) {
      console.error("Failed to remove item from cart:", err);
      setErrorMsg("Failed to remove item from checkout.");
    } finally {
      setRemovingItemId(null);
    }
  };

  const handleApplyCoupon = async () => {
    if (!couponCode.trim()) {
      setCouponError("Please enter a coupon code.");
      return;
    }

    try {
      setCouponError(null);
      const data = await frontCouponService.validate(
        token,
        couponCode.trim().toUpperCase(),
        activeSubtotal
      );
      setAppliedCoupon(data.coupon);
      setDiscountAmount(data.coupon.discountAmount);
    } catch (err: any) {
      setAppliedCoupon(null);
      setDiscountAmount(0);
      setCouponError(err.message || "Failed to apply coupon.");
    }
  };

  // Fetch addresses for logged-in users
  const fetchAddresses = async () => {
    if (!token) return;
    try {
      const res = await addressService.getAll(token);
      const userEmail = session?.user?.email || "";
      const enriched = (res || []).map((addr: any) => ({
        ...addr,
        email: addr.email || userEmail,
      }));
      setAddresses(enriched);
      if (enriched.length > 0) {
        setSelectedAddress((prev: any) => {
          if (!prev) return enriched[0];
          const matched = enriched.find((a: any) => a.id === prev.id);
          return matched || enriched[0];
        });
      }
    } catch (err) {
      console.error("Failed to fetch addresses:", err);
    }
  };

  useEffect(() => {
    fetchAddresses();
  }, [token, session?.user?.email]);

  // Role-based access control: Only standard customers or guests can checkout
  useEffect(() => {
    const userRole = session?.user?.role?.toLowerCase();
    if (userRole && userRole !== "customer") {
      const destination =
        userRole === "admin"
          ? "/admin"
          : userRole === "seller"
          ? "/seller"
          : userRole === "affiliate"
          ? "/affiliate"
          : "/";
      router.replace(destination);
    }
  }, [session, router]);

  // Track Initiate Checkout
  useEffect(() => {
    if (!cartLoading && checkoutItems.length > 0 && !hasTrackedInit) {
      fbEvent("InitiateCheckout", {
        content_ids: checkoutItems.map((item: any) => item.productId),
        content_type: "product",
        value: activeSubtotal,
        currency: "GBP",
        num_items: checkoutItems.length,
      });
      gaEvent("begin_checkout", "Ecommerce", "Checkout Started", activeSubtotal);
      setHasTrackedInit(true);
    }
  }, [cartLoading, checkoutItems, activeSubtotal, hasTrackedInit]);

  // Shared helper to submit guest order with Idempotency-Key --antigravity
  const submitGuestOrder = async (orderPayload: any) => {
    const res = await fetch("/api/front-end/guest-checkout", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKeyRef.current,
      },
      body: JSON.stringify(orderPayload),
    });

    const result = await res.json().catch(() => null);
    if (!res.ok || !result?.success) {
      throw new Error(result?.message || "Unable to complete your guest order. Please check your details and try again.");
    }
    return result;
  };

  // Shared payload builder & completion handler for Stripe, PayPal, and COD --antigravity
  const finalizeOrder = async ({
    paymentMethod,
    paymentStatus,
    transactionId,
    paymentResponse,
  }: {
    paymentMethod: "stripe" | "paypal" | "cod";
    paymentStatus: string;
    transactionId: string;
    paymentResponse: any;
  }) => {
    const addressData = isAuthenticated ? selectedAddress : guestForm;
    if (!addressData) {
      setErrorMsg("Please provide your delivery address before placing your order.");
      return;
    }

    const emailToUse = (
      isAuthenticated ? addressData.email || session?.user?.email || "" : guestForm.email
    )
      .trim()
      .toLowerCase();

    if (!isValidEmail(emailToUse)) {
      setErrorMsg("Please enter a valid email address before completing checkout.");
      return;
    }

    const orderPayload: any = {
      payment: {
        totalAmount: grandTotal,
        itemsTotal: activeSubtotal,
        subtotal: activeSubtotal,
        shippingCost: shippingFee,
        paymentMethod,
        paymentStatus,
        transactionId,
        paymentResponse,
      },
      address: {
        id: isAuthenticated ? addressData?.id || null : null,
        firstName: String(addressData.firstName || "").trim(),
        lastName: String(addressData.lastName || "").trim(),
        company: String(addressData.company || "").trim() || null,
        address1: String(addressData.address1 || "").trim(),
        address2: String(addressData.address2 || "").trim() || null,
        city: String(addressData.city || "").trim(),
        country: String(addressData.country || "United Kingdom").trim(),
        postalCode: String(addressData.postalCode || "").trim(),
        phone: String(addressData.phone || "").trim(),
        email: emailToUse,
        ...(!isAuthenticated
          ? { deliveryNotes: guestForm.deliveryNotes.trim() || null }
          : {}),
      },
      ...(!isAuthenticated
        ? {
            deliveryNotes: guestForm.deliveryNotes.trim() || null,
            marketingOptIn: Boolean(guestForm.marketingOptIn),
          }
        : {}),
      orderItems: checkoutItems.map((item: any) => {
        const unitPrice = item.selectedVariantData?.price ?? item.product?.sellingPrice ?? 0;
        return {
          productId: item.productId,
          quantity: item.quantity,
          price: unitPrice,
          variantId: item.variantId,
          colorId: item.selectedVariantData?.colorId ?? null,
          sizeId: item.selectedVariantData?.sizeId ?? null,
          subtotal: roundCurrency(unitPrice * item.quantity),
        };
      }),
      coupon: appliedCoupon
        ? {
            code: appliedCoupon.code,
            discountAmount: appliedCoupon.discountAmount,
          }
        : null,
      referral: affiliateInfo
        ? {
            affiliateId: affiliateInfo?.id || null,
            Code: affiliateInfo.referralCode,
            discount: finalAffiliateDiscount,
          }
        : null,
      charity: {
        amount: donation,
        email: emailToUse,
        name: isAuthenticated
          ? session?.user?.name
          : `${guestForm.firstName.trim()} ${guestForm.lastName.trim()}`.trim(),
        anonymous: false,
      },
    };

    if (isAuthenticated) {
      const result = await orderService.create(token, orderPayload);
      if (!result?.success) {
        throw new Error(result?.message || "Failed to place order.");
      }

      try {
        await cartService.clear(token);
        localCartService.clear();
      } catch (clearErr) {
        console.error("Cart clear post-order failed:", clearErr);
      }
      await refreshCart();

      const orderId = result.data?.id || result.data?.order?.id;
      router.push(`/order-success/${orderId}`);
      return;
    }

    // True account-free guest checkout --antigravity
    const result = await submitGuestOrder(orderPayload);
    const createdOrder = result?.data?.order;
    const orderNumber = createdOrder?.orderNumber || createdOrder?.id || result?.data?.id;

    try {
      sessionStorage.setItem(
        GUEST_LAST_ORDER_STORAGE_KEY,
        JSON.stringify({
          orderNumber,
          guestEmail: createdOrder?.guestEmail || emailToUse,
          invoiceUrl: result?.data?.invoiceUrl || null,
        })
      );
      sessionStorage.removeItem(GUEST_EXPRESS_STORAGE_KEY);
      sessionStorage.removeItem(GUEST_FORM_STORAGE_KEY);
    } catch {}

    // If guest checked out via fallback guest cart (not express item), clear local cart cleanly
    if (!isUsingExpressItem) {
      try {
        localCartService.clear();
        await refreshCart();
      } catch {}
    }

    router.push(`/order-success/${encodeURIComponent(String(orderNumber))}`);
  };

  const handleStripeSuccess = async (pi: PaymentIntent) => {
    try {
      setCheckoutLoading(true);
      setStripeOpen(false);
      await finalizeOrder({
        paymentMethod: "stripe",
        paymentStatus: pi.status,
        transactionId: pi.id,
        paymentResponse: pi,
      });
    } catch (err: any) {
      console.error("Stripe order creation failed:", err);
      setErrorMsg(
        err?.message || "Something went wrong while processing your card order."
      );
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handlePaymentSuccess = async (details: any) => {
    try {
      setCheckoutLoading(true);
      const paypalOrderId = details?.id;
      const paymentStatus = details?.status?.toLowerCase() || "completed";
      await finalizeOrder({
        paymentMethod: "paypal",
        paymentStatus,
        transactionId: paypalOrderId,
        paymentResponse: details,
      });
    } catch (err: any) {
      console.error("PayPal order creation failed:", err);
      setErrorMsg(err?.message || "Something went wrong while processing your PayPal order.");
    } finally {
      setCheckoutLoading(false);
    }
  };

  const handleCODConfirm = async () => {
    try {
      setCheckoutLoading(true);
      setCodOpen(false);
      const codTxnId = `COD-${Date.now()}-${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
      await finalizeOrder({
        paymentMethod: "cod",
        paymentStatus: "pending",
        transactionId: codTxnId,
        paymentResponse: {
          method: "Cash on Delivery",
          type: "COD",
          confirmedAt: new Date().toISOString(),
        },
      });
    } catch (err: any) {
      console.error("COD order creation failed:", err);
      setErrorMsg(
        err?.message || "Something went wrong while placing your Cash on Delivery order."
      );
    } finally {
      setCheckoutLoading(false);
    }
  };

  // Validate delivery info (inline guest form or saved address) + cart before opening payment --antigravity
  const handlePaymentBtn = async (paymentType: "card" | "paypal" | "cod") => {
    if (isAuthenticated) {
      if (!selectedAddress) {
        setErrorMsg("Please select a delivery address.");
        return;
      }
      const emailToUse = selectedAddress.email || session?.user?.email || "";
      if (!isValidEmail(emailToUse)) {
        setErrorMsg("Please enter a valid email address before completing checkout.");
        return;
      }
      if (paymentType === "cod" && (!selectedAddress.phone || selectedAddress.phone.trim() === "")) {
        setErrorMsg(
          "A contact phone number is required for Cash on Delivery so the courier can reach you."
        );
        return;
      }
    } else {
      const validation = validateGuestForm(guestForm);
      if (!validation.valid) {
        setGuestFormErrors(validation.errors);
        setErrorMsg(validation.firstError || "Please complete all required delivery details.");
        const firstInvalidField = Object.keys(validation.errors)[0];
        if (firstInvalidField && typeof document !== "undefined") {
          const el = document.querySelector<HTMLElement>(`[name="${firstInvalidField}"]`);
          el?.scrollIntoView({ behavior: "smooth", block: "center" });
          el?.focus?.();
        }
        return;
      }
      setGuestFormErrors({});
    }

    try {
      // Only sync/validate persistent cart when checking out from CartContext (not direct guest express item)
      if (!isUsingExpressItem) {
        const syncResponse = await cartService.syncCart(token, cart);

        if (!syncResponse.success) {
          setErrorMsg("Something went wrong while syncing your cart. Please refresh.");
          return;
        }

        const { changes } = syncResponse;
        const hasChanges =
          changes.removed > 0 || changes.priceUpdated > 0 || changes.quantityUpdated > 0;

        if (hasChanges) {
          const changedItems = [];
          if (changes.removed > 0) {
            changedItems.push({
              name: "Removed Items",
              issues: [`${changes.removed} item(s) removed because they are no longer available.`],
            });
          }
          if (changes.quantityUpdated > 0) {
            changedItems.push({
              name: "Quantity Adjusted",
              issues: [
                `${changes.quantityUpdated} item(s) had reduced stock; quantities adjusted.`,
              ],
            });
          }
          if (changes.priceUpdated > 0) {
            changedItems.push({
              name: "Price Updated",
              issues: [`${changes.priceUpdated} item(s) had a price change.`],
            });
          }
          setUnavailableItems(changedItems);
          setShowUnavailableAlert(true);
          await refreshCart();
          return;
        }

        await refreshCart();
        const validation = await cartService.validateStock(token);
        if (!validation.success && validation.unavailableItems?.length > 0) {
          setUnavailableItems(validation.unavailableItems);
          setShowUnavailableAlert(true);
          return;
        }
      }

      if (paymentType === "paypal") {
        setPaypalOpen(true);
      } else if (paymentType === "card") {
        setStripeOpen(true);
      } else if (paymentType === "cod") {
        setCodOpen(true);
      }
    } catch (err: any) {
      console.error("Payment preparation error:", err);
      setErrorMsg(err?.message || "Unable to process checkout right now.");
    }
  };

  const getItemImage = (item: any) => {
    if (item?.selectedVariantData?.variantImages?.length) {
      const first = item.selectedVariantData.variantImages[0];
      return typeof first === "string" ? first : first?.url || "/images/placeholder.png";
    }
    if (item?.product?.productimage?.length) {
      const first = item.product.productimage[0];
      return typeof first === "string" ? first : first?.url || "/images/placeholder.png";
    }
    return "/images/placeholder.png";
  };

  // Avoid empty-state flash while sessionStorage or cart hydrates --antigravity
  const isHydratingCheckout =
    (!expressHydrated && !isAuthenticated) ||
    (sessionStatus === "loading" && checkoutItems.length === 0) ||
    (cartLoading && checkoutItems.length === 0);

  if (isHydratingCheckout) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center bg-[var(--background)]">
        <Loader />
      </div>
    );
  }

  if (checkoutItems.length === 0)
    return (
      <div className="min-h-[70vh] bg-[var(--background)] flex items-center justify-center px-4 py-20 font-sans">
        <section className="max-w-md w-full bg-white border border-stone-200 rounded-2xl text-center py-12 px-8">
          <div className="w-14 h-14 mx-auto flex items-center justify-center rounded-full bg-[var(--surface-muted)] border border-stone-200 mb-5">
            <ShoppingBag size={24} className="text-[#b08a78]" strokeWidth={1.5} />
          </div>
          <h2 className="font-serif text-2xl font-normal mb-2 text-[#0a0808]">
            Your checkout is empty
          </h2>
          <p className="text-sm text-stone-500 mb-7">
            Select a piece from our collection to proceed directly to checkout.
          </p>
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-medium text-white bg-[#0a0808] px-6 py-3 rounded-lg hover:bg-[#221f1e] transition-colors"
          >
            <ArrowLeft size={15} />
            Continue Shopping
          </Link>
        </section>
      </div>
    );

  const codModalAddress = isAuthenticated ? selectedAddress : guestForm;

  return (
    <>
      <div className="min-h-screen bg-[var(--background)] py-8 md:py-12 font-sans">
        <section className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8">
          {/* Editorial Page Header */}
          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3 mb-8 pb-5 border-b border-stone-200">
            <div>
              <Link
                href={isUsingExpressItem && expressItem?.slug ? `/products/${expressItem.slug}` : "/"}
                className="inline-flex items-center gap-1.5 text-xs text-stone-500 hover:text-[#0a0808] transition-colors mb-2"
              >
                <ArrowLeft size={13} />
                <span>{isUsingExpressItem ? "Back to product" : "Continue shopping"}</span>
              </Link>
              <h1 className="font-serif text-3xl md:text-4xl font-normal text-[#0a0808] tracking-tight">
                Checkout
              </h1>
            </div>
            <div className="flex items-center gap-1.5 text-xs text-stone-500">
              <Lock size={13} className="text-[#b08a78]" />
              <span>Encrypted checkout &bull; GBP (£)</span>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Column: Contact & Delivery + Items */}
            <div className="lg:col-span-7 space-y-6">
              <div className="bg-white rounded-2xl p-6 sm:p-8 border border-stone-200">
                {!isAuthenticated ? (
                  <GuestCheckoutForm
                    values={guestForm}
                    errors={guestFormErrors}
                    onChange={setGuestForm}
                    onClearFieldError={(field) =>
                      setGuestFormErrors((prev) => {
                        const next = { ...prev };
                        delete next[field];
                        return next;
                      })
                    }
                    disabled={checkoutLoading}
                  />
                ) : (
                  <>
                    <div className="flex justify-between items-center pb-4 mb-5 border-b border-stone-200">
                      <h2 className="font-serif text-xl font-normal text-[#0a0808]">
                        Delivery Address
                      </h2>
                    </div>

                    {addresses.length === 0 ? (
                      <div className="text-center py-10 px-6 border border-stone-200 rounded-xl bg-[var(--background)]">
                        <p className="text-base font-medium text-[#0a0808] mb-2">
                          No saved addresses found
                        </p>
                        <p className="text-sm text-stone-500 mb-6">
                          Add a delivery address to complete your order.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAddress(null);
                            setShowAddressModal(true);
                          }}
                          className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#0a0808] text-white text-sm font-medium hover:bg-[#221f1e] transition-colors cursor-pointer"
                        >
                          <PlusCircle size={16} />
                          Add New Address
                        </button>
                      </div>
                    ) : (
                      (() => {
                        const active = selectedAddress || addresses[0];
                        if (!active) return null;
                        return (
                          <div className="p-5 rounded-xl border border-stone-200 bg-[var(--background)]">
                            <div className="flex items-start justify-between gap-4">
                              <div className="flex items-start gap-3.5">
                                <div className="w-9 h-9 flex items-center justify-center rounded-full bg-white border border-stone-200 text-[#b08a78] shrink-0 mt-0.5">
                                  <MapPin size={17} />
                                </div>
                                <div className="space-y-1">
                                  <div className="flex items-center gap-2.5 flex-wrap">
                                    <span className="text-sm font-semibold text-[#0a0808]">
                                      {active.firstName} {active.lastName}
                                    </span>
                                    {active.phone && (
                                      <span className="text-xs text-stone-500">
                                        {active.phone}
                                      </span>
                                    )}
                                    {active.isDefault && (
                                      <span className="text-[10px] font-medium uppercase tracking-wider bg-[#b08a78]/15 text-[#967262] border border-[#b08a78]/30 px-2 py-0.5 rounded">
                                        Default
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-xs text-stone-600 leading-relaxed">
                                    {active.address1}
                                    {active.address2 ? `, ${active.address2}` : ""}, {active.city},{" "}
                                    {active.country} {active.postalCode}
                                  </p>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={handleOpenAddressDrawer}
                                className="text-xs font-medium text-[#b08a78] hover:text-[#967262] uppercase tracking-wider flex items-center gap-1.5 transition shrink-0 py-1.5 px-3 rounded-lg hover:bg-white cursor-pointer"
                              >
                                <Edit3 size={14} />
                                <span>Change</span>
                              </button>
                            </div>
                          </div>
                        );
                      })()
                    )}
                  </>
                )}
              </div>

              {/* Order Items Card */}
              <div className="bg-white rounded-2xl p-6 sm:p-8 border border-stone-200">
                <div className="flex items-center justify-between pb-4 mb-5 border-b border-stone-200">
                  <h2 className="font-serif text-xl font-normal text-[#0a0808]">
                    Order Items
                  </h2>
                  <span className="text-xs text-stone-500">
                    {checkoutItems.length} {checkoutItems.length === 1 ? "item" : "items"}
                  </span>
                </div>

                <div className="divide-y divide-stone-200">
                  {checkoutItems.map((item: any, i: number) => {
                    const unitPrice =
                      item.selectedVariantData?.price ?? item.product?.sellingPrice ?? 0;
                    const maxStock =
                      item.selectedVariantData?.availableStock &&
                      item.selectedVariantData.availableStock > 0
                        ? item.selectedVariantData.availableStock
                        : 99;

                    return (
                      <div
                        key={`${item.productId}-${item.variantId || i}`}
                        className="flex items-start gap-4 py-4 first:pt-0 last:pb-0"
                      >
                        <div className="relative w-20 h-24 border border-stone-200 rounded-lg overflow-hidden bg-[var(--surface-muted)] shrink-0">
                          <Image
                            src={getItemImage(item)}
                            alt={item.product?.title || "Product"}
                            fill
                            unoptimized
                            sizes="80px"
                            className="object-cover"
                          />
                        </div>

                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-[#0a0808] leading-snug line-clamp-2">
                            {item.product?.title}
                          </p>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-xs text-stone-500">
                            {item.selectedVariantData?.sizeName && (
                              <span>
                                Size:{" "}
                                <span className="text-[#0a0808]">
                                  {item.selectedVariantData.sizeName}
                                </span>
                              </span>
                            )}
                            {item.selectedVariantData?.colorName && (
                              <span className="inline-flex items-center gap-1.5">
                                Color:{" "}
                                <span className="text-[#0a0808]">
                                  {item.selectedVariantData.colorName}
                                </span>
                                {item.selectedVariantData?.hexCode && (
                                  <span
                                    className="inline-block w-3 h-3 rounded-full border border-stone-300"
                                    style={{ backgroundColor: item.selectedVariantData.hexCode }}
                                  />
                                )}
                              </span>
                            )}
                            {!isUsingExpressItem && (
                              <span>
                                Qty: <span className="text-[#0a0808]">{item.quantity}</span>
                              </span>
                            )}
                          </div>

                          {isUsingExpressItem && (
                            <div className="mt-3 inline-flex items-center border border-stone-200 rounded-lg bg-white">
                              <button
                                type="button"
                                onClick={() => handleExpressQuantityChange(-1)}
                                disabled={item.quantity <= 1 || checkoutLoading}
                                className="w-8 h-8 flex items-center justify-center text-stone-600 hover:text-[#0a0808] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                                aria-label="Decrease quantity"
                              >
                                <Minus size={13} />
                              </button>
                              <span className="w-8 text-center text-xs font-semibold text-[#0a0808] select-none">
                                {item.quantity}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleExpressQuantityChange(1)}
                                disabled={item.quantity >= maxStock || checkoutLoading}
                                className="w-8 h-8 flex items-center justify-center text-stone-600 hover:text-[#0a0808] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                                aria-label="Increase quantity"
                              >
                                <Plus size={13} />
                              </button>
                            </div>
                          )}
                        </div>

                        <div className="flex flex-col items-end justify-between shrink-0 self-stretch">
                          <div className="text-sm font-semibold text-[#0a0808] whitespace-nowrap">
                            {formatGBP(unitPrice * item.quantity)}
                          </div>
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.productId, item.variantId)}
                            disabled={
                              removingItemId === `${item.productId}-${item.variantId || 0}`
                            }
                            className="text-xs text-stone-400 hover:text-red-600 flex items-center gap-1 transition-colors disabled:opacity-50 mt-2 cursor-pointer"
                            title="Remove item from checkout"
                          >
                            <Trash2 size={13} />
                            <span>
                              {removingItemId === `${item.productId}-${item.variantId || 0}`
                                ? "Removing..."
                                : "Remove"}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right Column: Sticky Order Summary & Payment Actions */}
            <aside className="lg:col-span-5 lg:sticky lg:top-24 h-fit bg-white p-6 sm:p-8 rounded-2xl border border-stone-200">
              <h2 className="font-serif text-xl font-normal text-[#0a0808] pb-4 mb-5 border-b border-stone-200">
                Order Summary
              </h2>

              <div className="space-y-4 text-[#0a0808] mb-6">
                {/* Summary Line Items with Inline Qty Adjuster for Express Guest Item --antigravity */}
                <div className="space-y-3">
                  {checkoutItems.map((i: any, index: number) => {
                    const unitPrice = i.selectedVariantData?.price ?? i.product?.sellingPrice ?? 0;
                    const maxStock =
                      i.selectedVariantData?.availableStock &&
                      i.selectedVariantData.availableStock > 0
                        ? i.selectedVariantData.availableStock
                        : 99;

                    return (
                      <div
                        key={`summary-${i.productId}-${i.variantId || index}`}
                        className="flex items-start justify-between gap-3 text-sm"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-[#0a0808] leading-snug line-clamp-1">
                            {i.product?.title}
                          </p>
                          {isUsingExpressItem ? (
                            <div className="mt-1.5 flex items-center gap-2">
                              <span className="text-[11px] uppercase tracking-wider text-stone-500">
                                Qty
                              </span>
                              <div className="inline-flex items-center border border-stone-200 rounded-md bg-[var(--background)]">
                                <button
                                  type="button"
                                  data-testid="summary-qty-decrease"
                                  onClick={() => handleExpressQuantityChange(-1)}
                                  disabled={i.quantity <= 1 || checkoutLoading}
                                  className="w-6 h-6 flex items-center justify-center text-stone-600 hover:text-[#0a0808] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                                  aria-label="Decrease order summary quantity"
                                >
                                  <Minus size={11} />
                                </button>
                                <span
                                  data-testid="summary-qty-value"
                                  className="w-7 text-center text-xs font-semibold text-[#0a0808] select-none"
                                >
                                  {i.quantity}
                                </span>
                                <button
                                  type="button"
                                  data-testid="summary-qty-increase"
                                  onClick={() => handleExpressQuantityChange(1)}
                                  disabled={i.quantity >= maxStock || checkoutLoading}
                                  className="w-6 h-6 flex items-center justify-center text-stone-600 hover:text-[#0a0808] disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                                  aria-label="Increase order summary quantity"
                                >
                                  <Plus size={11} />
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="text-xs text-stone-500 mt-0.5">Qty: {i.quantity}</p>
                          )}
                        </div>
                        <span className="font-medium text-[#0a0808] whitespace-nowrap">
                          {formatGBP(unitPrice * i.quantity)}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {/* Coupon Input */}
                <div className="pt-4 border-t border-stone-200">
                  <label
                    htmlFor="checkout-coupon-input"
                    className="block text-[11px] font-medium uppercase tracking-[0.08em] text-stone-600 mb-1.5"
                  >
                    Promo Code
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="checkout-coupon-input"
                      type="text"
                      placeholder="Enter code"
                      value={couponCode}
                      onChange={(e) => setCouponCode(e.target.value.toUpperCase())}
                      className="no-focus-ring border border-stone-200 focus:border-[#0a0808] rounded-lg px-3.5 h-10 flex-1 text-sm text-[#0a0808] placeholder:text-stone-400 focus:outline-none"
                    />
                    <button
                      onClick={handleApplyCoupon}
                      type="button"
                      className="bg-[#0a0808] hover:bg-[#221f1e] text-white px-4 h-10 rounded-lg text-xs font-medium uppercase tracking-wider transition-colors cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>

                  {couponError && (
                    <p className="text-xs text-red-600 mt-2">{couponError}</p>
                  )}

                  {appliedCoupon && (
                    <div className="flex items-center justify-between gap-2 bg-[var(--background)] border border-stone-200 rounded-lg px-3 py-2 mt-2.5 text-xs text-[#0a0808]">
                      <span className="flex items-center gap-1.5">
                        <CheckCircle size={14} className="text-emerald-700 shrink-0" />
                        <span>
                          <b>{appliedCoupon.code}</b> applied (
                          {appliedCoupon.discountType === "percentage"
                            ? `${appliedCoupon.discountValue}% off`
                            : `${formatGBP(appliedCoupon.discountValue)} off`}
                          )
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setAppliedCoupon(null);
                          setDiscountAmount(0);
                          setCouponCode("");
                        }}
                        className="text-stone-400 hover:text-[#0a0808] cursor-pointer"
                        aria-label="Remove coupon"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  )}
                </div>

                {/* Optional Charity Donation */}
                <div className="pt-2">
                  <label
                    htmlFor="checkout-charity-input"
                    className="block text-[11px] font-medium uppercase tracking-[0.08em] text-stone-600 mb-1.5"
                  >
                    Charity Donation{" "}
                    <span className="text-stone-400 normal-case tracking-normal">(Optional)</span>
                  </label>
                  <input
                    id="checkout-charity-input"
                    type="number"
                    min="0"
                    step="0.01"
                    value={charityAmount}
                    onChange={(e) => {
                      const value = e.target.value;
                      if (value === "" || parseFloat(value) >= 0) {
                        setCharityAmount(value);
                      }
                    }}
                    onBlur={(e) => {
                      if (e.target.value === "") return;
                      const value = parseFloat(e.target.value || "0");
                      setCharityAmount(value > 0 ? value.toString() : "");
                    }}
                    className="no-focus-ring border border-stone-200 focus:border-[#0a0808] rounded-lg px-3.5 h-10 w-full text-sm text-[#0a0808] placeholder:text-stone-400 focus:outline-none"
                    placeholder="e.g. 2.00"
                  />
                </div>

                {/* Price Breakdown */}
                <div className="pt-4 border-t border-stone-200 space-y-2.5 text-sm">
                  <div className="flex justify-between text-stone-600">
                    <span>Subtotal</span>
                    <span className="text-[#0a0808]">{formatGBP(activeSubtotal)}</span>
                  </div>

                  {affiliateInfo && finalAffiliateDiscount > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Affiliate Discount ({affiliateInfo.shareCommission}%)</span>
                      <span>-{formatGBP(finalAffiliateDiscount)}</span>
                    </div>
                  )}

                  {appliedCoupon && finalCouponDiscount > 0 && (
                    <div className="flex justify-between text-emerald-700">
                      <span>Coupon ({appliedCoupon.code})</span>
                      <span>-{formatGBP(finalCouponDiscount)}</span>
                    </div>
                  )}

                  <div className="flex justify-between items-start text-stone-600">
                    <div>
                      <span>Shipping ({currentCountry})</span>
                      <p className="text-[11px] text-stone-400 mt-0.5">
                        {shippingInfo.isFree
                          ? "Complimentary shipping applied"
                          : `${formatGBP(shippingInfo.remainingForFree)} away from free shipping`}
                      </p>
                    </div>
                    <span
                      className={`font-medium ${
                        shippingInfo.isFree ? "text-emerald-700" : "text-[#0a0808]"
                      }`}
                    >
                      {shippingInfo.isFree ? "Free" : formatGBP(shippingFee)}
                    </span>
                  </div>

                  {donation > 0 && (
                    <div className="flex justify-between text-stone-600">
                      <span>Charity Donation</span>
                      <span className="text-[#0a0808]">{formatGBP(donation)}</span>
                    </div>
                  )}

                  <div className="pt-3 border-t border-stone-200 flex justify-between items-baseline">
                    <span className="text-base font-medium text-[#0a0808]">Total</span>
                    <span className="text-xl font-semibold text-[#0a0808]">
                      {formatGBP(grandTotal)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Payment Buttons */}
              <div className="space-y-2.5">
                <button
                  type="button"
                  onClick={() => handlePaymentBtn("card")}
                  disabled={checkoutLoading}
                  className="w-full h-12 rounded-lg font-medium bg-[#0a0808] hover:bg-[#221f1e] text-white text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <CreditCard size={16} />
                  <span>Pay with Card</span>
                </button>

                <button
                  type="button"
                  onClick={() => handlePaymentBtn("paypal")}
                  disabled={checkoutLoading}
                  className="w-full h-12 rounded-lg font-medium border border-stone-300 bg-white hover:border-[#0a0808] text-[#0a0808] text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M7.076 21.337H2.47a.641.641 0 0 1-.633-.74L4.944 3.72a.78.78 0 0 1 .77-.655h6.72c2.97 0 5.17.653 6.19 1.836 1.05 1.218 1.15 3.003.3 5.46-.86 2.493-2.58 4.195-5.11 5.06-1.04.356-2.31.536-3.79.536H7.95a.78.78 0 0 0-.77.655l-.104.685z" />
                  </svg>
                  <span>Pay with PayPal</span>
                </button>

                <button
                  type="button"
                  onClick={() => handlePaymentBtn("cod")}
                  disabled={checkoutLoading}
                  className="w-full h-12 rounded-lg font-medium border border-[#b08a78] bg-[#b08a78]/10 hover:bg-[#b08a78] text-[#0a0808] hover:text-white text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Banknote size={17} />
                  <span>Cash on Delivery (COD)</span>
                </button>
              </div>

              <PaypalModal
                open={paypalOpen}
                total={grandTotal}
                onClose={() => setPaypalOpen(false)}
                onSuccess={handlePaymentSuccess}
              />
            </aside>
          </div>
        </section>
      </div>

      {errorMsg && <ErrorAlert message={errorMsg} onClose={() => setErrorMsg(null)} />}

      {showUnavailableAlert && (
        <UnavailableStockAlert
          unavailableItems={unavailableItems}
          onClose={() => setShowUnavailableAlert(false)}
        />
      )}

      {checkoutLoading && <Loader message="Processing your order..." />}

      {/* Stripe Payment Modal: Guest modal passes receipt_email, Auth modal preserves saved cards --antigravity */}
      {isAuthenticated ? (
        <StripePaymentModal
          open={stripeOpen}
          onClose={() => setStripeOpen(false)}
          amount={grandTotal}
          customerId={session?.user?.stripeCustomerId ?? null}
          onSuccess={(result) => handleStripeSuccess(result)}
        />
      ) : (
        <GuestStripePaymentModal
          open={stripeOpen}
          onClose={() => setStripeOpen(false)}
          amount={grandTotal}
          guestEmail={guestForm.email}
          onSuccess={(result) => handleStripeSuccess(result)}
        />
      )}

      <CODConfirmationModal
        open={codOpen}
        onClose={() => setCodOpen(false)}
        onConfirm={handleCODConfirm}
        loading={checkoutLoading}
        amount={grandTotal}
        address={codModalAddress}
      />

      {/* Address Slide-over Drawer Backdrop (Logged-in users) */}
      {isAddressDrawerOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-[120] backdrop-blur-[2px] transition-opacity duration-300"
          onClick={() => setIsAddressDrawerOpen(false)}
        />
      )}

      {/* Address Slide-over Drawer (Logged-in users) */}
      <div
        className={`fixed inset-y-0 right-0 z-[130] w-full sm:w-[480px] md:w-[520px] max-w-full bg-white shadow-2xl flex flex-col transform transition-transform duration-300 ease-in-out ${
          isAddressDrawerOpen ? "translate-x-0" : "translate-x-full"
        }`}
        role="dialog"
        aria-modal="true"
        aria-label="Shipping Address Drawer"
      >
        <div className="px-6 py-5 border-b border-stone-200 flex items-center justify-between bg-white shrink-0">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsAddressDrawerOpen(false)}
              className="p-1.5 rounded-full text-stone-500 hover:text-[#0a0808] hover:bg-stone-100 transition cursor-pointer"
              aria-label="Close drawer"
            >
              <X size={20} />
            </button>
            <h3 className="font-serif text-lg font-normal text-[#0a0808]">
              Shipping Address
            </h3>
          </div>
          <button
            type="button"
            onClick={() => {
              setEditingAddress(null);
              setShowAddressModal(true);
            }}
            className="text-xs sm:text-sm font-medium text-[#b08a78] hover:text-[#967262] flex items-center gap-1.5 cursor-pointer transition py-1 px-2.5 rounded-lg hover:bg-[#b08a78]/10"
          >
            <Plus size={15} />
            <span>Add new address</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
          {addresses.length === 0 ? (
            <div className="text-center py-16 text-stone-500 space-y-3">
              <MapPin size={36} className="mx-auto text-stone-300" />
              <p className="text-sm font-medium text-stone-600">No saved addresses found.</p>
              <button
                type="button"
                onClick={() => {
                  setEditingAddress(null);
                  setShowAddressModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0a0808] text-white text-xs font-medium hover:bg-[#221f1e] transition cursor-pointer"
              >
                <Plus size={14} /> Add new address
              </button>
            </div>
          ) : (
            addresses.map((address) => {
              const isSelected =
                (tempAddressId ?? selectedAddress?.id ?? addresses[0]?.id) === address.id;
              return (
                <div
                  key={address.id}
                  onClick={() => setTempAddressId(address.id)}
                  className={`p-4 sm:p-5 rounded-xl border transition-all cursor-pointer relative ${
                    isSelected
                      ? "border-[#b08a78] bg-[var(--background)]"
                      : "border-stone-200 hover:border-stone-300 bg-white"
                  }`}
                >
                  <div className="flex items-start gap-3.5">
                    <input
                      type="radio"
                      name="drawerAddressRadio"
                      checked={isSelected}
                      onChange={() => setTempAddressId(address.id)}
                      className="no-focus-ring mt-1 accent-[#0a0808] w-4 h-4 cursor-pointer shrink-0"
                    />
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm text-[#0a0808]">
                            {address.firstName} {address.lastName}
                          </span>
                          {address.phone && (
                            <span className="text-xs text-stone-500">{address.phone}</span>
                          )}
                          {address.isDefault && (
                            <span className="text-[10px] font-medium uppercase tracking-wider bg-[#b08a78]/15 text-[#967262] border border-[#b08a78]/30 px-2 py-0.5 rounded">
                              Default
                            </span>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditingAddress(address);
                            setShowAddressModal(true);
                          }}
                          className="text-xs font-medium text-[#b08a78] hover:text-[#967262] uppercase tracking-wider flex items-center gap-1 transition cursor-pointer py-1 px-2 rounded hover:bg-[#b08a78]/10 shrink-0 ml-auto"
                        >
                          <Edit3 size={13} />
                          <span>Edit</span>
                        </button>
                      </div>

                      <div className="text-xs text-stone-600 leading-relaxed space-y-0.5 pt-0.5">
                        <p>{address.address1}</p>
                        {address.address2 && address.address2 !== address.address1 && (
                          <p>{address.address2}</p>
                        )}
                        <p>
                          {address.city}, {address.country} {address.postalCode}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="px-6 py-4 border-t border-stone-200 bg-white flex items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setIsAddressDrawerOpen(false)}
            className="px-5 py-2.5 rounded-lg border border-stone-200 hover:border-stone-300 text-xs font-medium text-stone-700 uppercase tracking-wider transition cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              const target =
                addresses.find((a) => a.id === tempAddressId) || addresses[0];
              if (target) {
                setSelectedAddress({
                  ...target,
                  email: target.email || session?.user?.email || "",
                });
              }
              setIsAddressDrawerOpen(false);
            }}
            className="px-6 py-2.5 rounded-lg bg-[#0a0808] hover:bg-[#221f1e] text-white text-xs font-medium uppercase tracking-wider transition cursor-pointer"
          >
            Save
          </button>
        </div>
      </div>

      {/* Add / Edit Address Modal (Logged-in users) */}
      {showAddressModal && (
        <AddressForm
          onCancel={() => {
            setShowAddressModal(false);
            setEditingAddress(null);
          }}
          onSave={handleSaveAddress}
          initialData={editingAddress}
        />
      )}
    </>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-[60vh] flex items-center justify-center bg-[var(--background)]">
          <Loader />
        </div>
      }
    >
      <CheckoutPageContent />
    </Suspense>
  );
}
