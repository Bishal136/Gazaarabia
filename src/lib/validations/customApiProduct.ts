import { z } from "zod";

const MAX_SHORT_DESCRIPTION_LENGTH = 120;
const MAX_TAGS = 5;
const MAX_IMAGES = 20;
const MAX_VARIANT_IMAGES = 10;
const MAX_VARIANTS = 100;
const MAX_BATCH_PRODUCTS = 50;

export function stripHtmlToPlainTextLength(value: string): number {
  return String(value)
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim().length;
}

function normalizeTagList(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  const rawList = Array.isArray(raw)
    ? raw.map((item) => String(item ?? ""))
    : typeof raw === "string"
      ? raw.split(",")
      : [];

  return rawList
    .map((tag) => tag.trim().replace(/^#+/, "").trim())
    .filter(Boolean);
}

function isValidImageReference(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/uploads/")) return true;
  try {
    new URL(trimmed);
    return true;
  } catch {
    return false;
  }
}

function optionalTrimmedStringSchema(maxLen = 255) {
  return z
    .union([z.string(), z.null()])
    .optional()
    .transform((val) => {
      if (val === undefined || val === null) return undefined;
      const trimmed = val.trim();
      return trimmed.length > 0 ? trimmed : null;
    })
    .refine((val) => val === undefined || val === null || val.length <= maxLen, {
      message: `Must be at most ${maxLen} characters`,
    });
}

function optionalPositiveIntSchema() {
  return z
    .union([z.number().int().positive(), z.null()])
    .optional();
}

const currencyRequiredDefaultGbpSchema = z
  .unknown()
  .optional()
  .superRefine((val, ctx) => {
    if (val === undefined || val === null || val === "") return;
    if (typeof val !== "string" || val.trim().toUpperCase() !== "GBP") {
      ctx.addIssue({
        code: "custom",
        message: "Only GBP currency is supported",
      });
    }
  })
  .transform((): "GBP" => "GBP");

const currencyOptionalPatchSchema = z
  .unknown()
  .optional()
  .superRefine((val, ctx) => {
    if (val === undefined) return;
    if (typeof val !== "string" || val.trim().toUpperCase() !== "GBP") {
      ctx.addIssue({
        code: "custom",
        message: "Only GBP currency is supported",
      });
    }
  })
  .transform((val): "GBP" | undefined => (val === undefined ? undefined : "GBP"));

const shortDescriptionSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((val) => (val === undefined || val === null ? "" : val))
  .refine(
    (val) => stripHtmlToPlainTextLength(val) <= MAX_SHORT_DESCRIPTION_LENGTH,
    {
      message:
        "Specifications summary (shortDescription) cannot exceed 120 characters.",
    }
  );

const patchShortDescriptionSchema = z
  .union([z.string(), z.null()])
  .optional()
  .transform((val) => (val === null ? "" : val))
  .refine(
    (val) =>
      val === undefined ||
      stripHtmlToPlainTextLength(val) <= MAX_SHORT_DESCRIPTION_LENGTH,
    {
      message:
        "Specifications summary (shortDescription) cannot exceed 120 characters.",
    }
  );

const tagsSchema = z
  .union([z.string(), z.array(z.string()), z.null()])
  .optional()
  .superRefine((val, ctx) => {
    if (val === undefined || val === null) return;
    const normalized = normalizeTagList(val);
    if (normalized.length > MAX_TAGS) {
      ctx.addIssue({
        code: "custom",
        message: `A maximum of ${MAX_TAGS} tags is allowed`,
      });
    }
  })
  .transform((val) => normalizeTagList(val));

const imageUrlStringSchema = z
  .string()
  .trim()
  .min(1, "Image URL cannot be empty")
  .max(2048, "Image URL cannot exceed 2048 characters")
  .refine(isValidImageReference, {
    message: "Image must be a valid URL or /uploads/ path",
  });

const imageObjectSchema = z.object({
  url: imageUrlStringSchema,
  alt: z
    .union([z.string(), z.null()])
    .optional()
    .transform((v) => (typeof v === "string" ? v.trim() : "")),
  primary: z.boolean().optional(),
  color: optionalTrimmedStringSchema(100),
});

export interface CustomApiNormalizedImage {
  url: string;
  alt: string;
  primary?: boolean;
  color?: string | null;
}

const imageEntrySchema = z
  .union([imageUrlStringSchema, imageObjectSchema])
  .transform((entry): CustomApiNormalizedImage => {
    if (typeof entry === "string") {
      return { url: entry, alt: "" };
    }
    return {
      url: entry.url,
      alt: entry.alt ?? "",
      ...(entry.primary !== undefined ? { primary: entry.primary } : {}),
      ...(entry.color !== undefined ? { color: entry.color } : {}),
    };
  });

const variantImageEntrySchema = z
  .union([
    imageUrlStringSchema,
    z.object({
      url: imageUrlStringSchema,
      alt: z
        .union([z.string(), z.null()])
        .optional()
        .transform((v) => (typeof v === "string" ? v.trim() : "")),
    }),
  ])
  .transform((entry): { url: string; alt: string } =>
    typeof entry === "string" ? { url: entry, alt: "" } : { url: entry.url, alt: entry.alt ?? "" }
  );

export const customApiVariantSchema = z
  .object({
    externalVariantId: optionalTrimmedStringSchema(128),
    sku: optionalTrimmedStringSchema(128),
    size: optionalTrimmedStringSchema(64),
    sizeName: optionalTrimmedStringSchema(64),
    sizeId: optionalPositiveIntSchema(),
    color: optionalTrimmedStringSchema(64),
    colorName: optionalTrimmedStringSchema(64),
    colorId: optionalPositiveIntSchema(),
    hexCode: optionalTrimmedStringSchema(32),
    price: z.number().finite().min(0, "Variant price must be >= 0").optional(),
    compareAtPrice: z
      .union([z.number().finite().min(0, "Variant compareAtPrice must be >= 0"), z.null()])
      .optional(),
    stock: z
      .number()
      .int("Variant stock must be an integer")
      .min(0, "Variant stock must be >= 0")
      .optional()
      .default(0),
    isActive: z.boolean().optional().default(true),
    imageUrl: z.union([imageUrlStringSchema, z.null()]).optional(),
    images: z
      .array(variantImageEntrySchema)
      .max(MAX_VARIANT_IMAGES, `A maximum of ${MAX_VARIANT_IMAGES} images is allowed per variant`)
      .optional(),
  })
  .superRefine((v, ctx) => {
    const resolvedSize = v.sizeName || v.size;
    const resolvedColor = v.colorName || v.color;
    const hasIdentity = Boolean(
      v.externalVariantId || v.sku || resolvedSize || resolvedColor
    );

    if (!hasIdentity) {
      ctx.addIssue({
        code: "custom",
        message:
          "Each variant must provide at least externalVariantId, sku, size, or color",
      });
    }
  })
  .transform((v) => {
    const sizeName = v.sizeName ?? v.size ?? null;
    const colorName = v.colorName ?? v.color ?? null;
    return {
      ...v,
      size: sizeName,
      sizeName,
      color: colorName,
      colorName,
    };
  });

export const customApiProductSchema = z
  .object({
    externalProductId: z
      .string({ error: "externalProductId is required" })
      .trim()
      .min(1, "externalProductId cannot be empty")
      .max(128, "externalProductId cannot exceed 128 characters"),
    title: z
      .string({ error: "title is required" })
      .trim()
      .min(1, "title cannot be empty")
      .max(255, "title cannot exceed 255 characters"),
    currency: currencyRequiredDefaultGbpSchema,
    sellingPrice: z
      .number({ error: "sellingPrice must be a valid number" })
      .finite("sellingPrice must be a finite number")
      .min(0, "sellingPrice must be >= 0"),
    discountPrice: z
      .union([
        z
          .number({ error: "discountPrice must be a valid number" })
          .finite("discountPrice must be a finite number")
          .min(0, "discountPrice must be >= 0"),
        z.null(),
      ])
      .optional()
      .transform((val) => (val === undefined ? null : val)),
    costPrice: z
      .number({ error: "costPrice must be a valid number" })
      .finite("costPrice must be a finite number")
      .min(0, "costPrice must be >= 0")
      .optional()
      .default(0),
    baseQty: z
      .number({ error: "baseQty must be an integer" })
      .int("baseQty must be an integer")
      .min(0, "baseQty must be >= 0")
      .optional()
      .default(0),
    shortDescription: shortDescriptionSchema,
    description: z
      .union([z.string(), z.null()])
      .optional()
      .transform((val) => (val === undefined || val === null ? "" : val)),
    categorySlug: optionalTrimmedStringSchema(128),
    categoryId: optionalPositiveIntSchema(),
    subcategorySlug: optionalTrimmedStringSchema(128),
    subcategoryId: optionalPositiveIntSchema(),
    brandSlug: optionalTrimmedStringSchema(128),
    brandName: optionalTrimmedStringSchema(128),
    brandId: optionalPositiveIntSchema(),
    fitType: optionalTrimmedStringSchema(100),
    materialCareId: optionalPositiveIntSchema(),
    barcode: optionalTrimmedStringSchema(128),
    active: z.boolean().optional().default(true),
    tags: tagsSchema,
    images: z
      .array(imageEntrySchema)
      .max(MAX_IMAGES, `A maximum of ${MAX_IMAGES} images is allowed per product`)
      .optional(),
    variants: z
      .array(customApiVariantSchema)
      .max(MAX_VARIANTS, `A maximum of ${MAX_VARIANTS} variants is allowed per product`)
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.discountPrice !== null &&
      data.discountPrice !== undefined &&
      data.discountPrice > data.sellingPrice
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["discountPrice"],
        message: "discountPrice cannot exceed sellingPrice",
      });
    }
  });

