"use client";

import { useEffect, useRef } from "react";

interface UseSmartChatPollingOptions {
  /** Whether polling should be enabled at all (e.g. authenticated & drawer open). */
  enabled: boolean;
  /** Async callback executed on each active tick and upon returning from background/idle. */
  onPoll: () => Promise<void> | void;
  /** Polling cadence in ms while the user is actively viewing the chat (default 5000ms). */
  intervalMs?: number;
  /** Inactivity threshold in ms after which polling pauses completely until user interacts (default 90000ms). */
  idleTimeoutMs?: number;
}

/**
 * Visibility- and activity-aware polling hook for live chat views.
 * - Immediately pauses when the browser tab is hidden (`document.hidden`) or window loses focus.
 * - Automatically pauses after `idleTimeoutMs` of no pointer/keyboard/scroll activity, preventing
 *   continuous server API traffic when the app is left open unattended.
 * - Prevents overlapping in-flight requests and performs an immediate catch-up sync when the user returns.
 */
export function useSmartChatPolling({
  enabled,
  onPoll,
  intervalMs = 5000,
  idleTimeoutMs = 90_000,
}: UseSmartChatPollingOptions) {
  const onPollRef = useRef(onPoll);
  onPollRef.current = onPoll;

  useEffect(() => {
    if (!enabled || typeof window === "undefined" || typeof document === "undefined") {
      return;
    }

    let timerId: ReturnType<typeof setInterval> | null = null;
    let inFlight = false;
    let lastActivityAt = Date.now();
    let isWindowFocused = document.hasFocus();
    let wasPaused = false;

    const isActivelyUsingApp = () => {
      if (document.hidden || !isWindowFocused) return false;
      return Date.now() - lastActivityAt < idleTimeoutMs;
    };

    const runPoll = async () => {
      if (inFlight || !isActivelyUsingApp()) return;
      inFlight = true;
      try {
        await onPollRef.current();
      } catch {
        // Polling errors are non-fatal; next active tick will retry
      } finally {
        inFlight = false;
      }
    };

    const stopTimer = () => {
      if (timerId !== null) {
        clearInterval(timerId);
        timerId = null;
      }
    };

    const startTimer = () => {
      if (timerId !== null) return;
      timerId = setInterval(() => {
        if (!isActivelyUsingApp()) {
          wasPaused = true;
          stopTimer();
          return;
        }
        runPoll();
      }, intervalMs);
    };

    const wakeAndResume = (triggerImmediateSync: boolean) => {
      lastActivityAt = Date.now();
      if (document.hidden || !isWindowFocused) return;
      const shouldSyncNow = triggerImmediateSync || wasPaused;
      wasPaused = false;
      startTimer();
      if (shouldSyncNow) {
        runPoll();
      }
    };

    let lastActivityStamp = 0;
    const handleUserActivity = () => {
      const now = Date.now();
      // Throttle passive mousemove/scroll events to once per second
      if (now - lastActivityStamp < 1000 && !wasPaused) return;
      lastActivityStamp = now;
      wakeAndResume(false);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        wasPaused = true;
        stopTimer();
      } else {
        isWindowFocused = document.hasFocus();
        if (isWindowFocused) {
          wakeAndResume(true);
        }
      }
    };

    const handleFocus = () => {
      isWindowFocused = true;
      if (!document.hidden) {
        wakeAndResume(true);
      }
    };

    const handleBlur = () => {
      isWindowFocused = false;
      wasPaused = true;
      stopTimer();
    };

    // Start only if currently visible and focused
    if (isActivelyUsingApp()) {
      startTimer();
    } else {
      wasPaused = true;
    }

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocus);
    window.addEventListener("blur", handleBlur);
    window.addEventListener("pointerdown", handleUserActivity, { passive: true });
    window.addEventListener("keydown", handleUserActivity, { passive: true });
    window.addEventListener("mousemove", handleUserActivity, { passive: true });
    window.addEventListener("touchstart", handleUserActivity, { passive: true });
    window.addEventListener("scroll", handleUserActivity, { passive: true });

    return () => {
      stopTimer();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocus);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("pointerdown", handleUserActivity);
      window.removeEventListener("keydown", handleUserActivity);
      window.removeEventListener("mousemove", handleUserActivity);
      window.removeEventListener("touchstart", handleUserActivity);
      window.removeEventListener("scroll", handleUserActivity);
    };
  }, [enabled, intervalMs, idleTimeoutMs]);
}
