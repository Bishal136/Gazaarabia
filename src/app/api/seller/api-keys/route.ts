import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/authToken";
import { connectToDatabase, mongoose } from "@/lib/mongoose";
import { getNextAtomicSequence } from "@/lib/prisma-mongo";
import { ensureCustomApiIndexes } from "@/lib/helpers/ensureCustomApiIndexes";

const DEFAULT_KEY_NAME = "Custom Website API";
const MAX_KEY_NAME_LENGTH = 80;
const MAX_ACTIVE_KEYS_PER_SELLER = 10;
const DEFAULT_SCOPES = ["products:read", "products:write"] as const;

const SAFE_API_KEY_PROJECTION = {
  _id: 0,
  id: 1,
  sellerId: 1,
  name: 1,
  keyPrefix: 1,
  scopes: 1,
  lastUsedAt: 1,
  isActive: 1,
  createdAt: 1,
};

function serializeApiKey(doc: any) {
  return {
    id: doc.id,
    sellerId: doc.sellerId,
    name: doc.name,
    keyPrefix: doc.keyPrefix,
    scopes: Array.isArray(doc.scopes) ? doc.scopes : [...DEFAULT_SCOPES],
    lastUsedAt: doc.lastUsedAt ?? null,
    isActive: Boolean(doc.isActive),
    createdAt: doc.createdAt ?? null,
  };
}

async function requireSellerSession(
  request: NextRequest
): Promise<
  | { ok: true; db: any; seller: any }
  | { ok: false; response: NextResponse }
> {
  const user = await getAuthenticatedUser(request);
  if (!user) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: "Unauthorized" },
        { status: 401 }
      ),
    };
  }

  if (!user.role || user.role.name?.toLowerCase() !== "seller") {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: "Forbidden" },
        { status: 403 }
      ),
    };
  }

  await connectToDatabase();
  const db = mongoose.connection.db;
  if (!db) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: "Database not connected" },
        { status: 500 }
      ),
    };
  }

  const seller = await db.collection("sellers").findOne({ userId: user.id });
  if (!seller) {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: "Seller profile not found" },
        { status: 404 }
      ),
    };
  }

  return { ok: true, db, seller };
}

async function readOptionalJsonBody(
  request: NextRequest
): Promise<
  { ok: true; body: Record<string, unknown> } | { ok: false; response: NextResponse }
> {
  const rawBody = await request.text();
  if (!rawBody.trim()) {
    return { ok: true, body: {} };
  }

  try {
    const parsed = JSON.parse(rawBody);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {
        ok: false,
        response: NextResponse.json(
          { success: false, message: "Invalid JSON payload" },
          { status: 400 }
        ),
      };
    }
    return { ok: true, body: parsed as Record<string, unknown> };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { success: false, message: "Invalid JSON payload" },
        { status: 400 }
      ),
    };
  }
}

export async function GET(request: NextRequest) {
  try {
    const auth = await requireSellerSession(request);
    if (!auth.ok) return auth.response;
    const { db, seller } = auth;

    await ensureCustomApiIndexes(db);

    const docs = await db
      .collection("seller_api_keys")
      .find({ sellerId: seller.id })
      .project(SAFE_API_KEY_PROJECTION)
      .sort({ createdAt: -1 })
      .toArray();

    return NextResponse.json({
      success: true,
      data: docs.map(serializeApiKey),
    });
  } catch (error) {
    console.error("GET Seller API Keys Error:", error);
    return NextResponse.json(
      { success: false, message: "Failed to fetch API keys" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireSellerSession(request);
    if (!auth.ok) return auth.response;
    const { db, seller } = auth;

    await ensureCustomApiIndexes(db);

    const parsedBody = await readOptionalJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;
    const { body } = parsedBody;

    if (
      body.name !== undefined &&
      body.name !== null &&
      typeof body.name !== "string"
    ) {
      return NextResponse.json(
        { success: false, message: "API key name must be a string" },
        { status: 400 }
      );
    }

    const trimmedName = typeof body.name === "string" ? body.name.trim() : "";
    const name = (trimmedName || DEFAULT_KEY_NAME).slice(0, MAX_KEY_NAME_LENGTH);

    const activeCount = await db
      .collection("seller_api_keys")
      .countDocuments({ sellerId: seller.id, isActive: true });

    if (activeCount >= MAX_ACTIVE_KEYS_PER_SELLER) {
      return NextResponse.json(
        {
          success: false,
          message: `Maximum of ${MAX_ACTIVE_KEYS_PER_SELLER} active API keys allowed per seller`,
        },
        { status: 400 }
      );
    }

    const rawKey = "ga_live_" + crypto.randomBytes(24).toString("hex");
    const keyPrefix = rawKey.slice(0, 14);
    const keyHash = crypto.createHash("sha256").update(rawKey).digest("hex");
    const id = await getNextAtomicSequence(db, "seller_api_keys");
    const now = new Date();

    const newKeyDoc = {
      id,
      sellerId: seller.id,
      name,
      keyPrefix,
      keyHash,
      scopes: [...DEFAULT_SCOPES],
      lastUsedAt: null,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    };

    await db.collection("seller_api_keys").insertOne(newKeyDoc);

    return NextResponse.json(
      {
        success: true,
        message: "API key generated. Save it securely; it will not be shown again.",
        data: serializeApiKey(newKeyDoc),
        rawKey,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("POST Seller API Key Error:", error);
    return NextResponse.json(
      { success: false, message: "Failed to generate API key" },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireSellerSession(request);
    if (!auth.ok) return auth.response;
    const { db, seller } = auth;

    await ensureCustomApiIndexes(db);

    const { searchParams } = new URL(request.url);
    let rawId: unknown = searchParams.get("id");

    if (rawId === null || rawId === "") {
      const parsedBody = await readOptionalJsonBody(request);
      if (!parsedBody.ok) return parsedBody.response;
      rawId = parsedBody.body.id;
    }

    const keyId = Number(rawId);
    if (
      rawId === undefined ||
      rawId === null ||
      rawId === "" ||
      !Number.isInteger(keyId) ||
      keyId <= 0
    ) {
      return NextResponse.json(
        { success: false, message: "Valid API key id is required" },
        { status: 400 }
      );
    }

    const result = await db.collection("seller_api_keys").updateOne(
      { id: keyId, sellerId: seller.id },
      { $set: { isActive: false, updatedAt: new Date() } }
    );

    if (result.matchedCount === 0) {
      return NextResponse.json(
        { success: false, message: "API key not found" },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      message: "API key revoked",
    });
  } catch (error) {
    console.error("DELETE Seller API Key Error:", error);
    return NextResponse.json(
      { success: false, message: "Failed to revoke API key" },
      { status: 500 }
    );
  }
}
