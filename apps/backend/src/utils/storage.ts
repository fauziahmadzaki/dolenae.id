/** Allowed image mime types for destination uploads. */
export const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

export const ALLOWED_IMAGE_TYPES = Object.keys(IMAGE_EXTENSIONS);

export const GALLERY_KEY_PATTERN = /^gallery\/[A-Za-z0-9][A-Za-z0-9._-]*$/;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const RIFF_SIGNATURE = Buffer.from([0x52, 0x49, 0x46, 0x46]); // RIFF
const WEBP_SIGNATURE = Buffer.from([0x57, 0x45, 0x42, 0x50]); // WEBP
const GIF87A_SIGNATURE = Buffer.from([0x47, 0x49, 0x46, 0x38, 0x37, 0x61]); // GIF87a
const GIF89A_SIGNATURE = Buffer.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]); // GIF89a
const FTYP_SIGNATURE = Buffer.from([0x66, 0x74, 0x79, 0x70]); // ftyp
const AVIF_SIGNATURE = Buffer.from([0x61, 0x76, 0x69, 0x66]); // avif
const AVIS_SIGNATURE = Buffer.from([0x61, 0x76, 0x69, 0x73]); // avis

/** Exact byte-for-byte magic-byte check so a renamed .exe is not accepted as an image. */
export function matchesImageSignature(buffer: Buffer, mime: string): boolean {
  if (buffer.length < 12) return false;

  switch (mime) {
    case "image/jpeg":
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case "image/png":
      return buffer.subarray(0, 8).equals(PNG_SIGNATURE);
    case "image/webp":
      return (
        buffer.subarray(0, 4).equals(RIFF_SIGNATURE) &&
        buffer.subarray(8, 12).equals(WEBP_SIGNATURE)
      );
    case "image/gif":
      return (
        buffer.subarray(0, 6).equals(GIF87A_SIGNATURE) ||
        buffer.subarray(0, 6).equals(GIF89A_SIGNATURE)
      );
    case "image/avif":
      return (
        buffer.subarray(4, 8).equals(FTYP_SIGNATURE) &&
        (buffer.subarray(8, 12).equals(AVIF_SIGNATURE) ||
          buffer.subarray(8, 12).equals(AVIS_SIGNATURE))
      );
    default:
      return false;
  }
}

/**
 * Extract the object key from a public storage URL, or null when the URL points
 * somewhere else (we only delete files we serve).
 */
export function keyFromPublicUrl(url: string, publicBase: string): string | null {
  const base = publicBase.replace(/\/+$/, "");
  if (!url.startsWith(`${base}/`)) return null;

  const key = url.slice(base.length + 1);
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)+$/.test(key) ||
    key.includes("..")
  ) return null;
  return key;
}
