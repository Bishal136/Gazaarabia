import { apiFetch } from "../../api";

export interface AttentionTask {
  id: string;
  task: string;
  action: string;
  href: string;
  reason?: string;
  priority?: "critical" | "high" | "medium" | "low";
  category?:
    | "orders"
    | "returns"
    | "inventory"
    | "products"
    | "messages"
    | "reviews"
    | "finance"
    | "integrations"
    | "profile";
}

export interface SellerAiAttentionResponse {
  success: boolean;
  summary: string;
  tasks: AttentionTask[];
  source: "ai" | "rules";
  analyzedAt: string;
  cached?: boolean;
}

export interface SellerDashboardData {
  netSales: number;
  paidOrdersCount: number;
  orders: number;
  ordersPendingPayment: number;
  ordersSubtitle: string;

  products: {
    total: number;
    live: number;
    drafts: number;
  };

  reviews: {
    count: number;
    avgRating: number;
  };

  attentionTasks: AttentionTask[];

  balances: {
    available: number;
    pending: number;
    paidOut: number;
    totalEarned: number;
  };

  storeConnection: {
    connected: boolean;
    storeType: string | null;
    shopName: string;
    lastSyncedAt: string | null;
    itemsNeedingReview: number;
  };

  // Backward compatibility
  productsCount?: number;
  revenue?: number;
  avgRating?: number;
  lowStock?: number;
  reviewsCount?: number;
  recentOrders?: any[];
  charts?: any;
}

export const dashboardService = {
  getDashboard: (token: string): Promise<SellerDashboardData> =>
    apiFetch("/api/seller/dashboard", {}, token),
  getAiAttention: (
    token: string,
    refresh = false
  ): Promise<SellerAiAttentionResponse> =>
    apiFetch(
      `/api/seller/dashboard/ai-attention${refresh ? "?refresh=true" : ""}`,
      {},
      token
    ),
};