export const customApiBatchEnvelopeSchema = z.object({
  products: z
    .array(z.unknown(), { error: "products must be an array" })
    .min(1, "products array must contain at least 1 product")
    .max(
      MAX_BATCH_PRODUCTS,
      `Batch size cannot exceed ${MAX_BATCH_PRODUCTS} products`
    ),
});

export const customApiBatchSchema = z.object({
  products: z
    .array(customApiProductSchema, { error: "products must be an array" })
    .min(1, "products array must contain at least 1 product")
    .max(
      MAX_BATCH_PRODUCTS,
      `Batch size cannot exceed ${MAX_BATCH_PRODUCTS} products`
    ),
});

export const customApiBatchOrSingleSchema = z.union([
  customApiBatchSchema,
  customApiProductSchema,
]);

export const customApiPatchVariantSchema = z
  .object({
    externalVariantId: optionalTrimmedStringSchema(128),
    sku: optionalTrimmedStringSchema(128),
    stock: z
      .number()
      .int("Variant stock must be an integer")
      .min(0, "Variant stock must be >= 0")
      .optional(),
    price: z.number().finite().min(0, "Variant price must be >= 0").optional(),
    compareAtPrice: z
      .union([z.number().finite().min(0, "Variant compareAtPrice must be >= 0"), z.null()])
      .optional(),
    isActive: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    if (!v.externalVariantId && !v.sku) {
      ctx.addIssue({
        code: "custom",
        message: "Each variant update must identify the variant via externalVariantId or sku",
      });
    }
  });

