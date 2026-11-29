// types/store.ts

export type ExternalSourceType =
  | 'shopify'
  | 'woocommerce'
  | 'wix'
  | 'ebay_uk'
  | 'custom_api'

export type StoreType = ExternalSourceType

export interface ShopifyCredentials {
  domain: string
  accessToken: string
}

export interface WooCredentials {
  siteUrl: string
  consumerKey: string
  consumerSecret: string
}

export interface NormalizedProduct {
  externalProductId: string
  externalVariantId: string
  externalSource:    ExternalSourceType
  title:             string
  description:       string | null
  sellingPrice:      number
  costPrice:         number
  baseQty:           number
  slug:              string
  image:             string | null
}

export interface PushOrderPayload {
  orderItemId: number
  orderId:     number
}

export interface ExternalPushResult {
  success:         boolean
  externalOrderId: string | null
  error?:          string
}

export interface StoreSyncLogEntry {
  id: number
  status: string
  syncType: string
  imported: number
  skipped: number
  error: string | null
  createdAt: string
}

export interface MultiChannelStoreStatus {
  id: number
  storeType: string | null
  wooSiteUrl: string | null
  wooConsumerKey: string | null
  wooConsumerSecret: string | null
  lastSyncedAt: string | null
  wooWebhookUrl: string
  shopify: {
    connected: boolean
    shopDomain: string | null
    lastSyncedAt: string | null
    productCount: number
  }
  woocommerce: {
    connected: boolean
    siteUrl: string | null
    hasConsumerSecret: boolean
    lastSyncedAt: string | null
    webhookUrl: string
    productCount: number
  }
  customApi: {
    connected: boolean
    activeKeysCount: number
    lastUsedAt: string | null
    productCount: number
  }
  manualProductCount: number
  recentSyncs: StoreSyncLogEntry[]
}