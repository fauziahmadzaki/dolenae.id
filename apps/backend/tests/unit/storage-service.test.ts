import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { putMock, headMock, delMock, MockBlobNotFoundError } = vi.hoisted(() => {
  class MockBlobNotFoundError extends Error {
    constructor() {
      super("Blob not found");
      this.name = "BlobNotFoundError";
    }
  }
  return {
    putMock: vi.fn(),
    headMock: vi.fn(),
    delMock: vi.fn(),
    MockBlobNotFoundError,
  };
});

vi.mock("@vercel/blob", () => ({
  put: putMock,
  head: headMock,
  del: delMock,
  BlobNotFoundError: MockBlobNotFoundError,
}));

import { AppConfig } from "../../src/config/AppConfig";
import { envSchema } from "../../src/schemas/env.schema";
import { storageService } from "../../src/services/StorageService";
import { ValidationError } from "../../src/utils/errors";

const BLOB_BASE = "https://abc123.public.blob.vercel-storage.com";
const BLOB_TOKEN = "vercel_blob_rw_test_token";
const VALID_ENC_KEY = Buffer.alloc(32, 7).toString("base64");
const PNG_BUFFER = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("0123456789abcdef"),
]);

function mockBlobConfig(overrides: Partial<AppConfig> = {}) {
  return vi.spyOn(AppConfig, "load").mockReturnValue({
    storageDriver: "vercel-blob",
    blobReadWriteToken: BLOB_TOKEN,
    blobPublicBaseUrl: `${BLOB_BASE}/`,
    ...overrides,
  } as unknown as AppConfig);
}

describe("StorageService (vercel-blob)", () => {
  beforeEach(() => {
    putMock.mockReset();
    headMock.mockReset();
    delMock.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uploads an image to vercel-blob and returns the uploaded URL", async () => {
    mockBlobConfig();
    putMock.mockImplementation(async (key: string) => ({
      url: `${BLOB_BASE}/${key}`,
    }));

    const result = await storageService.uploadImage(
      {
        originalname: "bromo.png",
        mimetype: "image/png",
        size: PNG_BUFFER.length,
        buffer: PNG_BUFFER,
      },
      "destinations",
    );

    expect(result.key).toMatch(/^destinations\/[0-9a-f-]+\.png$/);
    expect(result.url).toBe(`${BLOB_BASE}/${result.key}`);
    expect(result.mime).toBe("image/png");
    expect(putMock).toHaveBeenCalledWith(
      result.key,
      PNG_BUFFER,
      expect.objectContaining({
        access: "public",
        addRandomSuffix: false,
        allowOverwrite: false,
        contentType: "image/png",
        cacheControlMaxAge: 31536000,
        token: BLOB_TOKEN,
      }),
    );
  });

  it("deletes uploaded blob and throws fixed error without URLs when BLOB_PUBLIC_BASE_URL mismatches", async () => {
    mockBlobConfig();
    const mismatchedUrl = "https://other-store.public.blob.vercel-storage.com/destinations/a.png";
    putMock.mockResolvedValue({ url: mismatchedUrl });
    delMock.mockResolvedValue(undefined);

    let caught: Error | undefined;
    try {
      await storageService.uploadImage(
        {
          originalname: "bromo.png",
          mimetype: "image/png",
          size: PNG_BUFFER.length,
          buffer: PNG_BUFFER,
        },
        "destinations",
      );
    } catch (error) {
      caught = error as Error;
    }

    expect(caught).toBeInstanceOf(Error);
    expect(caught?.message).toBe(
      "URL hasil unggahan tidak cocok dengan konfigurasi BLOB_PUBLIC_BASE_URL",
    );
    expect(caught?.message).not.toContain(BLOB_BASE);
    expect(caught?.message).not.toContain(mismatchedUrl);
    expect(delMock).toHaveBeenCalledWith(mismatchedUrl, { token: BLOB_TOKEN });
  });

  it("derives publicUrlFor and keyForPublicUrl using BLOB_PUBLIC_BASE_URL", () => {
    mockBlobConfig();
    const url = storageService.publicUrlFor("destinations/sample.png");
    expect(url).toBe(`${BLOB_BASE}/destinations/sample.png`);
    expect(storageService.keyForPublicUrl(url)).toBe("destinations/sample.png");
    expect(
      storageService.keyForPublicUrl("https://evil.example.com/destinations/sample.png"),
    ).toBeNull();
  });

  it("handles galleryImageInfo hit, BlobNotFoundError, mime mismatch, and traversal", async () => {
    mockBlobConfig();

    headMock.mockResolvedValueOnce({ size: 2048, contentType: "image/png" });
    await expect(storageService.galleryImageInfo("gallery/photo.png")).resolves.toEqual({
      size: 2048,
      mime: "image/png",
    });
    expect(headMock).toHaveBeenCalledWith(`${BLOB_BASE}/gallery/photo.png`, {
      token: BLOB_TOKEN,
    });

    headMock.mockRejectedValueOnce(new MockBlobNotFoundError());
    await expect(storageService.galleryImageInfo("gallery/missing.png")).resolves.toBeNull();

    headMock.mockResolvedValueOnce({ size: 2048, contentType: "image/jpeg" });
    await expect(storageService.galleryImageInfo("gallery/wrong-mime.png")).resolves.toBeNull();

    await expect(storageService.galleryImageInfo("gallery/../secret.png")).resolves.toBeNull();
    expect(headMock).toHaveBeenCalledTimes(3);
  });

  it("deleteByKey deletes valid gallery key and rejects traversal", async () => {
    mockBlobConfig();
    delMock.mockResolvedValue(undefined);

    await expect(storageService.deleteByKey("gallery/photo.png")).resolves.toEqual({
      key: "gallery/photo.png",
      deleted: true,
    });
    expect(delMock).toHaveBeenCalledWith(`${BLOB_BASE}/gallery/photo.png`, {
      token: BLOB_TOKEN,
    });

    await expect(storageService.deleteByKey("destinations/photo.png")).rejects.toThrow(
      ValidationError,
    );
    await expect(storageService.deleteByKey("gallery/../secret.png")).rejects.toThrow(
      ValidationError,
    );
  });

  it("deleteByUrl deletes non-gallery blob URL and rejects foreign or gallery URLs", async () => {
    mockBlobConfig();
    delMock.mockResolvedValue(undefined);

    await expect(
      storageService.deleteByUrl(`${BLOB_BASE}/destinations/cover.png`),
    ).resolves.toEqual({
      key: "destinations/cover.png",
      deleted: true,
    });
    expect(delMock).toHaveBeenCalledWith(`${BLOB_BASE}/destinations/cover.png`, {
      token: BLOB_TOKEN,
    });

    await expect(
      storageService.deleteByUrl("https://foreign.example.com/destinations/cover.png"),
    ).rejects.toThrow(ValidationError);

    await expect(
      storageService.deleteByUrl(`${BLOB_BASE}/gallery/item.png`),
    ).rejects.toThrow(ValidationError);
  });
});

