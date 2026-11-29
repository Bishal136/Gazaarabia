export interface SellerApiKeyRecord {
  id: number;
  sellerId?: number;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface ApiKeyListResponse {
  success: boolean;
  data: SellerApiKeyRecord[];
  message?: string;
}

export interface ApiKeyCreateResponse {
  success: boolean;
  data: SellerApiKeyRecord;
  rawKey: string;
  message?: string;
}

export interface ApiKeyRevokeResponse {
  success: boolean;
  message?: string;
}

async function parseJsonResponse<T>(res: Response, fallbackMessage: string): Promise<T> {
  let payload: any = null;
  try {
    payload = await res.json();
  } catch {
    throw new Error(res.ok ? "Invalid server response" : fallbackMessage);
  }

  if (!res.ok || payload?.success === false) {
    throw new Error(payload?.message || payload?.error || fallbackMessage);
  }

  return payload as T;
}

export const apiKeyService = {
  async list(token: string): Promise<ApiKeyListResponse> {
    const res = await fetch("/api/seller/api-keys", {
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    return parseJsonResponse<ApiKeyListResponse>(res, "Failed to fetch API keys");
  },

  async create(token: string, name: string): Promise<ApiKeyCreateResponse> {
    const res = await fetch("/api/seller/api-keys", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name }),
    });
    return parseJsonResponse<ApiKeyCreateResponse>(res, "Failed to generate API key");
  },

  async revoke(token: string, id: number): Promise<ApiKeyRevokeResponse> {
    const res = await fetch(`/api/seller/api-keys?id=${encodeURIComponent(String(id))}`, {
      method: "DELETE",
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });
    return parseJsonResponse<ApiKeyRevokeResponse>(res, "Failed to revoke API key");
  },
};
