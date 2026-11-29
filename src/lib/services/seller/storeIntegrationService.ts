import type { MultiChannelStoreStatus } from "@/types/store";

export interface ConnectWooCommercePayload {
  sellerId: number;
  siteUrl: string;
  consumerKey: string;
  consumerSecret: string;
}

export interface ConnectWooCommerceResponse {
  success: boolean;
  message?: string;
  error?: string;
}

export interface SyncWooCommerceResponse {
  success?: boolean;
  imported?: number;
  skipped?: number;
  error?: string;
}

async function parseJsonResponse<T>(
  res: Response,
  fallbackMessage: string
): Promise<T> {
  let payload: any = null;
  try {
    payload = await res.json();
  } catch {
    throw new Error(res.ok ? "Invalid server response" : fallbackMessage);
  }

  if (
    !res.ok ||
    payload?.success === false ||
    (typeof payload?.error === "string" && payload.error.length > 0)
  ) {
    throw new Error(payload?.error || payload?.message || fallbackMessage);
  }

  return payload as T;
}

export const storeIntegrationService = {
  async getStatus(
    token: string,
    sellerId?: number
  ): Promise<MultiChannelStoreStatus> {
    const query =
      sellerId !== undefined && sellerId !== null
        ? `?sellerId=${encodeURIComponent(String(sellerId))}`
        : "";

    const res = await fetch(`/api/seller/store/status${query}`, {
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    return parseJsonResponse<MultiChannelStoreStatus>(
      res,
      "Failed to fetch store integration status"
    );
  },

  async connectWooCommerce(
    token: string,
    payload: ConnectWooCommercePayload
  ): Promise<ConnectWooCommerceResponse> {
    const res = await fetch("/api/seller/store/connect", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        sellerId: payload.sellerId,
        storeType: "woocommerce",
        credentials: {
          siteUrl: payload.siteUrl.trim(),
          consumerKey: payload.consumerKey.trim(),
          consumerSecret: payload.consumerSecret.trim(),
        },
      }),
    });

    return parseJsonResponse<ConnectWooCommerceResponse>(
      res,
      "Failed to save WooCommerce credentials"
    );
  },

  async syncWooCommerce(
    token: string,
    sellerId: number
  ): Promise<SyncWooCommerceResponse> {
    const res = await fetch("/api/seller/store/sync", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ sellerId }),
    });

    return parseJsonResponse<SyncWooCommerceResponse>(
      res,
      "Failed to synchronize WooCommerce products"
    );
  },
};
