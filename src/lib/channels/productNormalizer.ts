import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { ensureCustomApiIndexes } from "@/lib/helpers/ensureCustomApiIndexes";
import { getNextAtomicSequence } from "@/lib/prisma-mongo";
import { invalidateProductCache } from "@/lib/server/productDetails";
import { MediaMirrorError, mirrorExternalImage } from "@/lib/channels/mediaMirrorService";
import type {
  CustomApiPatchInput,
  CustomApiProductInput,
  CustomApiVariantInput,
} from "@/lib/validations/customApiProduct";

export interface UpsertExternalProductResult {
  externalProductId: string;
  gazaarabiaProductId: number;
  slug: string;
  status: "created" | "updated";
  active: boolean;
}

export interface PatchExternalProductResult {
  externalProductId: string;
  gazaarabiaProductId: number;
  slug: string;
  status: "updated";
}

export interface ArchiveExternalProductResult {
  externalProductId: string;
  gazaarabiaProductId: number;
  slug: string;
  status: "archived";
}

export interface ListExternalProductsOptions {
  page: number;
  limit: number;
  source?: string;
  search?: string;
  active?: boolean;
}

interface MirroredProductImage {
  localUrl: string;
  sourceUrl: string;
  alt: string;
  primary: boolean;
  colorName: string | null;
}

interface MirroredVariantImage {
  localUrl: string;
  sourceUrl: string;
  alt: string;
}

interface MirroredVariantData {
  raw: CustomApiVariantInput;
  images: MirroredVariantImage[];
  primaryImageUrl: string | null;
  primaryImageSourceUrl: string | null;
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildExactCaseInsensitiveRegex(value: string): RegExp {
  return new RegExp(`^${escapeRegex(value.trim())}$`, "i");
}

function buildUniqueProductSlug(
  title: string,
  externalProductId: string,
  source: string
): string {
  const base =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/(^-|-$)+/g, "")
      .slice(0, 80) || "product";

  const shortHash = crypto
    .createHash("sha256")
    .update(`${source}:${externalProductId}:${crypto.randomUUID()}`)
    .digest("hex")
    .slice(0, 8);

  return `${base}-${shortHash}`;
}

function invalidateCachesForSlug(slug?: string | null): void {
  if (!slug) return;
  try {
    invalidateProductCache(slug);
  } catch {
    // Non-fatal
  }
  try {
    revalidatePath(`/products/${slug}`);
    revalidatePath("/shop");
    revalidatePath("/");
  } catch {
    // Non-fatal outside Next.js request context
  }
}

async function resolveCategoryId(
  db: any,
  categoryId?: number | null,
  categorySlug?: string | null
): Promise<number | null | undefined> {
  if (typeof categoryId === "number" && categoryId > 0) {
    const found = await db.collection("categories").findOne({ id: categoryId });
    return found ? found.id : null;
  }
  if (typeof categorySlug === "string" && categorySlug.trim()) {
    const rx = buildExactCaseInsensitiveRegex(categorySlug);
    const found = await db
      .collection("categories")
      .findOne({ $or: [{ slug: rx }, { name: rx }] });
    return found ? found.id : null;
  }
  if (categoryId === null || categorySlug === null) return null;
  return undefined;
}

async function resolveSubcategoryId(
  db: any,
  subcategoryId?: number | null,
  subcategorySlug?: string | null,
  resolvedCategoryId?: number | null
): Promise<{ id: number | null | undefined; parentCategoryId: number | null }> {
  if (typeof subcategoryId === "number" && subcategoryId > 0) {
    const found = await db
      .collection("subcategories")
      .findOne({ id: subcategoryId });
    return {
      id: found ? found.id : null,
      parentCategoryId: found?.categoryId ?? null,
    };
  }
  if (typeof subcategorySlug === "string" && subcategorySlug.trim()) {
    const rx = buildExactCaseInsensitiveRegex(subcategorySlug);
    let found = null;
    if (resolvedCategoryId) {
      found = await db.collection("subcategories").findOne({
        categoryId: resolvedCategoryId,
        $or: [{ slug: rx }, { name: rx }],
      });
    }
    if (!found) {
      found = await db
        .collection("subcategories")
        .findOne({ $or: [{ slug: rx }, { name: rx }] });
    }
    return {
      id: found ? found.id : null,
      parentCategoryId: found?.categoryId ?? null,
    };
  }
  if (subcategoryId === null || subcategorySlug === null) {
    return { id: null, parentCategoryId: null };
  }
  return { id: undefined, parentCategoryId: null };
}

