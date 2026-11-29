import crypto from "node:crypto";
import { lookup } from "node:dns/promises";
import fs from "node:fs/promises";
import { isIP } from "node:net";
import path from "node:path";
import sharp from "sharp";

const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const FETCH_TIMEOUT_MS = 15_000;
const MAX_REDIRECTS = 3;

const FORBIDDEN_HOSTNAMES = new Set(["localhost"]);

export class MediaMirrorError extends Error {
  public readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = "MediaMirrorError";
    this.statusCode = statusCode;
    Object.setPrototypeOf(this, MediaMirrorError.prototype);
  }
}

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    octets.push(n);
  }
  return [octets[0], octets[1], octets[2], octets[3]];
}

function isPrivateOrReservedIpv4(octets: [number, number, number, number]): boolean {
  const [a, b] = octets;

  if (a === 0) return true; // 0.0.0.0/8 ("this network")
  if (a === 10) return true; // 10.0.0.0/8 (RFC1918 private)
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 (loopback)
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 (RFC1918 private)
  if (a === 192 && b === 168) return true; // 192.168.0.0/16 (RFC1918 private)
  if (a >= 224) return true; // 224.0.0.0/4 multicast & 240.0.0.0/4 reserved/broadcast

  return false;
}

function expandIpv6ToWords(ip: string): number[] | null {
  let working = ip.toLowerCase();

  // Handle mixed IPv4-in-IPv6 suffix (e.g., ::ffff:127.0.0.1)
  const lastColon = working.lastIndexOf(":");
  if (lastColon !== -1 && working.slice(lastColon + 1).includes(".")) {
    const ipv4Part = working.slice(lastColon + 1);
    const octets = parseIpv4Octets(ipv4Part);
    if (!octets) return null;
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    working = `${working.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const doubleColonParts = working.split("::");
  if (doubleColonParts.length > 2) return null;

  let head: string[] = [];
  let tail: string[] = [];

  if (doubleColonParts.length === 2) {
    head = doubleColonParts[0] ? doubleColonParts[0].split(":") : [];
    tail = doubleColonParts[1] ? doubleColonParts[1].split(":") : [];
    const missing = 8 - (head.length + tail.length);
    if (missing < 1) return null;
    const expanded = [...head, ...Array<string>(missing).fill("0"), ...tail];
    return parseHexWords(expanded);
  }

  const groups = working.split(":");
  if (groups.length !== 8) return null;
  return parseHexWords(groups);
}

function parseHexWords(groups: string[]): number[] | null {
  const words: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(g)) return null;
    words.push(parseInt(g, 16));
  }
  return words;
}

function wordsToIpv4Octets(wHigh: number, wLow: number): [number, number, number, number] {
  return [(wHigh >> 8) & 0xff, wHigh & 0xff, (wLow >> 8) & 0xff, wLow & 0xff];
}

/**
 * Returns true when an IPv4 or IPv6 address belongs to a private, loopback,
 * link-local, CGNAT, multicast, unspecified, or reserved range.
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  if (typeof ip !== "string") return true;
  const cleaned = ip
    .trim()
    .replace(/^\[|\]$/g, "")
    .split("%")[0]; // Strip IPv6 zone ID if present

  const family = isIP(cleaned);
  if (family === 4) {
    const octets = parseIpv4Octets(cleaned);
    return octets ? isPrivateOrReservedIpv4(octets) : true;
  }

  if (family === 6) {
    const words = expandIpv6ToWords(cleaned);
    if (!words) return true;

    const allZeroPrefix =
      words[0] === 0 &&
      words[1] === 0 &&
      words[2] === 0 &&
      words[3] === 0 &&
      words[4] === 0;

    // Unspecified (::) and loopback (::1)
    if (allZeroPrefix && words[5] === 0 && words[6] === 0 && (words[7] === 0 || words[7] === 1)) {
      return true;
    }

    // IPv4-mapped IPv6 (::ffff:0:0/96) — re-check embedded IPv4
    if (allZeroPrefix && words[5] === 0xffff) {
      return isPrivateOrReservedIpv4(wordsToIpv4Octets(words[6], words[7]));
    }

    // IPv4-compatible IPv6 (::/96)
    if (allZeroPrefix && words[5] === 0) {
      return isPrivateOrReservedIpv4(wordsToIpv4Octets(words[6], words[7]));
    }

    // IPv4-translated (::ffff:0:0:0/96)
    if (
      words[0] === 0 &&
      words[1] === 0 &&
      words[2] === 0 &&
      words[3] === 0 &&
      words[4] === 0xffff &&
      words[5] === 0
    ) {
      return isPrivateOrReservedIpv4(wordsToIpv4Octets(words[6], words[7]));
    }

    // NAT64 well-known prefix (64:ff9b::/96)
    if (
      words[0] === 0x0064 &&
      words[1] === 0xff9b &&
      words[2] === 0 &&
      words[3] === 0 &&
      words[4] === 0 &&
      words[5] === 0
    ) {
      return isPrivateOrReservedIpv4(wordsToIpv4Octets(words[6], words[7]));
    }

    // Link-local fe80::/10
    if ((words[0] & 0xffc0) === 0xfe80) return true;

    // Unique local fc00::/7 (covers fc00::/8 and fd00::/8)
    if ((words[0] & 0xfe00) === 0xfc00) return true;

    // Multicast ff00::/8
    if ((words[0] & 0xff00) === 0xff00) return true;

    return false;
  }

  return true;
}

/**
 * Validates that a remote URL uses http/https, has a public hostname,
 * and does not resolve via DNS to any private or reserved IP address.
 */
export async function assertSafeRemoteUrl(rawUrl: string): Promise<URL> {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    throw new MediaMirrorError("Remote image URL is required", 400);
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new MediaMirrorError(`Invalid remote image URL: ${rawUrl}`, 400);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new MediaMirrorError(
      `Unsupported image URL protocol "${parsed.protocol}". Only http and https are allowed`,
      400
    );
  }

  const hostname = parsed.hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");

  if (!hostname) {
    throw new MediaMirrorError("Remote image URL is missing a hostname", 400);
  }

  if (
    FORBIDDEN_HOSTNAMES.has(hostname) ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new MediaMirrorError(`Blocked unsafe image hostname: ${hostname}`, 400);
  }

  if (isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new MediaMirrorError(`Blocked private or reserved IP address: ${hostname}`, 400);
    }
    return parsed;
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await lookup(hostname, { all: true });
  } catch {
    throw new MediaMirrorError(`Failed to resolve remote image hostname: ${hostname}`, 400);
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new MediaMirrorError(`Remote image hostname did not resolve: ${hostname}`, 400);
  }

  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new MediaMirrorError(
        `Blocked remote image host resolving to private or reserved IP (${record.address})`,
        400
      );
    }
  }

  return parsed;
}

function normalizeLocalUploadPath(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (trimmed.includes("\0") || trimmed.includes("\\")) {
    throw new MediaMirrorError("Invalid local upload path", 400);
  }

  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    throw new MediaMirrorError("Invalid local upload path encoding", 400);
  }

  if (decoded.includes("..") || decoded.includes("\\") || decoded.includes("\0")) {
    throw new MediaMirrorError("Path traversal is not allowed in upload path", 400);
  }

  const normalized = path.posix.normalize(trimmed);
  if (
    !normalized.startsWith("/uploads/") ||
    normalized === "/uploads/" ||
    normalized.includes("..")
  ) {
    throw new MediaMirrorError("Invalid local upload path", 400);
  }

  return normalized;
}

function resolveUploadDiskPath(normalizedUploadPath: string): string {
  const uploadsRoot = path.resolve(process.cwd(), "uploads");
  const relativePart = normalizedUploadPath.replace(/^\/uploads\//, "");
  const resolved = path.resolve(uploadsRoot, relativePart);

  if (!resolved.startsWith(uploadsRoot + path.sep)) {
    throw new MediaMirrorError("Invalid upload disk path", 400);
  }

  return resolved;
}

async function readResponseWithSizeLimit(res: Response, maxBytes: number): Promise<Buffer> {
  const contentLengthHeader = res.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredSize = Number(contentLengthHeader);
    if (Number.isFinite(declaredSize) && declaredSize > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw new MediaMirrorError(
        `Remote image exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))}MB`,
        400
      );
    }
  }

  if (!res.body) {
    const ab = await res.arrayBuffer();
    if (ab.byteLength > maxBytes) {
      throw new MediaMirrorError(
        `Remote image exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))}MB`,
        400
      );
    }
    return Buffer.from(ab);
  }

  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new MediaMirrorError(
            `Remote image exceeds maximum allowed size of ${Math.round(maxBytes / (1024 * 1024))}MB`,
            400
          );
        }
        chunks.push(Buffer.from(value));
      }
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks, totalBytes);
}

async function downloadSafeRemoteImage(rawUrl: string): Promise<Buffer> {
  let currentUrl = await assertSafeRemoteUrl(rawUrl);

  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    for (let redirectCount = 0; ; redirectCount++) {
      let res: Response;
      try {
        res = await fetch(currentUrl.toString(), {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
          headers: {
            "User-Agent": "Gazaarabia-MediaMirror/1.0",
            Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
          },
        });
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === "AbortError") {
          throw new MediaMirrorError("Timed out while downloading remote image", 408);
        }
        throw new MediaMirrorError(
          `Failed to fetch remote image: ${err?.message || "Network error"}`,
          400
        );
      }

      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel().catch(() => {});
        if (redirectCount >= MAX_REDIRECTS) {
          throw new MediaMirrorError("Too many redirects while downloading remote image", 400);
        }
        const location = res.headers.get("location");
        if (!location) {
          throw new MediaMirrorError("Redirect response missing Location header", 400);
        }
        const resolvedRedirect = new URL(location, currentUrl).toString();
        currentUrl = await assertSafeRemoteUrl(resolvedRedirect);
        continue;
      }

      if (!res.ok) {
        await res.body?.cancel().catch(() => {});
        throw new MediaMirrorError(
          `Remote image server returned HTTP ${res.status}`,
          400
        );
      }

      const contentType = (res.headers.get("content-type") || "")
        .split(";")[0]
        .trim()
        .toLowerCase();

      if (
        contentType &&
        !contentType.startsWith("image/") &&
        contentType !== "application/octet-stream" &&
        contentType !== "binary/octet-stream"
      ) {
        await res.body?.cancel().catch(() => {});
        throw new MediaMirrorError(
          `Unsupported remote image content-type: ${contentType}`,
          400
        );
      }

      const buffer = await readResponseWithSizeLimit(res, MAX_IMAGE_BYTES);
      if (buffer.length === 0) {
        throw new MediaMirrorError("Remote image response was empty", 400);
      }

      try {
        const meta = await sharp(buffer).metadata();
        if (!meta.format || !meta.width || !meta.height) {
          throw new Error("Missing image dimensions or format");
        }
      } catch (err: any) {
        if (err instanceof MediaMirrorError) throw err;
        throw new MediaMirrorError("Remote file is not a valid supported image", 400);
      }

      return buffer;
    }
  } finally {
    clearTimeout(timeoutHandle);
  }
}

/**
 * Mirrors an external image URL into local WebP format (1200x1600 3:4 portrait, quality 82)
 * under `uploads/products/<sha256-16>.webp`, reusing cached/existing local files when available.
 */
export async function mirrorExternalImage(
  urlOrPath: string,
  existingBySourceUrl?: Map<string, string>
): Promise<string> {
  if (typeof urlOrPath !== "string" || !urlOrPath.trim()) {
    throw new MediaMirrorError("Image URL or path is required", 400);
  }

  const trimmed = urlOrPath.trim();

  // Already a local Gazaarabia upload path
  if (trimmed.startsWith("/uploads/")) {
    return normalizeLocalUploadPath(trimmed);
  }

  // Reuse an already-mirrored local file for this source URL if present on disk
  const cachedLocalPath =
    existingBySourceUrl?.get(trimmed) ?? existingBySourceUrl?.get(urlOrPath);

  if (cachedLocalPath && cachedLocalPath.startsWith("/uploads/")) {
    try {
      const normalizedCached = normalizeLocalUploadPath(cachedLocalPath);
      const diskPath = resolveUploadDiskPath(normalizedCached);
      const stat = await fs.stat(diskPath);
      if (stat.isFile()) {
        return normalizedCached;
      }
    } catch {
      // Missing or unreadable on disk — fall through and re-mirror
    }
  }

  const inputBuffer = await downloadSafeRemoteImage(trimmed);

  let webpBuffer: Buffer;
  try {
    webpBuffer = await sharp(inputBuffer)
      .rotate()
      .resize({
        width: 1200,
        height: 1600,
        fit: "cover",
        position: "top",
      })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw new MediaMirrorError("Failed to process remote image into WebP", 400);
  }

  const hash = crypto
    .createHash("sha256")
    .update(webpBuffer)
    .digest("hex")
    .slice(0, 16);
  const fileName = `${hash}.webp`;

  const uploadDir = path.join(process.cwd(), "uploads", "products");
  await fs.mkdir(uploadDir, { recursive: true });

  const filePath = path.join(uploadDir, fileName);
  try {
    await fs.access(filePath);
  } catch {
    await fs.writeFile(filePath, webpBuffer);
  }

  const publicPath = `/uploads/products/${fileName}`;
  existingBySourceUrl?.set(trimmed, publicPath);
  return publicPath;
}
