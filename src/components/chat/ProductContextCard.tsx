"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import Link from "next/link";
import { ExternalLink, Tag, ShieldCheck } from "lucide-react";
import { formatGBP } from "@/lib/utils/shipping";
import { ProductContext } from "@/lib/services/chatService";

const VIDEO_EXT_RE = /\.(mp4|webm|mov|ogg|mkv|avi)(\?.*)?$/i;

function resolveSafeProductImage(src?: string | null): string {
  if (!src || typeof src !== "string") return "/placeholder.png";
  const trimmed = src.trim();
  if (!trimmed || VIDEO_EXT_RE.test(trimmed)) return "/placeholder.png";
  return trimmed;
}

interface ProductContextCardProps {
  product: ProductContext;
  onSendAsMessage?: () => void;
  isPinned?: boolean;
}

export default function ProductContextCard({
  product,
  onSendAsMessage,
  isPinned = false,
}: ProductContextCardProps) {
  const [imgSrc, setImgSrc] = useState<string>(() => resolveSafeProductImage(product?.image));

  useEffect(() => {
    setImgSrc(resolveSafeProductImage(product?.image));
  }, [product?.image]);

  if (!product) return null;

  const priceFormatted = formatGBP(product.price);

  return (
    <div
      className={`relative flex items-center gap-3 p-3 rounded-2xl transition-all ${
        isPinned
          ? "bg-white/95 border border-red-100 shadow-2xs"
          : "bg-white border border-gray-200/80 shadow-2xs hover:border-[#E82C3F]/40"
      }`}
    >
      {/* Product Image Thumbnail */}
      <Link
        href={product.slug ? `/products/${product.slug}` : "#"}
        target="_blank"
        className="relative w-14 h-14 rounded-xl overflow-hidden bg-white border border-gray-200 shrink-0 group"
      >
        <Image
          src={imgSrc}
          alt={product.title}
          fill
          sizes="56px"
          unoptimized
          onError={() => {
            if (imgSrc !== "/placeholder.png") {
              setImgSrc("/placeholder.png");
            }
          }}
          className="object-contain p-1 group-hover:scale-105 transition-transform"
        />
      </Link>

      {/* Product Info */}
      <div className="flex-1 min-w-0">
        {isPinned && (
          <div className="flex items-center gap-1.5 mb-1">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-50 text-[#E82C3F] text-[10px] font-bold tracking-wide border border-red-200/60">
              <Tag size={10} className="text-[#E82C3F]" />
              REFERENCED PRODUCT
            </span>
          </div>
        )}
        <Link
          href={product.slug ? `/products/${product.slug}` : "#"}
          target="_blank"
          className="font-bold text-xs sm:text-sm text-gray-900 hover:text-[#E82C3F] transition line-clamp-1"
        >
          {product.title}
        </Link>
        <div className="flex items-center gap-2 mt-0.5">
          <span className="text-xs sm:text-sm font-black text-[#009639]">
            {priceFormatted}
          </span>
          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200/60">
            <ShieldCheck size={10} /> Verified
          </span>
        </div>
      </div>

      {/* Actions */}
      <div className="flex items-center gap-1.5 shrink-0">
        {onSendAsMessage && (
          <button
            type="button"
            onClick={onSendAsMessage}
            className="px-2.5 py-1 text-[11px] font-bold rounded-lg bg-[#E82C3F] text-white hover:bg-[#c92233] transition shadow-2xs"
            title="Attach to message"
          >
            Attach
          </button>
        )}
        <Link
          href={product.slug ? `/products/${product.slug}` : "#"}
          target="_blank"
          className="p-1.5 rounded-lg text-gray-400 hover:text-[#E82C3F] hover:bg-red-50 transition"
          title="Open product page in new tab"
        >
          <ExternalLink size={15} />
        </Link>
      </div>
    </div>
  );
}
