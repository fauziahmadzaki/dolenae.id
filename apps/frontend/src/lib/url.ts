const CONTROL_WHITESPACE_OR_BACKSLASH = /[\s\u0000-\u001f\u007f\\]/;
const IPV4_LITERAL = /^\d{1,3}(?:\.\d{1,3}){3}$/;
const NUMERIC_OR_HEX_PART = /^(?:\d+|0x[0-9a-f]+)$/i;
const STRICT_PORT = /^[1-9]\d{0,4}$/;
const ASCII_LDH_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

const RAW_ASCII_HOST = /^[A-Za-z0-9.-]+$/;

function extractAuthority(raw: string): string {
  const afterScheme = raw.slice("https://".length);
  const slashIdx = afterScheme.search(/[/?#]/);
  return slashIdx === -1 ? afterScheme : afterScheme.slice(0, slashIdx);
}

function parseCanonicalHost(raw: string): string | null {
  if (typeof raw !== "string") return null;
  if (raw.length === 0 || raw.length > 500) return null;
  if (raw !== raw.trim()) return null;
  if (!raw.startsWith("https://")) return null;
  if (CONTROL_WHITESPACE_OR_BACKSLASH.test(raw)) return null;

  const authority = extractAuthority(raw);
  if (!authority || authority.includes("@")) return null;
  if (authority.startsWith("[") || authority.includes("]")) return null;

  const colonIdx = authority.indexOf(":");
  if (colonIdx !== -1) {
    if (authority.indexOf(":", colonIdx + 1) !== -1) return null;
    const portStr = authority.slice(colonIdx + 1);
    if (!STRICT_PORT.test(portStr)) return null;
    const port = Number(portStr);
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  }

  const originalHost = (colonIdx === -1 ? authority : authority.slice(0, colonIdx))
    .replace(/\.+$/, "");
  if (!originalHost || !RAW_ASCII_HOST.test(originalHost)) return null;

  const rawHost = originalHost.toLowerCase();
  if (rawHost.length > 253) return null;

  const rawParts = rawHost.split(".");
  if (rawParts.length < 2) return null;
  if (!rawParts.every((part) => ASCII_LDH_LABEL.test(part))) return null;
  if (rawParts.every((part) => NUMERIC_OR_HEX_PART.test(part))) return null;

  if (
    rawHost === "localhost" ||
    rawHost.endsWith(".localhost") ||
    rawHost.endsWith(".local") ||
    rawHost.endsWith(".internal")
  ) {
    return null;
  }
  if (IPV4_LITERAL.test(rawHost)) return null;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username !== "" || parsed.password !== "") return null;

  const parsedHost = parsed.hostname.toLowerCase().replace(/\.+$/, "");
  if (parsedHost !== rawHost) return null;

  return rawHost;
}

/**
 * Validates that a URL is a strict public HTTPS URL suitable for external
 * official redirects without SSRF/phishing vectors.
 */
export const GOOGLE_PLACE_ID_RE = /^[A-Za-z0-9_-]{10,255}$/;

export function isSafePublicHttpsUrl(raw: string): boolean {
  return parseCanonicalHost(raw) !== null;
}

export function isValidPublicHttpsUrl(raw: string): boolean {
  return isSafePublicHttpsUrl(raw);
}

export function sanitizePublicHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return isSafePublicHttpsUrl(trimmed) ? trimmed : null;
}

export function buildGoogleMapsPlaceUrl(
  googlePlaceId: string | null | undefined,
): string | null {
  if (typeof googlePlaceId !== "string") return null;
  const trimmed = googlePlaceId.trim();
  if (!GOOGLE_PLACE_ID_RE.test(trimmed)) return null;
  return `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(trimmed)}`;
}

export function getSafeHttpsHost(raw: string): string | null {
  return parseCanonicalHost(raw);
}