async function resolveBrandId(
  db: any,
  brandId?: number | null,
  brandSlug?: string | null,
  brandName?: string | null
): Promise<number | null | undefined> {
  if (typeof brandId === "number" && brandId > 0) {
    const found = await db.collection("brand").findOne({ id: brandId });
    return found ? found.id : null;
  }

  const orClauses: any[] = [];
  if (typeof brandSlug === "string" && brandSlug.trim()) {
    const rx = buildExactCaseInsensitiveRegex(brandSlug);
    orClauses.push({ slug: rx }, { name: rx });
  }
  if (typeof brandName === "string" && brandName.trim()) {
    const rx = buildExactCaseInsensitiveRegex(brandName);
    orClauses.push({ name: rx }, { slug: rx });
  }

  if (orClauses.length > 0) {
    const found = await db.collection("brand").findOne({ $or: orClauses });
    return found ? found.id : null;
  }

  if (brandId === null || brandSlug === null || brandName === null) return null;
  return undefined;
}

async function resolveOrCreateColorId(
  db: any,
  colorCache: Map<string, number>,
  colorId?: number | null,
  colorName?: string | null,
  hexCode?: string | null
): Promise<number | null> {
  if (typeof colorId === "number" && colorId > 0) {
    return colorId;
  }

  const trimmed = typeof colorName === "string" ? colorName.trim() : "";
  if (!trimmed) return null;

  const cacheKey = trimmed.toLowerCase();
  const cached = colorCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const existing = await db.collection("colors").findOne({
    name: { $regex: buildExactCaseInsensitiveRegex(trimmed) },
  });
  if (existing && typeof existing.id === "number") {
    colorCache.set(cacheKey, existing.id);
    return existing.id;
  }

  const now = new Date();
  const nextId = await getNextAtomicSequence(db, "colors");
  await db.collection("colors").insertOne({
    id: nextId,
    name: trimmed,
    hexCode: hexCode?.trim() || "#000000",
    createdAt: now,
    updatedAt: now,
  });

  colorCache.set(cacheKey, nextId);
  return nextId;
}

async function resolveOrCreateSizeId(
  db: any,
  sizeCache: Map<string, number>,
  sizeId?: number | null,
  sizeName?: string | null
): Promise<number | null> {
  if (typeof sizeId === "number" && sizeId > 0) {
    return sizeId;
  }

  const trimmed = typeof sizeName === "string" ? sizeName.trim() : "";
  if (!trimmed) return null;

  const cacheKey = trimmed.toLowerCase();
  const cached = sizeCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const existing = await db.collection("sizes").findOne({
    name: { $regex: buildExactCaseInsensitiveRegex(trimmed) },
  });
  if (existing && typeof existing.id === "number") {
    sizeCache.set(cacheKey, existing.id);
    return existing.id;
  }

  const now = new Date();
  const nextId = await getNextAtomicSequence(db, "sizes");
  await db.collection("sizes").insertOne({
    id: nextId,
    name: trimmed,
    createdAt: now,
    updatedAt: now,
  });

  sizeCache.set(cacheKey, nextId);
  return nextId;
}