describe("envSchema & AppConfig (vercel-blob & MAX_UPLOAD_MB)", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    (AppConfig as unknown as { cached: AppConfig | null }).cached = null;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    (AppConfig as unknown as { cached: AppConfig | null }).cached = null;
  });

  it("defaults MAX_UPLOAD_MB to 4", () => {
    const parsed = envSchema.parse({
      DATABASE_URL: "postgresql://user:pass@localhost:5432/dolenae",
      APP_ENCRYPTION_KEY: VALID_ENC_KEY,
    });
    expect(parsed.MAX_UPLOAD_MB).toBe(4);
  });

  it("accepts valid vercel-blob production env and rejects missing/invalid fields", () => {
    const baseProdEnv: NodeJS.ProcessEnv = {
      NODE_ENV: "production",
      VERCEL: "1",
      DATABASE_URL: "postgresql://user:pass@ep-test-pooler.aws.neon.tech/dolenae?sslmode=require",
      CORS_ORIGIN: "https://dolenae.vercel.app",
      JWT_SECRET: "super-long-production-jwt-secret-key-32-chars",
      APP_ENCRYPTION_KEY: VALID_ENC_KEY,
      STORAGE_DRIVER: "vercel-blob",
      BLOB_READ_WRITE_TOKEN: BLOB_TOKEN,
      BLOB_PUBLIC_BASE_URL: BLOB_BASE,
    };

    process.env = { ...baseProdEnv };
    const loaded = AppConfig.load();
    expect(loaded.storageDriver).toBe("vercel-blob");
    expect(loaded.blobReadWriteToken).toBe(BLOB_TOKEN);
    expect(loaded.blobPublicBaseUrl).toBe(BLOB_BASE);
    expect(loaded.maxUploadMb).toBe(4);

    (AppConfig as unknown as { cached: AppConfig | null }).cached = null;
    process.env = { ...baseProdEnv, BLOB_READ_WRITE_TOKEN: "" };
    expect(() => AppConfig.load()).toThrow(/BLOB_READ_WRITE_TOKEN/);

    (AppConfig as unknown as { cached: AppConfig | null }).cached = null;
    process.env = { ...baseProdEnv, BLOB_PUBLIC_BASE_URL: `${BLOB_BASE}/` };
    expect(AppConfig.load().blobPublicBaseUrl).toBe(BLOB_BASE);

    const invalidBases = [
      "http://insecure.example.com",
      "https://example.com",
      "https://ABC123.public.blob.vercel-storage.com",
      "https://u:p@abc123.public.blob.vercel-storage.com",
      "https://abc123.public.blob.vercel-storage.com:443",
      "https://abc123.public.blob.vercel-storage.com:8443",
      `${BLOB_BASE}/./`,
      `${BLOB_BASE}//`,
      `${BLOB_BASE}/sub`,
      `${BLOB_BASE}?foo=bar`,
      `${BLOB_BASE}#frag`,
    ];
    for (const badBase of invalidBases) {
      (AppConfig as unknown as { cached: AppConfig | null }).cached = null;
      process.env = { ...baseProdEnv, BLOB_PUBLIC_BASE_URL: badBase };
      expect(() => AppConfig.load()).toThrow(/BLOB_PUBLIC_BASE_URL/);
    }

    (AppConfig as unknown as { cached: AppConfig | null }).cached = null;
    process.env = { ...baseProdEnv, STORAGE_DRIVER: "local" };
    expect(() => AppConfig.load()).toThrow(/STORAGE_DRIVER=local/);

    (AppConfig as unknown as { cached: AppConfig | null }).cached = null;
    process.env = {
      ...baseProdEnv,
      NODE_ENV: "development",
      STORAGE_DRIVER: "local",
    };
    expect(() => AppConfig.load()).toThrow(/STORAGE_DRIVER=local/);
  });
});
