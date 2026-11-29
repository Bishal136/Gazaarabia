let ensureCustomApiIndexesPromise: Promise<void> | null = null;

async function createIndexSafely(
  db: any,
  collectionName: string,
  keys: Record<string, 1 | -1>,
  options: Record<string, unknown> = {}
): Promise<void> {
  try {
    await db.collection(collectionName).createIndex(keys, options);
  } catch (error: any) {
    const code = error?.code;
    const message = String(error?.message || "");
    // Ignore benign conflicts when an equivalent/compatible index already exists
    if (
      code === 85 ||
      code === 86 ||
      /already exists|IndexOptionsConflict|IndexKeySpecsConflict/i.test(message)
    ) {
      return;
    }
    console.warn(
      `[ensureCustomApiIndexes] Index creation warning for ${collectionName}:`,
      message
    );
  }
}

/**
 * Ensures MongoDB indexes required by Custom Website API and multi-channel sync.
 * Cached once per process via a module promise so repeated requests issue zero extra DB calls.
 */
export async function ensureCustomApiIndexes(db: any): Promise<void> {
  if (!db) return;

  if (!ensureCustomApiIndexesPromise) {
    ensureCustomApiIndexesPromise = (async () => {
      await Promise.all([
        createIndexSafely(db, "seller_api_keys", { keyHash: 1 }, { unique: true }),
        createIndexSafely(db, "seller_api_keys", { sellerId: 1, isActive: 1 }),
        createIndexSafely(
          db,
          "products",
          { sellerId: 1, externalSource: 1, externalProductId: 1 },
          {
            unique: true,
            partialFilterExpression: {
              externalSource: { $type: "string" },
              externalProductId: { $type: "string" },
            },
          }
        ),
        createIndexSafely(
          db,
          "productvariant",
          { productId: 1, externalVariantId: 1 },
          {
            partialFilterExpression: {
              externalVariantId: { $type: "string" },
            },
          }
        ),
      ]);
    })().catch((err) => {
      ensureCustomApiIndexesPromise = null;
      throw err;
    });
  }

  return ensureCustomApiIndexesPromise;
}