function normalizeIncomingTags(rawTags: unknown): string[] {
  if (Array.isArray(rawTags)) {
    return rawTags
      .slice(0, 5)
      .map((t) => String(t ?? "").trim().replace(/^#+/, "").trim())
      .filter(Boolean);
  }
  if (typeof rawTags === "string" && rawTags.trim()) {
    return rawTags
      .split(",")
      .slice(0, 5)
      .map((t) => t.trim().replace(/^#+/, "").trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Idempotently creates or updates an external/custom API product, mirroring all remote
 * images locally to WebP before mutating MongoDB and reconciling variants cleanly.
 */
export async function upsertExternalProduct(
  db: any,
  seller: any,
  payload: CustomApiProductInput,
  source = "custom_api"
): Promise<UpsertExternalProductResult> {
  await ensureCustomApiIndexes(db);

  // 1. Lookup existing product first so we can reuse previously mirrored source URLs
  const existingProduct = await db.collection("products").findOne({
    sellerId: seller.id,
    externalSource: source,
    externalProductId: payload.externalProductId,
  });

  const existingBySourceUrl = new Map<string, string>();
  let existingVariants: any[] = [];

  if (existingProduct) {
    const [existingProdImages, existingVarImages, prodVariants] = await Promise.all([
      db.collection("productimage").find({ productId: existingProduct.id }).toArray(),
      db.collection("variant_images").find({ productId: existingProduct.id }).toArray(),
      db.collection("productvariant").find({ productId: existingProduct.id }).toArray(),
    ]);

    existingVariants = prodVariants;

    for (const img of existingProdImages) {
      if (typeof img.externalSourceUrl === "string" && typeof img.url === "string") {
        existingBySourceUrl.set(img.externalSourceUrl, img.url);
      }
    }
    for (const vImg of existingVarImages) {
      if (typeof vImg.externalSourceUrl === "string" && typeof vImg.url === "string") {
        existingBySourceUrl.set(vImg.externalSourceUrl, vImg.url);
      }
    }
    for (const ev of prodVariants) {
      if (typeof ev.externalImageSourceUrl === "string" && typeof ev.imageUrl === "string") {
        existingBySourceUrl.set(ev.externalImageSourceUrl, ev.imageUrl);
      }
    }
  }

  // 2. Mirror all product and variant images BEFORE any database insert/update
  const inFlightMirrors = new Map<string, Promise<string>>();
  const mirrorDedup = (rawUrl: string): Promise<string> => {
    const key = rawUrl.trim();
    const existingPromise = inFlightMirrors.get(key);
    if (existingPromise) return existingPromise;
    const promise = mirrorExternalImage(key, existingBySourceUrl);
    inFlightMirrors.set(key, promise);
    return promise;
  };

  const mirroredProductImages: MirroredProductImage[] = [];
  if (Array.isArray(payload.images)) {
    for (const rawEntry of payload.images) {
      const entry =
        typeof rawEntry === "string"
          ? { url: rawEntry, alt: "", primary: undefined, color: null }
          : rawEntry;
      const sourceUrl = entry.url.trim();
      const localUrl = await mirrorDedup(sourceUrl);
      mirroredProductImages.push({
        localUrl,
        sourceUrl,
        alt: entry.alt?.trim() || payload.title,
        primary: Boolean(entry.primary),
        colorName: entry.color?.trim() || null,
      });
    }
    if (
      mirroredProductImages.length > 0 &&
      !mirroredProductImages.some((img) => img.primary)
    ) {
      mirroredProductImages[0].primary = true;
    }
  }

  const mirroredVariants: MirroredVariantData[] = [];
  if (Array.isArray(payload.variants)) {
    for (const v of payload.variants) {
      const variantImages: MirroredVariantImage[] = [];
      const rawImages = Array.isArray(v.images) ? v.images : [];

      for (const rawImg of rawImages) {
        const imgObj =
          typeof rawImg === "string" ? { url: rawImg, alt: "" } : rawImg;
        const src = imgObj.url.trim();
        const localUrl = await mirrorDedup(src);
        variantImages.push({
          localUrl,
          sourceUrl: src,
          alt: imgObj.alt?.trim() || payload.title,
        });
      }

      let primaryImageUrl: string | null = variantImages[0]?.localUrl ?? null;
      let primaryImageSourceUrl: string | null = variantImages[0]?.sourceUrl ?? null;

      if (typeof v.imageUrl === "string" && v.imageUrl.trim()) {
        const src = v.imageUrl.trim();
        const localUrl = await mirrorDedup(src);
        if (!primaryImageUrl) {
          primaryImageUrl = localUrl;
          primaryImageSourceUrl = src;
        }
        if (variantImages.length === 0) {
          variantImages.push({
            localUrl,
            sourceUrl: src,
            alt: payload.title,
          });
        }
      }

      mirroredVariants.push({
        raw: v,
        images: variantImages,
        primaryImageUrl,
        primaryImageSourceUrl,
      });
    }
  }

  // 3. Resolve catalog relationships (category, subcategory, brand)
  const resolvedCategoryId = await resolveCategoryId(
    db,
    payload.categoryId,
    payload.categorySlug
  );
  const { id: resolvedSubcategoryId, parentCategoryId } =
    await resolveSubcategoryId(
      db,
      payload.subcategoryId,
      payload.subcategorySlug,
      resolvedCategoryId ?? null
    );
  const resolvedBrandId = await resolveBrandId(
    db,
    payload.brandId,
    payload.brandSlug,
    payload.brandName
  );

  const effectiveCategoryId =
    resolvedCategoryId !== undefined
      ? resolvedCategoryId ?? parentCategoryId
      : parentCategoryId ?? existingProduct?.categoryId ?? null;

  const effectiveSubcategoryId =
    resolvedSubcategoryId !== undefined
      ? resolvedSubcategoryId
      : existingProduct?.subcategoryId ?? null;

  const effectiveBrandId =
    resolvedBrandId !== undefined
      ? resolvedBrandId
      : existingProduct?.brandId ?? null;

  const now = new Date();
  const normalizedTags = normalizeIncomingTags(payload.tags);
  const effectiveActive = payload.active ?? true;

  let productId: number;
  let slug: string;
  let status: "created" | "updated";

  if (!existingProduct) {
    productId = await getNextAtomicSequence(db, "products");
    slug = buildUniqueProductSlug(payload.title, payload.externalProductId, source);
    status = "created";

    const newProductDoc = {
      id: productId,
      sellerId: seller.id,
      slug,
      title: payload.title,
      shortDescription: payload.shortDescription ?? "",
      description: payload.description ?? "",
      fitType: payload.fitType ?? null,
      materialCareId: payload.materialCareId ?? null,
      tags: normalizedTags,
      currency: "GBP",
      costPrice: payload.costPrice ?? 0,
      sellingPrice: payload.sellingPrice,
      discountPrice: payload.discountPrice ?? null,
      baseQty: payload.baseQty ?? 0,
      barcode: payload.barcode ?? null,
      active: effectiveActive,
      brandId: effectiveBrandId,
      categoryId: effectiveCategoryId,
      subcategoryId: effectiveSubcategoryId,
      commissionValue: seller.commissionValue ?? 5,
      soldCount: 0,
      isExternalProduct: true,
      externalSource: source,
      externalProductId: payload.externalProductId,
      isApproved: true,
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
    };

    await db.collection("products").insertOne(newProductDoc);
  } else {
    productId = existingProduct.id;
    slug = existingProduct.slug;
    status = "updated";

    const updateFields: Record<string, any> = {
      title: payload.title,
      shortDescription: payload.shortDescription ?? "",
      description: payload.description ?? "",
      tags: normalizedTags,
      currency: "GBP",
      costPrice: payload.costPrice ?? 0,
      sellingPrice: payload.sellingPrice,
      discountPrice: payload.discountPrice ?? null,
      active: effectiveActive,
      brandId: effectiveBrandId,
      categoryId: effectiveCategoryId,
      subcategoryId: effectiveSubcategoryId,
      isExternalProduct: true,
      externalSource: source,
      externalProductId: payload.externalProductId,
      isDeleted: false,
      updatedAt: now,
    };

    if (payload.fitType !== undefined) updateFields.fitType = payload.fitType;
    if (payload.materialCareId !== undefined) {
      updateFields.materialCareId = payload.materialCareId;
    }
    if (payload.barcode !== undefined) updateFields.barcode = payload.barcode;

    await db.collection("products").updateOne(
      existingProduct._id !== undefined
        ? { _id: existingProduct._id, sellerId: seller.id }
        : { id: productId, sellerId: seller.id },
      { $set: updateFields }
    );
  }

  // 4. Reconcile product images if images array was provided
  const colorCache = new Map<string, number>();
  const sizeCache = new Map<string, number>();

  if (Array.isArray(payload.images)) {
    await db.collection("productimage").deleteMany({ productId });

    if (mirroredProductImages.length > 0) {
      const endImgId = await getNextAtomicSequence(
        db,
        "productimage",
        mirroredProductImages.length
      );
      let nextImgId = endImgId - mirroredProductImages.length + 1;

      const imageDocs = [];
      for (const img of mirroredProductImages) {
        const colorId = img.colorName
          ? await resolveOrCreateColorId(db, colorCache, null, img.colorName, null)
          : null;

        imageDocs.push({
          id: nextImgId++,
          productId,
          url: img.localUrl,
          externalSourceUrl: img.sourceUrl,
          alt: img.alt,
          colorId,
          primary: img.primary,
          createdAt: now,
          updatedAt: now,
        });
      }

      await db.collection("productimage").insertMany(imageDocs);
    }
  }

  // 5. Reconcile product variants and variant_images if variants array was provided
  if (Array.isArray(payload.variants)) {
    const byExternalVariantId = new Map<string, any>();
    const bySku = new Map<string, any>();

    for (const ev of existingVariants) {
      if (typeof ev.externalVariantId === "string" && ev.externalVariantId.trim()) {
        byExternalVariantId.set(ev.externalVariantId.trim(), ev);
      }
      if (typeof ev.sku === "string" && ev.sku.trim()) {
        bySku.set(ev.sku.trim(), ev);
      }
    }

    const seenVariantIds = new Set<number>();

    for (const mv of mirroredVariants) {
      const v = mv.raw;
      const extVarId = v.externalVariantId?.trim() || null;
      const skuVal = v.sku?.trim() || "";

      let matched: any = null;
      if (extVarId && byExternalVariantId.has(extVarId)) {
        const candidate = byExternalVariantId.get(extVarId);
        if (!seenVariantIds.has(candidate.id)) matched = candidate;
      }
      if (!matched && skuVal && bySku.has(skuVal)) {
        const candidate = bySku.get(skuVal);
        if (!seenVariantIds.has(candidate.id)) matched = candidate;
      }

      const resolvedColorName = v.colorName ?? v.color ?? null;
      const resolvedSizeName = v.sizeName ?? v.size ?? null;

      const [resolvedColorId, resolvedSizeId] = await Promise.all([
        resolveOrCreateColorId(
          db,
          colorCache,
          v.colorId,
          resolvedColorName,
          v.hexCode
        ),
        resolveOrCreateSizeId(db, sizeCache, v.sizeId, resolvedSizeName),
      ]);

      const effectivePrice =
        v.price !== undefined
          ? v.price
          : payload.discountPrice !== null && payload.discountPrice !== undefined
            ? payload.discountPrice
            : payload.sellingPrice;

      const effectiveCompareAt =
        v.compareAtPrice !== undefined
          ? v.compareAtPrice
          : payload.discountPrice !== null &&
              payload.discountPrice !== undefined &&
              payload.discountPrice < payload.sellingPrice
            ? payload.sellingPrice
            : null;

      const hasExplicitImageInput =
        Array.isArray(v.images) || v.imageUrl !== undefined;
      const finalImageUrl = hasExplicitImageInput
        ? mv.primaryImageUrl
        : matched?.imageUrl ?? null;
      const finalImageSourceUrl = hasExplicitImageInput
        ? mv.primaryImageSourceUrl
        : matched?.externalImageSourceUrl ?? null;

      let variantId: number;

      if (matched) {
        variantId = matched.id;
        seenVariantIds.add(variantId);

        await db.collection("productvariant").updateOne(
          matched._id !== undefined
            ? { _id: matched._id, productId }
            : { id: variantId, productId },
          {
            $set: {
              sku: skuVal || matched.sku || "",
              externalVariantId: extVarId || matched.externalVariantId || null,
              externalProductId: payload.externalProductId,
              externalSource: source,
              price: effectivePrice,
              compareAtPrice: effectiveCompareAt,
              stock: v.stock ?? 0,
              isActive: v.isActive ?? true,
              colorId: resolvedColorId,
              colorName: resolvedColorName,
              sizeId: resolvedSizeId,
              sizeName: resolvedSizeName,
              imageUrl: finalImageUrl,
              externalImageSourceUrl: finalImageSourceUrl,
              updatedAt: now,
            },
          }
        );
      } else {
        variantId = await getNextAtomicSequence(db, "productvariant");
        seenVariantIds.add(variantId);

        await db.collection("productvariant").insertOne({
          id: variantId,
          productId,
          sku: skuVal,
          externalVariantId: extVarId,
          externalProductId: payload.externalProductId,
          externalSource: source,
          price: effectivePrice,
          compareAtPrice: effectiveCompareAt,
          stock: v.stock ?? 0,
          isActive: v.isActive ?? true,
          colorId: resolvedColorId,
          colorName: resolvedColorName,
          sizeId: resolvedSizeId,
          sizeName: resolvedSizeName,
          imageUrl: finalImageUrl,
          externalImageSourceUrl: finalImageSourceUrl,
          createdAt: now,
          updatedAt: now,
        });
      }

      if (hasExplicitImageInput) {
        await db.collection("variant_images").deleteMany({
          productId,
          $or: [{ variantId }, { productVariantId: variantId }],
        });

        if (mv.images.length > 0) {
          const endVarImgId = await getNextAtomicSequence(
            db,
            "variant_images",
            mv.images.length
          );
          let nextVarImgId = endVarImgId - mv.images.length + 1;

          const varImgDocs = mv.images.map((vImg) => ({
            id: nextVarImgId++,
            productId,
            variantId,
            productVariantId: variantId,
            url: vImg.localUrl,
            externalSourceUrl: vImg.sourceUrl,
            alt: vImg.alt,
            createdAt: now,
            updatedAt: now,
          }));

          await db.collection("variant_images").insertMany(varImgDocs);
        }
      }
    }

    const staleVariantIds = existingVariants
      .filter((ev) => !seenVariantIds.has(ev.id))
      .map((ev) => ev.id);

    if (staleVariantIds.length > 0) {
      await db.collection("productvariant").updateMany(
        { productId, id: { $in: staleVariantIds } },
        { $set: { isActive: false, stock: 0, updatedAt: now } }
      );
    }
  }

  // 6. Compute authoritative baseQty from active variants (or payload.baseQty when no variants)
  const allProductVariants = await db
    .collection("productvariant")
    .find({ productId })
    .project({ stock: 1, isActive: 1 })
    .toArray();

  const activeVariants = allProductVariants.filter((v: any) => v.isActive !== false);
  const computedBaseQty =
    activeVariants.length > 0
      ? activeVariants.reduce(
          (sum: number, v: any) => sum + Math.max(0, Number(v.stock) || 0),
          0
        )
      : allProductVariants.length > 0 && Array.isArray(payload.variants) && payload.variants.length > 0
        ? 0
        : payload.baseQty ?? 0;

  await db
    .collection("products")
    .updateOne(
      existingProduct?._id !== undefined
        ? { _id: existingProduct._id, sellerId: seller.id }
        : { id: productId, sellerId: seller.id },
      { $set: { baseQty: computedBaseQty, updatedAt: now } }
    );

  invalidateCachesForSlug(slug);

  return {
    externalProductId: payload.externalProductId,
    gazaarabiaProductId: productId,
    slug,
    status,
    active: effectiveActive,
  };
}

/**
 * Lightweight partial update for scalar pricing/visibility fields and variant stock/price
 * without touching or re-downloading images.
 */
export async function patchExternalProduct(
  db: any,
  seller: any,
  externalProductId: string,
  payload: CustomApiPatchInput,
  source = "custom_api"
): Promise<PatchExternalProductResult | null> {
  await ensureCustomApiIndexes(db);

  const product = await db.collection("products").findOne({
    sellerId: seller.id,
    externalSource: source,
    externalProductId,
    isDeleted: { $ne: true },
  });

  if (!product) return null;

  const effectiveSellingPrice =
    payload.sellingPrice !== undefined ? payload.sellingPrice : product.sellingPrice;
  const effectiveDiscountPrice =
    payload.discountPrice !== undefined ? payload.discountPrice : product.discountPrice;

  if (
    effectiveDiscountPrice !== null &&
    effectiveDiscountPrice !== undefined &&
    effectiveDiscountPrice > effectiveSellingPrice
  ) {
    throw new MediaMirrorError("discountPrice cannot exceed sellingPrice", 400);
  }

  const now = new Date();
  const productUpdates: Record<string, any> = { updatedAt: now };

  if (payload.title !== undefined) productUpdates.title = payload.title;
  if (payload.shortDescription !== undefined) {
    productUpdates.shortDescription = payload.shortDescription;
  }
  if (payload.description !== undefined) productUpdates.description = payload.description;
  if (payload.sellingPrice !== undefined) productUpdates.sellingPrice = payload.sellingPrice;
  if (payload.discountPrice !== undefined) productUpdates.discountPrice = payload.discountPrice;
  if (payload.costPrice !== undefined) productUpdates.costPrice = payload.costPrice;
  if (payload.active !== undefined) productUpdates.active = payload.active;
  if (payload.baseQty !== undefined) productUpdates.baseQty = payload.baseQty;

  if (Array.isArray(payload.variants) && payload.variants.length > 0) {
    const existingVariants = await db
      .collection("productvariant")
      .find({ productId: product.id })
      .toArray();

    const byExternalId = new Map<string, any>();
    const bySku = new Map<string, any>();

    for (const ev of existingVariants) {
      if (typeof ev.externalVariantId === "string" && ev.externalVariantId.trim()) {
        byExternalId.set(ev.externalVariantId.trim(), ev);
      }
      if (typeof ev.sku === "string" && ev.sku.trim()) {
        bySku.set(ev.sku.trim(), ev);
      }
    }

    for (const pv of payload.variants) {
      const target =
        (pv.externalVariantId && byExternalId.get(pv.externalVariantId.trim())) ||
        (pv.sku && bySku.get(pv.sku.trim())) ||
        null;

      if (!target) continue;

      const variantUpdates: Record<string, any> = { updatedAt: now };
      if (pv.stock !== undefined) variantUpdates.stock = pv.stock;
      if (pv.price !== undefined) variantUpdates.price = pv.price;
      if (pv.compareAtPrice !== undefined) variantUpdates.compareAtPrice = pv.compareAtPrice;
      if (pv.isActive !== undefined) variantUpdates.isActive = pv.isActive;

      await db
        .collection("productvariant")
        .updateOne(
          target._id !== undefined
            ? { _id: target._id, productId: product.id }
            : { id: target.id, productId: product.id },
          { $set: variantUpdates }
        );
    }

    const refreshedVariants = await db
      .collection("productvariant")
      .find({ productId: product.id })
      .project({ stock: 1, isActive: 1 })
      .toArray();

    if (refreshedVariants.length > 0) {
      productUpdates.baseQty = refreshedVariants
        .filter((v: any) => v.isActive !== false)
        .reduce(
          (sum: number, v: any) => sum + Math.max(0, Number(v.stock) || 0),
          0
        );
    }
  }

  await db
    .collection("products")
    .updateOne(
      product._id !== undefined
        ? { _id: product._id, sellerId: seller.id }
        : { id: product.id, sellerId: seller.id },
      { $set: productUpdates }
    );

  invalidateCachesForSlug(product.slug);

  return {
    externalProductId,
    gazaarabiaProductId: product.id,
    slug: product.slug,
    status: "updated",
  };
}

/**
 * Soft-archives an external product and deactivates all its variants.
 */
export async function archiveExternalProduct(
  db: any,
  seller: any,
  externalProductId: string,
  source = "custom_api"
): Promise<ArchiveExternalProductResult | null> {
  await ensureCustomApiIndexes(db);

  const product = await db.collection("products").findOne({
    sellerId: seller.id,
    externalSource: source,
    externalProductId,
    isDeleted: { $ne: true },
  });

  if (!product) return null;

  const now = new Date();
  await Promise.all([
    db.collection("products").updateOne(
      product._id !== undefined
        ? { _id: product._id, sellerId: seller.id }
        : { id: product.id, sellerId: seller.id },
      { $set: { isDeleted: true, active: false, updatedAt: now } }
    ),
    db.collection("productvariant").updateMany(
      { productId: product.id },
      { $set: { isActive: false, stock: 0, updatedAt: now } }
    ),
  ]);

  invalidateCachesForSlug(product.slug);

  return {
    externalProductId,
    gazaarabiaProductId: product.id,
    slug: product.slug,
    status: "archived",
  };
}

/**
 * Lists non-deleted products for a seller with optional source, search, and active filters.
 */
export async function listExternalProducts(
  db: any,
  seller: any,
  opts: ListExternalProductsOptions
) {
  await ensureCustomApiIndexes(db);

  const page = Math.max(1, Math.trunc(opts.page || 1));
  const limit = Math.min(100, Math.max(1, Math.trunc(opts.limit || 50)));
  const skip = (page - 1) * limit;

  const andClauses: any[] = [
    { sellerId: seller.id },
    { isDeleted: { $ne: true } },
  ];

  if (opts.source) {
    const trimmedSource = opts.source.trim();
    if (trimmedSource === "manual") {
      andClauses.push({
        $or: [
          { isExternalProduct: { $ne: true } },
          { externalSource: null },
          { externalSource: "" },
          { externalSource: "manual" },
        ],
      });
    } else if (trimmedSource !== "all") {
      andClauses.push({ externalSource: trimmedSource });
    }
  }

  if (typeof opts.active === "boolean") {
    andClauses.push({ active: opts.active });
  }

  if (opts.search && opts.search.trim()) {
    const rx = new RegExp(escapeRegex(opts.search.trim()), "i");
    andClauses.push({
      $or: [{ title: rx }, { externalProductId: rx }, { slug: rx }],
    });
  }

  const query = andClauses.length === 1 ? andClauses[0] : { $and: andClauses };

  const [total, productsRaw] = await Promise.all([
    db.collection("products").countDocuments(query),
    db
      .collection("products")
      .find(query)
      .sort({ updatedAt: -1, createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray(),
  ]);

  const productIds = productsRaw.map((p: any) => p.id);

  const [allImages, allVariants] =
    productIds.length > 0
      ? await Promise.all([
          db
            .collection("productimage")
            .find({ productId: { $in: productIds } })
            .sort({ primary: -1, id: 1 })
            .toArray(),
          db
            .collection("productvariant")
            .find({ productId: { $in: productIds } })
            .sort({ id: 1 })
            .toArray(),
        ])
      : [[], []];

  const imagesByProductId = new Map<number, any[]>();
  for (const img of allImages) {
    const bucket = imagesByProductId.get(img.productId);
    if (bucket) bucket.push(img);
    else imagesByProductId.set(img.productId, [img]);
  }

  const variantsByProductId = new Map<number, any[]>();
  for (const v of allVariants) {
    const bucket = variantsByProductId.get(v.productId);
    if (bucket) bucket.push(v);
    else variantsByProductId.set(v.productId, [v]);
  }

  const products = productsRaw.map((p: any) => ({
    id: p.id,
    gazaarabiaProductId: p.id,
    externalProductId: p.externalProductId ?? null,
    externalSource: p.externalSource ?? null,
    isExternalProduct: Boolean(p.isExternalProduct),
    title: p.title,
    slug: p.slug,
    shortDescription: p.shortDescription ?? "",
    description: p.description ?? "",
    currency: p.currency ?? "GBP",
    sellingPrice: p.sellingPrice,
    discountPrice: p.discountPrice ?? null,
    costPrice: p.costPrice ?? 0,
    baseQty: p.baseQty ?? 0,
    active: Boolean(p.active),
    categoryId: p.categoryId ?? null,
    subcategoryId: p.subcategoryId ?? null,
    brandId: p.brandId ?? null,
    tags: Array.isArray(p.tags) ? p.tags : [],
    barcode: p.barcode ?? null,
    fitType: p.fitType ?? null,
    images: imagesByProductId.get(p.id) ?? [],
    variants: variantsByProductId.get(p.id) ?? [],
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  }));

  return {
    total,
    page,
    limit,
    products,
  };
}