export const customApiPatchProductSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, "title cannot be empty")
      .max(255, "title cannot exceed 255 characters")
      .optional(),
    shortDescription: patchShortDescriptionSchema,
    description: z
      .union([z.string(), z.null()])
      .optional()
      .transform((val) => (val === null ? "" : val)),
    currency: currencyOptionalPatchSchema,
    sellingPrice: z
      .number()
      .finite("sellingPrice must be a finite number")
      .min(0, "sellingPrice must be >= 0")
      .optional(),
    discountPrice: z
      .union([
        z
          .number()
          .finite("discountPrice must be a finite number")
          .min(0, "discountPrice must be >= 0"),
        z.null(),
      ])
      .optional(),
    costPrice: z
      .number()
      .finite("costPrice must be a finite number")
      .min(0, "costPrice must be >= 0")
      .optional(),
    baseQty: z
      .number()
      .int("baseQty must be an integer")
      .min(0, "baseQty must be >= 0")
      .optional(),
    active: z.boolean().optional(),
    variants: z
      .array(customApiPatchVariantSchema)
      .max(MAX_VARIANTS, `A maximum of ${MAX_VARIANTS} variants is allowed per request`)
      .optional(),
  })
  .superRefine((data, ctx) => {
    const hasUpdates = Object.values(data).some((val) => val !== undefined);
    if (!hasUpdates) {
      ctx.addIssue({
        code: "custom",
        message: "At least one updatable field must be provided",
      });
    }

    if (
      data.sellingPrice !== undefined &&
      data.discountPrice !== undefined &&
      data.discountPrice !== null &&
      data.discountPrice > data.sellingPrice
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["discountPrice"],
        message: "discountPrice cannot exceed sellingPrice",
      });
    }
  });

