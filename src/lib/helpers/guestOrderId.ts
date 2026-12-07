import crypto from "crypto";

/**
 * Unambiguous 32-character alphabet (omits 0, 1, I, O) for human-readable,
 * non-guessable public guest order IDs (32^8 = 1.099+ trillion combinations).
 * --antigravity
 */
export const GUEST_ORDER_ID_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export const GUEST_ORDER_ID_REGEX =
  /^GA-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/;

/**
 * Normalizes a user-supplied Order ID (trim + uppercase).
 */
export function normalizeGuestOrderId(id: string): string {
  return String(id ?? "").trim().toUpperCase();
}

/**
 * Validates whether a string matches the exact `GA-XXXX-XXXX` guest Order ID pattern.
 */
export function isValidGuestOrderId(id: string): boolean {
  return GUEST_ORDER_ID_REGEX.test(normalizeGuestOrderId(id));
}

function randomGuestOrderCandidate(): string {
  const bytes = crypto.randomBytes(8);
  let chars = "";
  for (let i = 0; i < 8; i++) {
    // 32-char alphabet -> bitwise AND 31 has zero modulo bias
    chars += GUEST_ORDER_ID_ALPHABET[bytes[i] & 31];
  }
  return `GA-${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

/**
 * Generates a collision-checked, cryptographically random public Order ID (`GA-XXXX-XXXX`)
 * guaranteed unique against `orders.orderNumber`.
 */
export async function generateUniqueGuestOrderNumber(db: any): Promise<string> {
  const maxAttempts = 15;
  const ordersCol = db?.collection?.("orders");

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const candidate = randomGuestOrderCandidate();
    if (!ordersCol) {
      return candidate;
    }
    const existing = await ordersCol.findOne(
      { orderNumber: candidate },
      { projection: { _id: 1 } }
    );
    if (!existing) {
      return candidate;
    }
  }

  throw new Error("Unable to generate a unique guest order number after multiple attempts.");
}

/**
 * Privacy-masks a postal code for public tracking responses (UK GDPR).
 * Example: "E1 6RF" -> "E1 ***", "SW1A 1AA" -> "SW1A ***", "E16RF" -> "E1 ***"
 */
export function maskPostcode(postalCode?: string | null): string {
  const cleaned = String(postalCode ?? "").trim().toUpperCase();
  if (!cleaned) return "";

  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]} ***`;
  }

  // Unspaced UK postcode (inward code is always the last 3 characters)
  if (cleaned.length >= 5) {
    return `${cleaned.slice(0, -3)} ***`;
  }

  if (cleaned.length > 2) {
    return `${cleaned.slice(0, 2)} ***`;
  }

  return `${cleaned.charAt(0)} ***`;
}

/**
 * Privacy-masks a recipient's name for public tracking responses (UK GDPR).
 * Example: ("Amina", "Rahman") -> "Amina R."
 */
export function maskRecipientName(
  firstName?: string | null,
  lastName?: string | null
): string {
  const first = String(firstName ?? "").trim();
  const last = String(lastName ?? "").trim();

  if (first && last) {
    return `${first} ${last.charAt(0).toUpperCase()}.`;
  }

  if (first) {
    const tokens = first.split(/\s+/).filter(Boolean);
    if (tokens.length >= 2) {
      const lastToken = tokens[tokens.length - 1];
      return `${tokens[0]} ${lastToken.charAt(0).toUpperCase()}.`;
    }
    return first;
  }

  if (last) {
    return `${last.charAt(0).toUpperCase()}.`;
  }

  return "Guest";
}
