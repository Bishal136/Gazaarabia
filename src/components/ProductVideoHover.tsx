"use client";

import React, { useEffect, useRef, useState } from "react";
import { isDirectVideoFile, getHoverEmbedVideoUrl } from "@/lib/utils/productVideo";

interface ProductVideoHoverProps {
  /** Video URL from product or variant (can be MP4 file or YouTube/Vimeo link) */
  videoUrl?: string | null;
  /** Whether the parent product card is currently being hovered */
  isHovered: boolean;
  /** Optional custom CSS classes for the container */
  className?: string;
}

/**
 * ProductVideoHover
 *
 * Smoothly plays a product preview video when a user hovers over a product card.
 * Cleanly renders only the video itself without any "Video" or "PLAYING" text badges.
 *
 * Supports:
 * - Direct MP4 / WebM video files via HTML5 <video> (muted, looping, playsInline)
 * - YouTube and Vimeo URLs via autoplaying, muted embed iframes
 *
 * Features:
 * - Zero network overhead before hover (preload="none")
 * - Safe play() promise handling to prevent AbortError
 * - Fallback to hiding gracefully on media error
 * - pointer-events-none so clicking anywhere on the card opens the product details page
 */
export default function ProductVideoHover({
  videoUrl,
  isHovered,
  className = "",
}: ProductVideoHoverProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [hasError, setHasError] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);

  const isDirect = Boolean(videoUrl && isDirectVideoFile(videoUrl));
  const embedUrl = videoUrl && !isDirect ? getHoverEmbedVideoUrl(videoUrl) : null;

  // Reset media error / play state when videoUrl changes (always run hooks unconditionally) --antigravity
  useEffect(() => {
    setHasError(false);
    setIsPlaying(false);
  }, [videoUrl]);

  // Manage playback for direct HTML5 video (must execute before any early return) --antigravity
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoUrl || hasError || !isDirect || !videoEl) return;

    let cancelled = false;

    if (isHovered) {
      // Begin playback on hover
      const playPromise = videoEl.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            if (!cancelled) setIsPlaying(true);
          })
          .catch(() => {
            // Autoplay might be temporarily blocked or aborted if user rapidly leaves
            if (!cancelled) setIsPlaying(false);
          });
      }
    } else {
      // Pause and rewind to start when mouse leaves
      try {
        videoEl.pause();
        videoEl.currentTime = 0;
      } catch {
        // Ignored
      }
      setIsPlaying(false);
    }

    return () => {
      cancelled = true;
    };
  }, [isHovered, isDirect, videoUrl, hasError]);

  // If no video URL or an error occurred while loading, render nothing
  if (!videoUrl || hasError) {
    return null;
  }

  const trimmedClassName = className.trim().replace(/\s+/g, " ");
  const videoClassName = [
    "absolute inset-0 w-full h-full object-cover transition-opacity duration-300 pointer-events-none",
    isHovered && isPlaying ? "opacity-100 z-10" : "opacity-0 z-0",
    trimmedClassName,
  ]
    .filter(Boolean)
    .join(" ");

  const embedWrapperClassName = [
    "absolute inset-0 w-full h-full overflow-hidden z-10 pointer-events-none bg-black transition-opacity duration-300",
    trimmedClassName,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <>
      {/* --- Direct HTML5 Video Player --- */}
      {isDirect && (
        <video
          ref={videoRef}
          src={videoUrl}
          muted
          loop
          playsInline
          preload="none"
          suppressHydrationWarning
          onError={() => setHasError(true)}
          className={videoClassName}
        />
      )}

      {/* --- YouTube / Vimeo Embedded Video Player --- */}
      {/* Only rendered into DOM during active hover to save network bandwidth */}
      {!isDirect && embedUrl && isHovered && (
        <div className={embedWrapperClassName}>
          <iframe
            src={embedUrl}
            className="w-full h-full scale-[1.35] pointer-events-none"
            allow="autoplay; encrypted-media; picture-in-picture"
            tabIndex={-1}
            title="Product Video Preview"
          />
        </div>
      )}
    </>
  );
}