export type CustomApiVariantInput = z.infer<typeof customApiVariantSchema>;
export type CustomApiProductInput = z.infer<typeof customApiProductSchema>;
export type CustomApiBatchOrSingle = z.infer<typeof customApiBatchOrSingleSchema>;
export type CustomApiPatchVariantInput = z.infer<typeof customApiPatchVariantSchema>;
export type CustomApiPatchInput = z.infer<typeof customApiPatchProductSchema>;

export interface ValidationFieldError {
  path: string;
  message: string;
}

export type CustomApiBatchEntry =
  | {
      index: number;
      success: true;
      data: CustomApiProductInput;
    }
  | {
      index: number;
      success: false;
      externalProductId: string | null;
      error: string;
      errors: ValidationFieldError[];
    };

function formatZodIssues(issues: z.core.$ZodIssue[]): ValidationFieldError[] {
  return issues.map((issue) => ({
    path: issue.path.length > 0 ? issue.path.map(String).join(".") : "body",
    message: issue.message,
  }));
}

function buildValidationMessage(errors: ValidationFieldError[]): string {
  const first = errors[0];
  if (!first) return "Validation failed";
  return first.path && first.path !== "body"
    ? `${first.path}: ${first.message}`
    : first.message;
}

function extractRawExternalProductId(rawItem: unknown): string | null {
  if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
    return null;
  }
  const rawId = (rawItem as Record<string, unknown>).externalProductId;
  if (typeof rawId === "string" && rawId.trim().length > 0) {
    return rawId.trim().slice(0, 128);
  }
  return null;
}

export function parseCustomApiProduct(
  body: unknown
):
  | { success: true; data: CustomApiProductInput }
  | { success: false; message: string; errors: ValidationFieldError[] } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    const errors = [{ path: "body", message: "Product item must be a JSON object" }];
    return { success: false, message: errors[0].message, errors };
  }

  const parsed = customApiProductSchema.safeParse(body);
  if (!parsed.success) {
    const errors = formatZodIssues(parsed.error.issues);
    return {
      success: false,
      message: buildValidationMessage(errors),
      errors,
    };
  }

  return {
    success: true,
    data: parsed.data,
  };
}

export function parseCustomApiBatchOrSingle(
  body: unknown
):
  | {
      success: true;
      items: CustomApiProductInput[];
      isBatch: boolean;
      entries: CustomApiBatchEntry[];
    }
  | { success: false; message: string; errors: ValidationFieldError[] } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    const errors = [{ path: "body", message: "Request body must be a JSON object" }];
    return { success: false, message: errors[0].message, errors };
  }

  const isBatchRequest = "products" in body;

  if (isBatchRequest) {
    const envelope = customApiBatchEnvelopeSchema.safeParse(body);
    if (!envelope.success) {
      const errors = formatZodIssues(envelope.error.issues);
      return {
        success: false,
        message: buildValidationMessage(errors),
        errors,
      };
    }

    const items: CustomApiProductInput[] = [];
    const entries: CustomApiBatchEntry[] = [];

    envelope.data.products.forEach((rawItem, index) => {
      const parsedItem = parseCustomApiProduct(rawItem);
      if (parsedItem.success) {
        items.push(parsedItem.data);
        entries.push({
          index,
          success: true,
          data: parsedItem.data,
        });
      } else {
        entries.push({
          index,
          success: false,
          externalProductId: extractRawExternalProductId(rawItem),
          error: parsedItem.message,
          errors: parsedItem.errors,
        });
      }
    });

    return {
      success: true,
      items,
      isBatch: true,
      entries,
    };
  }

  const parsed = customApiProductSchema.safeParse(body);
  if (!parsed.success) {
    const errors = formatZodIssues(parsed.error.issues);
    return {
      success: false,
      message: buildValidationMessage(errors),
      errors,
    };
  }

  return {
    success: true,
    items: [parsed.data],
    isBatch: false,
    entries: [{ index: 0, success: true, data: parsed.data }],
  };
}

export function parseCustomApiPatchProduct(
  body: unknown
):
  | { success: true; data: CustomApiPatchInput }
  | { success: false; message: string; errors: ValidationFieldError[] } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    const errors = [{ path: "body", message: "Request body must be a JSON object" }];
    return { success: false, message: errors[0].message, errors };
  }

  const parsed = customApiPatchProductSchema.safeParse(body);
  if (!parsed.success) {
    const errors = formatZodIssues(parsed.error.issues);
    return {
      success: false,
      message: buildValidationMessage(errors),
      errors,
    };
  }

  return {
    success: true,
    data: parsed.data,
  };
}
